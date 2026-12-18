/* ═══════════════════════════════════════════════════════════════
   SUPABASE SETTINGS — paste your two values from
   Supabase dashboard → Project Settings → API:
     url     = "Project URL"
     anonKey = "anon public" key   (safe to be public — the database
                                    security rules in supabase-schema.sql
                                    are what protect your data)
   Leave both empty and the app keeps using the old Firebase setup.
   NEVER paste the "service_role" key here.
═══════════════════════════════════════════════════════════════ */
window.SupabaseConfig = {
  url: 'https://iuhgmyzbfurzzjzmllpw.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1aGdteXpiZnVyenpqem1sbHB3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3MzQxNDIsImV4cCI6MjEwODMxMDE0Mn0.1tRtjFOuIVHNG5t-0BMx2XIwD1IsjxrMsf96sKdBy9s',
  bucket: 'uploads',   /* file-storage bucket created by supabase-schema.sql */
};
