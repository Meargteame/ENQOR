-- Module 1.2 — Assignment.
-- in_rotation: this teammate takes a share of new leads when automatic assignment is on.
-- assigned_at: when the current assignee was set (manual or automatic).
alter table public.memberships add column in_rotation boolean not null default true;
alter table public.leads add column assigned_at timestamptz;
create index leads_org_assignee_idx on public.leads(org_id, assigned_to);
update public.leads set assigned_at = coalesce(handed_off_at, updated_at) where assigned_to is not null;
