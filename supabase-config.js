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
  url: 'https://vdqdfldnzlusxgpzrgyb.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZkcWRmbGRuemx1c3hncHpyZ3liIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc3Nzg2MjcsImV4cCI6MjExMzM1NDYyN30.S5hGsIyeepU5XIcJ5n4cXpNttr2hzx_zOwUJCsxXQa4',
  bucket: 'uploads',   /* file-storage bucket created by supabase-schema.sql */
};
