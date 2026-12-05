-- Module 1.4 — Appointments (site visits / jobs on the calendar).
-- A lead can have several visits (estimate visit, then the install). The technician is a team member.
create table public.appointments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  lead_id       uuid not null references public.leads(id) on delete cascade,
  customer_id   uuid references public.customers(id) on delete set null,
  kind          text not null default 'service',   -- estimate | service | install | maintenance
  starts_at     timestamptz not null,               -- arrival window start
  ends_at       timestamptz not null,               -- arrival window end
  technician_id uuid references auth.users(id) on delete set null,
  note          text,
  status        text not null default 'scheduled',  -- scheduled | completed | cancelled | no_show
  notify_customer boolean not null default false,   -- confirmation + day-before reminder texts
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint appointments_window check (ends_at > starts_at)
);
create index appointments_org_starts_idx on public.appointments(org_id, starts_at) where status = 'scheduled';
create index appointments_lead_idx on public.appointments(lead_id);

create trigger appointments_touch before update on public.appointments
  for each row execute function public.touch_updated_at();

alter table public.appointments enable row level security;
create policy appointments_select on public.appointments for select using (public.is_member(org_id));
create policy appointments_insert on public.appointments for insert with check (public.is_member(org_id));
create policy appointments_update on public.appointments for update using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy appointments_delete on public.appointments for delete using (public.is_admin(org_id));
