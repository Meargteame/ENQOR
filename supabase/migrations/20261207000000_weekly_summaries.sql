-- Module 6.5 — weekly summary email. One row per business per week (the Monday it covers up to),
-- claimed before sending so the summary goes out once even if several job runners overlap.
create table public.weekly_summaries (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  week       date not null,          -- local Monday the email was sent on (it covers the 7 days before)
  recipients int not null default 0,
  stats      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (org_id, week)
);

alter table public.weekly_summaries enable row level security;
create policy weekly_summaries_select on public.weekly_summaries for select using (public.is_member(org_id));
