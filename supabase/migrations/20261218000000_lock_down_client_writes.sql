-- Lock down direct database access from the browser (docs/FIX-LIST.md S-1, S-6, S-8).
--
-- Supabase gives the public `anon` and `authenticated` roles full table privileges by default and
-- relies on RLS policies alone. Our policies let a member update their own membership row, so a
-- staff user could call the REST API directly and make themselves owner, or move their membership
-- into another business. Members could also write leads, customers, quotes and settings directly,
-- skipping the server's permission checks.
--
-- ENQOR never needs those privileges: every read and write in the app goes through server code
-- using the service role, after checking membership and permissions. The browser only uses
-- Supabase Auth, and signed-in sessions only call create_organization (security definer).
-- So: signed-in users keep read access (still limited to their own business by RLS) and lose
-- all write access; anonymous visitors get no table access at all. The service role is unchanged.

drop policy if exists mem_self_update on public.memberships;

revoke insert, update, delete, truncate, references, trigger
  on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from anon;
revoke usage, update on all sequences in schema public from anon, authenticated;

-- Tables created by later migrations get the same treatment.
alter default privileges in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke usage, update on sequences from anon, authenticated;

-- create_organization is callable by any signed-in user, so validate its inputs here too.
-- An unknown time zone used to be stored as-is and then broke the weekly summary run for every
-- business (S-8); it now falls back to the default, as does a blank name.
create or replace function public.create_organization(p_name text, p_timezone text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_email text;
  v_name text := left(coalesce(nullif(btrim(p_name), ''), 'My HVAC company'), 80);
  v_tz text := 'America/New_York';
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_timezone is not null and exists (select 1 from pg_timezone_names where name = p_timezone) then
    v_tz := p_timezone;
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.organizations(name, timezone) values (v_name, v_tz)
    returning id into v_org;
  insert into public.memberships(org_id, user_id, role, email, on_call)
    values (v_org, auth.uid(), 'owner', v_email, true);
  return v_org;
end $$;

revoke execute on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;
