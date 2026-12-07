-- R.4 Operator console (Session B). For whoever runs ENQOR, not for businesses.
--   ops_actions         append-only log of what operators did in the console
--   ops_business_stats  one row per business with the numbers the console lists
-- RLS is on with no policies and the function is revoked from every client role, so only the
-- server (service role) can read or call them, like error_groups in R.5.

create table public.ops_actions (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references auth.users(id) on delete set null,
  actor_email    text not null,
  action         text not null,        -- secrets.reencrypted | error.resolved
  target_type    text,
  target_id      text,
  summary        text not null,
  created_at     timestamptz not null default now()
);
create index ops_actions_created_idx on public.ops_actions (created_at desc);
alter table public.ops_actions enable row level security;

create or replace function public.ops_business_stats()
returns table (
  org_id           uuid,
  name             text,
  created_at       timestamptz,
  automation_paused boolean,
  members          integer,
  leads_30d        integer,
  last_lead_at     timestamptz,
  last_sign_in_at  timestamptz,
  open_alerts      integer,
  failed_jobs_7d   integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    o.id,
    o.name,
    o.created_at,
    o.automation_paused,
    (select count(*)::int from public.memberships m where m.org_id = o.id),
    (select count(*)::int from public.leads l where l.org_id = o.id and l.created_at >= now() - interval '30 days'),
    (select max(l.created_at) from public.leads l where l.org_id = o.id),
    (select max(u.last_sign_in_at) from public.memberships m join auth.users u on u.id = m.user_id where m.org_id = o.id),
    (select count(*)::int from public.alerts a where a.org_id = o.id and a.resolved_at is null),
    (select count(*)::int from public.jobs j where j.org_id = o.id and j.status = 'failed' and j.updated_at >= now() - interval '7 days')
  from public.organizations o;
$$;

revoke execute on function public.ops_business_stats() from public, anon, authenticated;
