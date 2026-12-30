-- Maintenance plans: who is on one, when their next tune-up is due, and one reminder per tune-up.
--
-- maintenance_plans: one open plan per customer, with their yes to texts about it (if they gave one).
-- plan_reminders: one row per plan and due date, so nobody is reminded twice about the same tune-up.
-- Adds two tables and replaces undo_customer_import so an undo keeps customers who are on a plan.
-- Changes no data, so it can run before the deployment that uses it. Until it has run, the app hides plans.
-- Needs 20261228000500_winback.sql first.
--
-- To undo: run the "create or replace function public.undo_customer_import" part of 20261228000500 again;
--   then drop table public.plan_reminders, public.maintenance_plans.
create table public.maintenance_plans (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  customer_id     uuid not null,
  name            text not null,
  price           numeric(10,2) check (price >= 0),
  billed          text not null default 'year' check (billed in ('year', 'month')),
  visits_per_year int not null default 2 check (visits_per_year between 1 and 12),
  started_on      date not null,
  renews_on       date not null,
  next_visit_on   date not null,
  last_visit_on   date,
  texts_ok_at     timestamptz,                   -- their yes to texts about the plan; empty = email or a call instead
  texts_ok_source text,
  ended_at        timestamptz,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, org_id),
  check ((texts_ok_at is null) = (texts_ok_source is null)),
  foreign key (customer_id, org_id) references public.customers (id, org_id) on delete cascade
);
create unique index maintenance_plans_one_open on public.maintenance_plans (customer_id) where ended_at is null;
create index maintenance_plans_due on public.maintenance_plans (org_id, next_visit_on) where ended_at is null;
create trigger maintenance_plans_touch before update on public.maintenance_plans
  for each row execute function public.touch_updated_at();

create table public.plan_reminders (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  plan_id     uuid not null,
  customer_id uuid not null,
  due_on      date not null,
  channel     text not null check (channel in ('sms', 'email')),
  to_addr     text not null,
  status      text not null default 'sending' check (status in ('sending', 'retry', 'sent', 'failed')),
  reason      text,
  attempts    int not null default 1,
  claimed_at  timestamptz not null default now(),
  sent_at     timestamptz,
  provider_id text unique,
  consent     text,                              -- the yes a text relied on
  answer      text check (answer in ('reply', 'no', 'stop')),
  created_at  timestamptz not null default now(),
  unique (plan_id, due_on),
  foreign key (plan_id, org_id) references public.maintenance_plans (id, org_id) on delete cascade,
  foreign key (customer_id, org_id) references public.customers (id, org_id) on delete cascade
);
create index plan_reminders_org on public.plan_reminders (org_id, sent_at desc);
create index plan_reminders_customer on public.plan_reminders (customer_id);

alter table public.maintenance_plans enable row level security;
alter table public.plan_reminders enable row level security;
revoke all on public.maintenance_plans, public.plan_reminders from anon, authenticated;

-- As before, and it now also keeps anyone who is, or was, on a plan.
create or replace function public.undo_customer_import(p_org uuid, p_import uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.customers c
  where c.org_id = p_org and c.import_id = p_import and c.updated_at = c.created_at
    and not exists (select 1 from public.leads l where l.customer_id = c.id)
    and not exists (select 1 from public.appointments a where a.customer_id = c.id)
    and not exists (select 1 from public.quotes q where q.customer_id = c.id)
    and not exists (select 1 from public.maintenance_plans m where m.customer_id = c.id)
    and not exists (select 1 from public.winback_texts w where w.customer_id = c.id and w.status in ('sending', 'sent', 'failed'));
  get diagnostics n = row_count;
  update public.customer_imports set undone_at = now() where id = p_import and org_id = p_org;
  return n;
end $$;
