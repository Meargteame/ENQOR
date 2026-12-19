-- FIX-LIST L-7: inviting a teammate looked for their existing account with listUsers, which only
-- returns the first 1,000 accounts. Past that, an existing user wasn't found and the invite failed.
-- This looks up one account by email directly. Server only: it reveals whether an email has an account.

create or replace function public.auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) order by created_at limit 1;
$$;

revoke execute on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;
