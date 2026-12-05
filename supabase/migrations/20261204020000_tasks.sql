-- Module 1.3 — Follow-up dates and tasks.
-- A task is a dated follow-up on a lead ("call back Thursday 2 PM"). The person it's assigned to
-- (or, if none, the lead's assignee, or the team) gets an alert when it falls due.
create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  lead_id     uuid not null references public.leads(id) on delete cascade,
  kind        text not null default 'call_back',  -- call_back | send_quote | check_in | visit | other
  note        text,
  due_at      timestamptz not null,
  assigned_to uuid references auth.users(id) on delete set null,
  created_by  uuid references auth.users(id) on delete set null,
  done_at     timestamptz,
  done_by     uuid references auth.users(id) on delete set null,
  outcome     text,                              -- done | cancelled (closed with the lead)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index tasks_org_open_due_idx on public.tasks(org_id, due_at) where done_at is null;
create index tasks_lead_idx on public.tasks(lead_id);

create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

alter table public.tasks enable row level security;
create policy tasks_select on public.tasks for select using (public.is_member(org_id));
create policy tasks_insert on public.tasks for insert with check (public.is_member(org_id));
create policy tasks_update on public.tasks for update using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy tasks_delete on public.tasks for delete using (public.is_member(org_id));
