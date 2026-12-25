# Supabase files for OOU Study Pro

Everything the app needs on the Supabase side lives here, so you can set up another Supabase account (for example your real working one) the same way.

## What is in this folder

| Path | What it is |
|---|---|
| `schema_snapshot.sql` | A full copy of the live database setup: tables, indexes, security rules (RLS), all functions, triggers, grants, realtime and the `uploads` bucket. It contains no data. |
| `migrations/` | The changes made in this round of work, in the order they were run. They are already included in the snapshot. |
| `functions/` | The edge functions, exactly as they are deployed. |

## Migrations (run in this order)

1. `20261224000000_grant_service_role_public_tables.sql`: gives the server (service_role) access to the tables. This fixes the "sales closed" message.
2. `20261224120000_device_reset_requests.sql`: the device reset request button and the admin approval list.
3. `20261225090000_group_chats.sql`: faculty and class group chats, group tags, class rep and assistant rep, pins, mutes and bans, reports, the 30-second slow mode and the 4-month clean-up.
4. `20261225091000_admin_sales_daily.sql`: daily sales for the admin Command Center chart.
5. `20261225100000_rep_claims_and_sales_ready.sql`: class rep claims (a student nominates themself, 5 to 10 classmates confirm, the admin approves) and sales readiness (payment only opens for a department and level whose courses have content). Not in the snapshot yet: run it after `schema_snapshot.sql`.
6. `20261225120000_ai_orders.sql`: AI Study Assistant plans (Plus, Exam Week Pass) paid through Paystack; the plan switches on by itself. Also not in the snapshot: run it after migration 5.

## Setting up a new Supabase account

1. Open SQL Editor, paste all of `schema_snapshot.sql` and run it, then run migrations 5 and 6.
2. If the account already has the older OOU Study Pro tables, skip the snapshot and run the six migrations above one by one instead. Run each one only once.
3. Make yourself an admin: sign up once on the login page, then run
   `insert into admins (user_id, role, display_name) select id, 'full', 'Admin' from auth.users where email = 'YOUR_EMAIL';`

## Edge functions

Deploy each folder in `functions/` with the Supabase CLI (`supabase functions deploy <name>`) or paste it in the dashboard.

| Function | Verify JWT |
|---|---|
| `self-serve-start` | on |
| `self-serve-status` | on |
| `self-serve-recover` | on |
| `paystack-webhook` | **off** (Paystack calls it directly; the function checks the Paystack signature itself) |
| `ai-gemini` | on (its main file is `ai-gemini.ts`, not `index.ts`) |
| `ai-plan` | on (Paystack checkout for the AI Plus and Exam Week Pass plans) |

Deploy the webhook with `supabase functions deploy paystack-webhook --no-verify-jwt`.

## Secrets (Project Settings → Edge Functions → Secrets)

| Name | Value |
|---|---|
| `PAYSTACK_SECRET_KEY` | Your Paystack secret key (`sk_live_...` for real payments) |
| `GMAIL_USER` | The Gmail address that sends the access codes, e.g. `ooustudypro.dev@gmail.com`. No paid domain needed. |
| `GMAIL_APP_PASSWORD` | A 16-letter Google **app password** for that Gmail (Google Account → Security → 2-Step Verification on → App passwords). Not your normal Gmail password. |
| `MAIL_FROM_NAME` | Optional sender name, default `OOU Study Pro`. |
| `RESEND_API_KEY`, `MAIL_FROM` | Optional, only if you later buy a domain and verify it in Resend. When the two Gmail secrets are set, Gmail is used instead. |
| `SITE_URL` | The public site address (Netlify) |
| `GEMINI_API_KEYS` | Comma-separated Gemini keys for the AI tutor |
| `AI_MAX_OUTPUT_TOKENS`, `AI_THINKING_BUDGET` | Optional AI limits |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are filled in by Supabase automatically.

In Paystack, set the webhook URL to `https://<project-ref>.supabase.co/functions/v1/paystack-webhook`.

Finally, put the new project's URL and anon key in `supabase-config.js`.
