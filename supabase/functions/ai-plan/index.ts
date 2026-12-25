// ═══════════════════════════════════════════════════════════════════════════
// ai-plan — v2.16.0 · a signed-in student pays for an AI Study Assistant plan (Plus or Exam Week Pass) with Paystack.
//   POST { action: "start", code, plan, email, origin }  → { authorization_url, reference }
//   POST { action: "status", reference }                   → { status: "pending" | "applied" | "failed", plan, expiresAt }
// The server sets the price (meta.self_serve.aiPrices, kobo). The plan is switched on by ai_apply_order() once Paystack
// confirms the full amount — from here (status check) or from paystack-webhook, whichever comes first.
// ═══════════════════════════════════════════════════════════════════════════
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PLANS: Record<string, { name: string; def: number }> = {
  plus: { name: "OOU Study Pro AI Plus (30 days)", def: 250000 },
  exampass: { name: "OOU Study Pro Exam Week Pass (7 days)", def: 450000 },
};
const TEST_SITES = ["https://oou-study-pro-phase2.vercel.app"];

function makeRef(): string {
  const r = crypto.getRandomValues(new Uint8Array(14));
  let s = "OOUAI";
  for (let i = 0; i < 14; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789"[r[i] % 36];
  return s;
}
const isEmail = (e: string) => e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

async function verify(reference: string, key: string) {
  try {
    const r = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${key}` } });
    const j = await r.json();
    if (!j || j.status !== true || !j.data) return null;
    return { status: j.data.status, amount: Number(j.data.requested_amount ?? j.data.amount), currency: j.data.currency, raw: { status: j.data.status, paid_at: j.data.paid_at, channel: j.data.channel } };
  } catch (_e) { return null; }
}

/** Checks the payment with Paystack and switches the plan on. Exported shape is shared with paystack-webhook. */
async function settle(db: any, reference: string, key: string) {
  const { data: o } = await db.from("ai_orders").select("*").eq("reference", reference).maybeSingle();
  if (!o) return { status: "unknown" };
  if (o.status === "applied") return { status: "applied", plan: o.plan, expiresAt: o.expires_at ? Date.parse(o.expires_at) : null };
  if (o.status === "failed") return { status: "failed" };
  const v = await verify(reference, key);
  if (!v) return { status: "pending" };
  if (v.status === "failed" || (v.status === "abandoned" && Date.now() - Date.parse(o.created_at) > 3 * 3600_000)) {
    await db.from("ai_orders").update({ status: "failed", paystack: v.raw }).eq("reference", reference).eq("status", "pending");
    return { status: "failed" };
  }
  if (v.status !== "success") return { status: "pending" };
  if (v.amount !== Number(o.amount_kobo) || (v.currency || "NGN") !== "NGN") {
    await db.from("ai_orders").update({ status: "failed", paystack: v.raw }).eq("reference", reference);
    return { status: "failed" };
  }
  await db.from("ai_orders").update({ paystack: v.raw }).eq("reference", reference);
  const { data, error } = await db.rpc("ai_apply_order", { p_ref: reference });
  if (error) return { status: "pending" };
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const key = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  const siteUrl = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
  if (!key || !siteUrl) return json({ error: "not_configured" }, 503);
  const db = createClient(url, service, { auth: { persistSession: false } });

  // who is asking: the student's own signed-in session
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await db.auth.getUser(token);
  const uid = who?.user?.id;
  if (!uid) return json({ error: "sign_in" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }

  if (body.action === "status") {
    const reference = String(body.reference ?? "");
    if (!/^OOUAI[a-z0-9]{14}$/.test(reference)) return json({ error: "bad_reference" }, 400);
    const { data: own } = await db.from("ai_orders").select("uid").eq("reference", reference).maybeSingle();
    if (!own || own.uid !== uid) return json({ status: "unknown" });
    return json(await settle(db, reference, key));
  }

  if (body.action !== "start") return json({ error: "bad_action" }, 400);
  const code = String(body.code ?? "").trim().toUpperCase();
  const plan = String(body.plan ?? "");
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!PLANS[plan]) return json({ error: "bad_plan" }, 400);
  if (!isEmail(email)) return json({ error: "bad_email" }, 400);
  const { data: owner } = await db.from("student_owners").select("code").eq("uid", uid).eq("code", code).maybeSingle();
  if (!owner) return json({ error: "not_your_code" }, 403);
  const { data: st } = await db.from("students").select("data").eq("id", code).maybeSingle();
  if (!st) return json({ error: "not_your_code" }, 403);
  const exp = st.data?.expiry ? Date.parse(st.data.expiry) : NaN;
  if (Number.isFinite(exp) && exp < Date.now()) return json({ error: "code_expired" }, 403);
  // a student with Exam Pass running can't buy Plus (it would cut the pass short)
  const cur = st.data?.aiPlan, curExp = Number(st.data?.aiPlanExpiresAt || 0);
  if (plan === "plus" && cur === "exampass" && curExp > Date.now()) return json({ error: "exampass_active" }, 409);

  const { data: meta } = await db.from("meta").select("data").eq("id", "self_serve").maybeSingle();
  const amount = Number(meta?.data?.aiPrices?.[plan] ?? PLANS[plan].def);
  if (!Number.isInteger(amount) || amount <= 0) return json({ error: "price_not_set" }, 503);

  const origin = String(body.origin ?? "").replace(/\/+$/, "");
  const back = [siteUrl, ...TEST_SITES].includes(origin) ? origin : siteUrl;
  const reference = makeRef();
  const { error: insErr } = await db.from("ai_orders").insert({ reference, code, uid, plan, email, amount_kobo: amount, status: "pending" });
  if (insErr) return json({ error: "order_failed" }, 500);

  let init: any = null;
  try {
    const r = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, amount, currency: "NGN", reference, callback_url: `${back}/?aiRef=${reference}`,
        metadata: { kind: "ai_plan", plan, code, custom_fields: [{ display_name: "Plan", variable_name: "plan", value: PLANS[plan].name }] } }),
    });
    init = await r.json();
  } catch (_e) { init = null; }
  if (!init || init.status !== true || !init.data?.authorization_url) {
    await db.from("ai_orders").update({ status: "failed" }).eq("reference", reference);
    return json({ error: "payment_unavailable" }, 502);
  }
  await db.from("ai_orders").update({ paystack: { access_code: init.data.access_code } }).eq("reference", reference);
  return json({ authorization_url: init.data.authorization_url, reference });
});
