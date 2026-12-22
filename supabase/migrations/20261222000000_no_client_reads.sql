-- Signed-in users lose direct read access to the tables (code review item 12).
--
-- Follows 20261218000000_lock_down_client_writes.sql, which took away direct writes. With this, the app's
-- own pages and actions, and their permission checks, are the only way to a business's data.
--
-- ENQOR doesn't use that access. Every page and action reads with the service role after checking
-- membership and permissions; a signed-in session is only used for Supabase Auth and to call
-- create_organization (security definer), and neither needs table privileges. The policies stay, as a
-- second lock should read access ever be granted again.
--
-- Order: the code that was live before this file doesn't need the access either, so it can run before
-- or after the deployment that carries it. It changes privileges only, no data.
--
-- To undo:
--   grant select on all tables in schema public to authenticated;
--   revoke all on public.rate_limits, public.contact_locks, public.invitations, public.sales_companies,
--     public.sales_activities, public.sales_templates, public.sales_tasks, public.sales_settings from authenticated;
--   alter default privileges in schema public grant select on tables to authenticated;

revoke select on all tables in schema public from anon, authenticated;

-- Tables created by later migrations get the same treatment.
alter default privileges in schema public revoke select on tables from anon, authenticated;
