-- R.5 Error monitoring: unexpected errors grouped by fingerprint, plus a small key/value table for
-- system heartbeats (last job-runner run). Both are for whoever runs ENQOR, not for businesses:
-- RLS is on with no policies, so only the server (service role) can read or write them.

create table public.error_groups (
  fingerprint text primary key,
  kind text not null check (kind in ('server', 'client', 'job', 'cron')),
  message text not null,
  route text,
  stack text,
  last_digest text,
  last_org_id uuid references public.organizations(id) on delete set null,
  count integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  resolved_at timestamptz,
  notified_at timestamptz
);
create index error_groups_last_seen_idx on public.error_groups (last_seen desc);
alter table public.error_groups enable row level security;

create table public.system_status (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.system_status enable row level security;

-- Records one occurrence atomically. A resolved group that happens again is reopened.
create or replace function public.record_error(
  p_fingerprint text,
  p_kind text,
  p_message text,
  p_route text,
  p_stack text,
  p_digest text,
  p_org uuid
) returns table (is_new boolean, reopened boolean, total integer, notified_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  was_resolved boolean;
  r public.error_groups%rowtype;
begin
  select g.resolved_at is not null into was_resolved from public.error_groups g where g.fingerprint = p_fingerprint for update;
  insert into public.error_groups as g (fingerprint, kind, message, route, stack, last_digest, last_org_id)
  values (p_fingerprint, p_kind, left(p_message, 1000), left(p_route, 300), left(p_stack, 4000), p_digest, p_org)
  on conflict (fingerprint) do update set
    count = g.count + 1,
    last_seen = now(),
    message = excluded.message,
    route = coalesce(excluded.route, g.route),
    stack = coalesce(excluded.stack, g.stack),
    last_digest = coalesce(excluded.last_digest, g.last_digest),
    last_org_id = coalesce(excluded.last_org_id, g.last_org_id),
    resolved_at = null
  returning g.* into r;
  return query select r.count = 1, coalesce(was_resolved, false), r.count, r.notified_at;
end;
$$;

revoke execute on function public.record_error(text, text, text, text, text, text, uuid) from public, anon, authenticated;
