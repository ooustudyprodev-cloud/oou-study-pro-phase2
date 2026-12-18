/* ═══════════════════════════════════════════════════════════════
   AI SETTINGS (v2.9.5)
   There are NO API keys in this file any more. The Gemini keys now live ONLY as a secret
   inside the Supabase Edge Function "ai-gemini" (see EDGE-FUNCTION-SETUP.md).
   Only harmless model names are kept here; the Edge Function also has its own fallbacks.
═══════════════════════════════════════════════════════════════ */
window.AI_CONFIG = {
  model: 'gemini-flash-latest',
  fallbackModels: ['gemini-flash-lite-latest', 'gemini-2.5-flash'],
};
