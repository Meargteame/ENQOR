-- Sales CRM for whoever runs ENQOR (/crm): the HVAC companies being sold to, their history, email
-- templates, the operator's own task list and settings. Server only: read and written through the
-- service role after the OPS_ADMIN_EMAILS check. Business users never see these tables.

create table public.sales_companies (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 1 and 200),
  owner_name      text,
  email           text,
  phone           text,
  website         text,
  city            text,
  state           text,
  reviews         int check (reviews is null or reviews >= 0),
  crm             text,
  source          text,
  stage           text not null default 'prospect'
                  check (stage in ('prospect', 'emailed', 'followed_up', 'replied', 'call_booked', 'pilot', 'paying', 'lost')),
  next_date       date,
  price           numeric(10, 2) check (price is null or price >= 0),
  tags            text,
  notes           text,
  lost_reason     text,
  paid_since      date,
  pilot_start     date,
  pilot_end       date,
  baseline_missed int check (baseline_missed is null or baseline_missed >= 0),
  job_value       numeric(10, 2) check (job_value is null or job_value >= 0),
  result          text,
  setup           jsonb not null default '{}'::jsonb,
  -- Their real ENQOR business, once they sign up (live stats on the company page).
  org_id          uuid references public.organizations(id) on delete set null,
  -- Google Places id when found through "Find companies" (stops adding the same place twice).
  place_id        text unique,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index sales_companies_stage_idx on public.sales_companies(stage, next_date);
create index sales_companies_email_idx on public.sales_companies(lower(email));

create table public.sales_activities (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.sales_companies(id) on delete cascade,
  type        text not null check (type in ('email', 'followup', 'reply', 'call', 'meeting', 'note', 'stage', 'setup', 'result')),
  body        text,
  at          timestamptz not null default now(),
  created_by  text
);
create index sales_activities_company_idx on public.sales_activities(company_id, at desc);
create index sales_activities_at_idx on public.sales_activities(at desc);

create table public.sales_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  subject     text not null default '',
  body        text not null default '',
  position    int not null default 0,
  created_at  timestamptz not null default now()
);

-- The operator's go-live checklist. Built-in tasks have a key (so new ones can be added later
-- without duplicating); the operator's own tasks have none.
create table public.sales_tasks (
  id          uuid primary key default gen_random_uuid(),
  key         text unique,
  section     text not null,
  title       text not null,
  how         text,
  done_at     timestamptz,
  note        text,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);

create table public.sales_settings (
  id              int primary key default 1 check (id = 1),
  your_name       text,
  address         text,
  youtube         text,
  daily_goal      int not null default 10 check (daily_goal between 1 and 200),
  followup_days   int not null default 4 check (followup_days between 1 and 60),
  timezone        text not null default 'Africa/Addis_Ababa',
  morning_email   boolean not null default true,
  digest_hour     int not null default 7 check (digest_hour between 0 and 23),
  last_digest_on  date,
  updated_at      timestamptz not null default now()
);
insert into public.sales_settings (id) values (1) on conflict do nothing;

alter table public.sales_companies enable row level security;
alter table public.sales_activities enable row level security;
alter table public.sales_templates enable row level security;
alter table public.sales_tasks enable row level security;
alter table public.sales_settings enable row level security;
revoke all on public.sales_companies from anon, authenticated;
revoke all on public.sales_activities from anon, authenticated;
revoke all on public.sales_templates from anon, authenticated;
revoke all on public.sales_tasks from anon, authenticated;
revoke all on public.sales_settings from anon, authenticated;
