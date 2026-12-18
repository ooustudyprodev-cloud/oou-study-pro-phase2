/* ═══════════════════════════════════════════════════════════════
   GeminiClient — v2.9.5: the browser no longer talks to Google and no longer holds any key.
   Every AI request goes to the Supabase Edge Function "ai-gemini", which:
     • checks the signed-in session and the access code it owns (expired / suspended codes are refused),
     • counts the student's daily AI uses on the server (the browser cannot reset or skip the count),
     • keeps the Gemini key(s) as a server secret and handles busy-model / rate-limit retries.
   call(payload) still returns a normal fetch Response, so the code that reads response.ok / response.json()
   is unchanged.   payload = { prompt } or { contents }, optional { model }.
═══════════════════════════════════════════════════════════════ */
const GeminiClient = {
  FUNCTION: 'ai-gemini',

  async call(payload /* , audience (ignored — admin AI was removed in v2.9.5) */) {
    if (navigator.onLine === false) throw new TypeError('Failed to fetch');
    const cfg = window.SupabaseConfig || {};
    /* CloudSync / App are top-level `const`s, so they are NOT properties of `window` — test them with typeof */
    if (!cfg.url || typeof CloudSync === 'undefined' || !CloudSync._sb) { const e = new Error('NO_AI_KEY'); e.noKey = true; throw e; }
    const contents = payload.contents ||
      (typeof payload.prompt === 'string' && payload.prompt ? [{ parts: [{ text: payload.prompt }] }] : null);
    if (!contents) throw new Error('Missing prompt/contents');

    const { data: { session } } = await CloudSync._sb.auth.getSession();
    if (!session) throw new TypeError('Failed to fetch');
    const user = (typeof App !== 'undefined' && App.state && App.state.user) || {};
    const code = user.code || '';
    const model = (typeof payload.model === 'string' && /^[a-z0-9.\-]+$/i.test(payload.model)) ? payload.model : ((window.AI_CONFIG || {}).model || 'gemini-flash-latest');

    const res = await fetch(`${cfg.url}/functions/v1/${this.FUNCTION}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}`, 'apikey': cfg.anonKey },
      body: JSON.stringify({ code, contents, model }),
    });

    /* keep the "uses left" display in step with the server's count (display only — the server is the authority) */
    const used = parseInt(res.headers.get('x-ai-count') || '', 10);
    if (!Number.isNaN(used) && code && code !== 'ADMIN_PREVIEW') {
      try { CloudSync.cacheDocLocal('student_pdf_usage', code, { date: new Date().toISOString().slice(0, 10), count: used }); } catch (e) {}
    }
    if (res.status === 429) { try { showToast('You have used all your AI questions for today.', 3500); } catch (e) {} }
    else if (res.status === 403) { try { showToast('AI is not available for this access code. Contact admin.', 3500); } catch (e) {} }
    return res;
  },
};
