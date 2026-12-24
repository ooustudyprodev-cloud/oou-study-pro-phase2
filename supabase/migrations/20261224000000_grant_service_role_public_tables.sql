-- Edge Functions (self-serve-start/status/recover, paystack-webhook) use the service_role key.
-- This project was created without table grants for service_role, so every self-serve call
-- failed and the app showed "purchases are closed". Applied to production on 2026-12-24.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
