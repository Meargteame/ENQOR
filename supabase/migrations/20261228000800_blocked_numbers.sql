-- Blocked callers: numbers whose calls and texts a business doesn't want.
--
-- Adds one table and one index, and changes no data, so it can run before the deployment that uses it.
-- Until it has run, the app hides blocking. Calls that were stopped stay in public.calls
-- (dial_status 'blocked' or 'no-key', missed = false), so nothing is lost.
--
-- To undo: drop table public.blocked_numbers; drop index public.calls_stopped;
create table public.blocked_numbers (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  phone      text not null,
  blocked_by uuid,
  created_at timestamptz not null default now(),
  primary key (org_id, phone)
);
alter table public.blocked_numbers enable row level security;
revoke all on public.blocked_numbers from anon, authenticated;

create index calls_stopped on public.calls (org_id, created_at desc) where dial_status in ('blocked', 'no-key');
