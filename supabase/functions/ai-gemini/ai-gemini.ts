// ═══════════════════════════════════════════════════════════════════════════
// ai-gemini — the ONLY place the Gemini keys live (as a Supabase secret, never in the website).
//
// What it does for every AI request from a student:
//   1. Checks the caller is a real signed-in session (Supabase checks the token before this code even runs).
//   2. Checks that session really owns the access code it claims (student_owners, written by student_login).
//   3. Checks the student exists, is not expired and is not suspended.
//   4. Works out the daily limit from the plan (free 1, badge 3, plus 10, exam pass unlimited-ish) and counts the use
//      atomically in the database (ai_consume) — the browser cannot reset or skip this.
//   5. Calls Gemini with the secret key(s), trying fallback models and the next key when one is busy or rate-limited.
//   6. If Gemini fails completely, gives the use back (ai_refund) so a failed answer never costs a student a try.
// Admin preview (a signed-in admin) is allowed without counting.
// ═══════════════════════════════════════════════════════════════════════════
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-ai-count, x-ai-limit",
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", ...extra } });

const TIERS = { free: 1, badge: 3, plus: 10, exampass: 300 }; // exam pass is "unlimited" in the app; 300/day is a safety ceiling
const DEFAULT_MODEL = "gemini-flash-latest";
const FALLBACKS = ["gemini-flash-lite-latest", "gemini-2.5-flash"];
const MAX_BODY_BYTES = 900_000;
// v2.10.2: speed knobs. Both are optional secrets/env values; defaults keep today's behaviour except the shorter waits.
const MAX_OUTPUT_TOKENS = Number(Deno.env.get("AI_MAX_OUTPUT_TOKENS") ?? "4096");          // generous: long PDF answers are not cut
const THINKING_BUDGET_RAW = Deno.env.get("AI_THINKING_BUDGET");                               // unset = model default; "0" = no hidden reasoning
const THINKING_BUDGET = THINKING_BUDGET_RAW === undefined || THINKING_BUDGET_RAW === "" ? null : Number(THINKING_BUDGET_RAW);
const DEADLINE_MS = 45_000;   // stop trying new Gemini calls after this, so a student is never left waiting on a dead service
const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ fn: "ai-gemini", ...o }));

function tierLimit(student: any, badges: string[]): number {
  const now = Date.now();
  const exp = Number(student?.aiPlanExpiresAt || 0);
  if (student?.aiPlan === "exampass" && exp > now) return TIERS.exampass;
  if (student?.aiPlan === "plus" && exp > now) return TIERS.plus;
  if (badges.length > 0) return TIERS.badge;
  return TIERS.free;
}

