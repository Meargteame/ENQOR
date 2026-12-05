-- ENQOR initial schema
-- Multi-tenant: every row belongs to an organization (one HVAC client).
-- Browser/server-user access goes through RLS (members only).
-- Webhooks and the job runner use the service role and bypass RLS.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Organizations (tenants) and members
-- ---------------------------------------------------------------------------
create table public.organizations (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  timezone          text not null default 'America/New_York',
  office_phone      text,                 -- where incoming calls are forwarded (E.164)
  sms_number        text unique,          -- the client's Twilio number (E.164)
  email_from        text,                 -- verified sender for customer email
  public_key        text not null unique default encode(gen_random_bytes(16), 'hex'),
  automation_paused boolean not null default false,  -- emergency stop
  settings          jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now()
);

create type public.member_role as enum ('owner', 'admin', 'staff');

create table public.memberships (
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        public.member_role not null default 'staff',
  full_name   text,
  phone       text,
  email       text,
  notify_sms  boolean not null default true,
  notify_email boolean not null default true,
  on_call     boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships(user_id);

-- ---------------------------------------------------------------------------
-- Leads and their history
-- ---------------------------------------------------------------------------
create type public.lead_status as enum ('new', 'contacted', 'qualified', 'quote_sent', 'booked', 'lost');
create type public.automation_state as enum ('active', 'paused', 'stopped');

create table public.leads (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  name              text,
  phone             text,             -- E.164
  email             text,
  address           text,
  source            text not null default 'web_form',  -- web_form | missed_call | sms | email | manual | gbp | facebook | other
  service_type      text not null default 'other',     -- no_heat | no_cool | repair | replacement | maintenance | other
  urgency           text not null default 'normal',    -- normal | emergency
  message           text,
  status            public.lead_status not null default 'new',
  lost_reason       text,
  assigned_to       uuid references auth.users(id) on delete set null,
  handed_off_at     timestamptz,
  automation        public.automation_state not null default 'active',
  sms_consent       boolean not null default false,
  sms_consent_at    timestamptz,
  consent_text      text,
  consent_source    text,
  first_response_at timestamptz,      -- first outbound touch (auto or human)
  first_human_contact_at timestamptz, -- first time a person contacted them
  last_inbound_at   timestamptz,
  quote_sent_at     timestamptz,
  quote_amount      numeric(12,2),
  booked_at         timestamptz,
  job_value         numeric(12,2),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index leads_org_created_idx on public.leads(org_id, created_at desc);
create index leads_org_status_idx on public.leads(org_id, status);
create index leads_org_phone_idx on public.leads(org_id, phone);
create index leads_org_email_idx on public.leads(org_id, lower(email));

create table public.lead_events (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations(id) on delete cascade,
  lead_id     uuid not null references public.leads(id) on delete cascade,
  type        text not null,       -- created | duplicate_enquiry | status_changed | claimed | note | call_attempt | automation_paused | ...
  actor       text not null default 'system',  -- system | user | customer
  actor_user_id uuid references auth.users(id) on delete set null,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index lead_events_lead_idx on public.lead_events(lead_id, created_at);

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  lead_id     uuid references public.leads(id) on delete cascade,
  direction   text not null,           -- outbound | inbound
  channel     text not null,           -- sms | email
  audience    text not null default 'customer',  -- customer | staff
  to_addr     text not null,
  from_addr   text,
  subject     text,
  body        text not null,
  status      text not null default 'queued',    -- queued | sent | delivered | failed | received | simulated
  provider_id text unique,
  error       text,
  automated   boolean not null default false,
  job_id      uuid,
  created_at  timestamptz not null default now()
);
create index messages_lead_idx on public.messages(lead_id, created_at);
create index messages_org_created_idx on public.messages(org_id, created_at desc);

create table public.calls (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  lead_id     uuid references public.leads(id) on delete set null,
  call_sid    text not null unique,     -- idempotency: Twilio may retry webhooks
  from_number text not null,
  to_number   text not null,
  dial_status text,                     -- completed | busy | no-answer | failed | canceled
  duration_s  int,
  missed      boolean not null default false,
  recovered_at timestamptz,             -- when staff/customer reconnected
  simulated   boolean not null default false,
  created_at  timestamptz not null default now()
);
create index calls_org_created_idx on public.calls(org_id, created_at desc);

create table public.opt_outs (
  org_id      uuid not null references public.organizations(id) on delete cascade,
  phone       text not null,
  channel     text not null default 'sms',
  source      text,                    -- keyword text that triggered it
  created_at  timestamptz not null default now(),
  primary key (org_id, phone, channel)
);

-- ---------------------------------------------------------------------------
-- Job queue: every automated action is a job, so it can be retried, held
-- during quiet hours, cancelled on handoff, and audited.
-- ---------------------------------------------------------------------------
create type public.job_status as enum ('pending', 'running', 'done', 'failed', 'cancelled', 'skipped');

create table public.jobs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  lead_id     uuid references public.leads(id) on delete cascade,
  kind        text not null,      -- customer_message | staff_notify | sla_check
  payload     jsonb not null default '{}'::jsonb,
  run_at      timestamptz not null default now(),
  status      public.job_status not null default 'pending',
  attempts    int not null default 0,
  max_attempts int not null default 4,
  last_error  text,
  result      text,
  locked_at   timestamptz,
  dedupe_key  text unique,        -- prevents duplicate messages from duplicate events
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index jobs_due_idx on public.jobs(run_at) where status = 'pending';
create index jobs_lead_idx on public.jobs(lead_id);

-- System alerts (failed automations, provider outages) shown in the dashboard.
create table public.alerts (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations(id) on delete cascade,
  lead_id     uuid references public.leads(id) on delete cascade,
  job_id      uuid references public.jobs(id) on delete set null,
  severity    text not null default 'error',  -- info | warning | error
  kind        text not null,
  message     text not null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
create index alerts_org_open_idx on public.alerts(org_id, created_at desc) where resolved_at is null;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger leads_touch before update on public.leads
  for each row execute function public.touch_updated_at();
create trigger jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

create or replace function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid());
$$;

create or replace function public.is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  );
$$;

-- Atomically claim due jobs for the runner (safe with concurrent runners).
create or replace function public.claim_jobs(p_limit int default 25) returns setof public.jobs
language plpgsql security definer set search_path = public as $$
begin
  -- Recover jobs stuck in "running" (runner crashed mid-job).
  update public.jobs set status = 'pending', locked_at = null
   where status = 'running' and locked_at < now() - interval '10 minutes';

  return query
  update public.jobs j
     set status = 'running', locked_at = now(), attempts = j.attempts + 1
   where j.id in (
     select id from public.jobs
      where status = 'pending' and run_at <= now()
      order by run_at
      limit p_limit
      for update skip locked
   )
  returning j.*;
end $$;

-- First signed-in user creates their organization and becomes its owner.
create or replace function public.create_organization(p_name text, p_timezone text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_email text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.organizations(name, timezone) values (p_name, coalesce(p_timezone, 'America/New_York'))
    returning id into v_org;
  insert into public.memberships(org_id, user_id, role, email, on_call)
    values (v_org, auth.uid(), 'owner', v_email, true);
  return v_org;
end $$;

revoke execute on function public.claim_jobs(int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security: members see only their organization's data.
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.memberships   enable row level security;
alter table public.leads         enable row level security;
alter table public.lead_events   enable row level security;
alter table public.messages      enable row level security;
alter table public.calls         enable row level security;
alter table public.opt_outs      enable row level security;
alter table public.jobs          enable row level security;
alter table public.alerts        enable row level security;

create policy org_select on public.organizations for select using (public.is_member(id));
create policy org_update on public.organizations for update using (public.is_admin(id)) with check (public.is_admin(id));

create policy mem_select on public.memberships for select using (public.is_member(org_id));
create policy mem_admin_write on public.memberships for all using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy mem_self_update on public.memberships for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy leads_select on public.leads for select using (public.is_member(org_id));
create policy leads_insert on public.leads for insert with check (public.is_member(org_id));
create policy leads_update on public.leads for update using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy leads_delete on public.leads for delete using (public.is_admin(org_id));

create policy events_select on public.lead_events for select using (public.is_member(org_id));
create policy events_insert on public.lead_events for insert with check (public.is_member(org_id));

create policy messages_select on public.messages for select using (public.is_member(org_id));
create policy calls_select on public.calls for select using (public.is_member(org_id));
create policy optouts_select on public.opt_outs for select using (public.is_member(org_id));
create policy jobs_select on public.jobs for select using (public.is_member(org_id));
create policy alerts_select on public.alerts for select using (public.is_member(org_id));
create policy alerts_update on public.alerts for update using (public.is_member(org_id)) with check (public.is_member(org_id));
