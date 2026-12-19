-- Minimal stand-in for Supabase's auth schema so migrations can be
-- verified against plain Postgres (used by scripts/verify-sql.sh only).
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text, last_sign_in_at timestamptz, created_at timestamptz not null default now());
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
do $$ begin
  create role anon nologin;
  exception when duplicate_object then null;
end $$;
do $$ begin
  create role authenticated nologin;
  exception when duplicate_object then null;
end $$;
do $$ begin
  create role service_role nologin bypassrls;
  exception when duplicate_object then null;
end $$;
grant usage on schema public, auth to anon, authenticated, service_role;

-- Supabase grants every table in public to the API roles by default; RLS (and our own revokes)
-- are what actually limit them. Mirror that so the migrations are tested against the real setup.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