function isSuspended(blacklist: any, code: string): boolean {
  const c = blacklist?.codes;
  if (!c) return false;
  if (Array.isArray(c)) return c.includes(code);
  return Object.prototype.hasOwnProperty.call(c, code);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const T0 = Date.now();
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const keys = (Deno.env.get("GEMINI_API_KEYS") ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  if (!keys.length) return json({ error: "ai_not_configured" }, 503);

  // ── 1. who is calling ──
  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: u, error: uErr } = await userClient.auth.getUser();
  if (uErr || !u?.user) return json({ error: "unauthorized" }, 401);
  const uid = u.user.id;

  // ── read the request (size-limited) ──
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "request_too_large" }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const contents = Array.isArray(body.contents) ? body.contents : null;
  if (!code || !contents || !contents.length) return json({ error: "bad_request" }, 400);
  const wanted = typeof body.model === "string" && /^gemini-[a-z0-9.\-]+$/i.test(body.model) ? body.model : DEFAULT_MODEL;

  const db = createClient(url, service, { auth: { persistSession: false } });

  // ── 2/3/4. who is this, may they, how many ──
  const { data: adminRow } = await db.from("admins").select("user_id").eq("user_id", uid).maybeSingle();
  const isAdmin = !!adminRow;
  let used: { count: number; limit: number } | null = null;

  if (!isAdmin) {
    const { data: own } = await db.from("student_owners").select("code").eq("uid", uid).eq("code", code).maybeSingle();
    if (!own) return json({ error: "not_owner" }, 403);

    const { data: st } = await db.from("students").select("data").eq("id", code).maybeSingle();
    if (!st) return json({ error: "no_student" }, 403);
    const exp = st.data?.expiry ? new Date(st.data.expiry).getTime() : 0;
    if (!exp || exp < Date.now()) return json({ error: "expired" }, 403);

    const { data: bl } = await db.from("meta").select("data").eq("id", "blacklist").maybeSingle();
    if (isSuspended(bl?.data, code)) return json({ error: "suspended" }, 403);

    // v2.9.7: badges live in the student's own record; the old place (meta/settings) is only a fallback until it is cleaned up
    let badges: string[] = Array.isArray(st.data?.badges) ? st.data.badges : [];
    if (!Array.isArray(st.data?.badges)) {
      const { data: settings } = await db.from("meta").select("data").eq("id", "settings").maybeSingle();
      badges = settings?.data?.badges?.[code] ?? [];
    }
    const limit = tierLimit(st.data, badges);

    const { data: q, error: qErr } = await db.rpc("ai_consume", { p_code: code, p_limit: limit });
    if (qErr || !q) return json({ error: "quota_error" }, 500);
    if (!q.ok) return json({ error: "daily_limit", count: q.count, limit: q.limit }, 429, { "x-ai-count": String(q.count), "x-ai-limit": String(q.limit) });
    used = { count: q.count, limit: q.limit };
  }

  // ── 5. call Gemini (fallback models, next key on trouble) ──
  const models = [...new Set([wanted, ...FALLBACKS])];
  let last: { status: number; text: string } | null = null;
  const start = Math.floor(Math.random() * keys.length); // spread load across the keys
  const genConfig: Record<string, unknown> = { maxOutputTokens: MAX_OUTPUT_TOKENS };
  if (THINKING_BUDGET !== null && !Number.isNaN(THINKING_BUDGET)) genConfig.thinkingConfig = { thinkingBudget: THINKING_BUDGET };
  log({ stage: "start", model: wanted, auth_ms: Date.now() - T0, body_bytes: raw.length, keys: keys.length, thinking: THINKING_BUDGET });
  outer:
  for (const model of models) {
    for (let i = 0; i < keys.length; i++) {
      const key = keys[(start + i) % keys.length];
      for (let attempt = 0; attempt < 2; attempt++) {
        if (Date.now() - T0 > DEADLINE_MS) { log({ stage: "deadline", ms: Date.now() - T0 }); break outer; }
        const t1 = Date.now();
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({ contents, generationConfig: genConfig }),
          });
          const text = await res.text();
          log({ stage: "gemini", model, key_index: (start + i) % keys.length, attempt, status: res.status, gemini_ms: Date.now() - t1, total_ms: Date.now() - T0 });
          if (res.ok) {
            const extra: Record<string, string> = used ? { "x-ai-count": String(used.count), "x-ai-limit": String(used.limit) } : {};
            return new Response(text, { status: 200, headers: { ...CORS, "Content-Type": "application/json", ...extra } });
          }
          last = { status: res.status, text };
          if ([401, 403, 429].includes(res.status)) break;                       // this key is the problem → next key
          if ([500, 502, 503, 504].includes(res.status)) {                       // Google busy → one retry, then next model
            if (attempt === 0) { await new Promise((r) => setTimeout(r, 400)); continue; }   // v2.10.2: was 1200 ms
            continue outer;
          }
          if (res.status === 404) continue outer;                                // model name unavailable → next model
          break outer;                                                           // 400 etc. — a real problem with the request
        } catch (_e) {
          last = { status: 502, text: JSON.stringify({ error: { message: "network" } }) };
          log({ stage: "gemini_network_error", model, attempt, gemini_ms: Date.now() - t1 });
          if (attempt === 0) await new Promise((r) => setTimeout(r, 300));
        }
      }
    }
  }

  // ── 6. total failure → give the use back ──
  log({ stage: "failed", total_ms: Date.now() - T0, last_status: last?.status ?? null });
  if (!isAdmin) await db.rpc("ai_refund", { p_code: code });
  return new Response(last?.text ?? JSON.stringify({ error: { message: "ai_unavailable" } }), {
    status: last?.status && last.status >= 400 ? last.status : 502,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
});