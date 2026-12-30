-- Lead source tracking: which ad a lead came from.
--
-- tracking_numbers: extra phone numbers, one per ad. Calls and texts to them work like the main number.
-- lead_origins: the ad behind a lead (an ad number, or the campaign tags on a website link). One per lead,
-- the first one known. The name is kept here too, so old leads still say where they came from after an ad is removed.
-- Server only: no policies, no grants. Adds two tables and changes nothing else, so it can run before
-- the deployment that uses it. Until it has run, the app hides ad tracking.
--
-- To undo: drop table public.lead_origins; drop table public.tracking_numbers;
create table public.tracking_numbers (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  phone        text not null unique,            -- E.164
  name         text not null check (char_length(name) between 1 and 60),
  monthly_cost numeric(10,2) check (monthly_cost >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tracking_numbers_org on public.tracking_numbers (org_id);
create trigger tracking_numbers_touch before update on public.tracking_numbers
  for each row execute function public.touch_updated_at();

create table public.lead_origins (
  lead_id      uuid primary key,
  org_id       uuid not null,
  number_id    uuid references public.tracking_numbers(id) on delete set null,
  name         text not null,
  utm_source   text,
  utm_medium   text,
  utm_campaign text,
  created_at   timestamptz not null default now(),
  constraint lead_origins_same_org foreign key (lead_id, org_id) references public.leads (id, org_id) on delete cascade
);
create index lead_origins_org_created on public.lead_origins (org_id, created_at desc);
create index lead_origins_number on public.lead_origins (number_id);

alter table public.tracking_numbers enable row level security;
alter table public.lead_origins enable row level security;
revoke all on public.tracking_numbers from anon, authenticated;
revoke all on public.lead_origins from anon, authenticated;
