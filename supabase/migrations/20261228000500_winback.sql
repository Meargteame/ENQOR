-- Win-back texts: one message to past customers who agreed to marketing texts.
--
-- winback_campaigns: the message, who it's for and how many go out a day.
-- winback_texts: one row per person, with the consent it relied on, so there's a record of why each text was allowed.
-- Adds two tables and one function, and replaces undo_customer_import so an undo keeps customers who were texted.
-- Changes no data, so it can run before the deployment that uses it. Until it has run, the app hides win-back texts.
-- Needs 20261228000400_customer_import.sql first.
--
-- To undo: drop function public.winback_stats(uuid); drop table public.winback_texts, public.winback_campaigns;
--   then run the "create function public.undo_customer_import" part of 20261228000400 again as "create or replace".
create table public.winback_campaigns (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  name          text not null,
  body          text not null,
  months        int not null default 0,          -- not served for this many months; 0 = everyone
  per_day       int not null default 50 check (per_day between 1 and 500),
  status        text not null default 'sending' check (status in ('sending', 'paused', 'done', 'stopped')),
  pause_reason  text,                            -- set when ENQOR paused it, not a person
  total         int not null default 0,
  registered_by text not null,                   -- who confirmed the number is registered for marketing texts
  created_by    uuid,
  created_at    timestamptz not null default now(),
  ended_at      timestamptz,
  unique (id, org_id)
);
create index winback_campaigns_org on public.winback_campaigns (org_id, created_at desc);
-- One at a time, so two campaigns can't text the same person in one week.
create unique index winback_one_open on public.winback_campaigns (org_id) where status in ('sending', 'paused');

create table public.winback_texts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  campaign_id    uuid not null,
  customer_id    uuid not null,
  phone          text not null,
  status         text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  reason         text,                           -- why it failed or was skipped
  attempts       int not null default 0,
  claimed_at     timestamptz,
  sent_at        timestamptz,
  provider_id    text unique,
  consent_at     timestamptz not null,
  consent_source text,
  answer         text check (answer in ('reply', 'no', 'stop')),
  answered_at    timestamptz,
  created_at     timestamptz not null default now(),
  unique (campaign_id, phone),
  foreign key (campaign_id, org_id) references public.winback_campaigns (id, org_id) on delete cascade,
  foreign key (customer_id, org_id) references public.customers (id, org_id) on delete cascade
);
create index winback_texts_todo on public.winback_texts (campaign_id, status);
create index winback_texts_phone on public.winback_texts (org_id, phone, sent_at desc);
create index winback_texts_customer on public.winback_texts (customer_id);

alter table public.winback_campaigns enable row level security;
alter table public.winback_texts enable row level security;
revoke all on public.winback_campaigns, public.winback_texts from anon, authenticated;

-- Results of every campaign. A lead counts when that customer got in touch within 30 days of their text
-- (nobody gets two campaigns in 30 days, so no lead counts twice).
create function public.winback_stats(p_org uuid)
returns table (campaign_id uuid, waiting int, sent int, failed int, skipped int, replied int, said_no int, stopped int, leads int, booked int, value numeric)
language sql stable security definer set search_path = '' as $$
  with t as (
    select campaign_id,
      count(*) filter (where status in ('pending', 'sending')) as waiting,
      count(*) filter (where status = 'sent') as sent,
      count(*) filter (where status = 'failed') as failed,
      count(*) filter (where status = 'skipped') as skipped,
      count(*) filter (where answer = 'reply') as replied,
      count(*) filter (where answer = 'no') as said_no,
      count(*) filter (where answer = 'stop') as stopped
    from public.winback_texts where org_id = p_org group by campaign_id
  ), l as (
    select x.campaign_id, count(*) as leads,
      count(*) filter (where x.status = 'booked') as booked,
      coalesce(sum(coalesce(x.job_value, x.quote_amount)) filter (where x.status = 'booked'), 0) as value
    from (
      select distinct w.campaign_id, a.id, a.status, a.job_value, a.quote_amount
      from public.winback_texts w
      join public.leads a on a.org_id = w.org_id and (a.customer_id = w.customer_id or a.phone = w.phone)
        and a.created_at >= w.sent_at and a.created_at < w.sent_at + interval '30 days'
      where w.org_id = p_org and w.status = 'sent'
    ) x group by x.campaign_id
  )
  select t.campaign_id, t.waiting::int, t.sent::int, t.failed::int, t.skipped::int, t.replied::int, t.said_no::int, t.stopped::int,
    coalesce(l.leads, 0)::int, coalesce(l.booked, 0)::int, coalesce(l.value, 0)
  from t left join l using (campaign_id);
$$;
revoke all on function public.winback_stats(uuid) from public, anon, authenticated;
grant execute on function public.winback_stats(uuid) to service_role;

-- As before, and it now also keeps anyone who was sent a win-back text.
create or replace function public.undo_customer_import(p_org uuid, p_import uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.customers c
  where c.org_id = p_org and c.import_id = p_import and c.updated_at = c.created_at
    and not exists (select 1 from public.leads l where l.customer_id = c.id)
    and not exists (select 1 from public.appointments a where a.customer_id = c.id)
    and not exists (select 1 from public.quotes q where q.customer_id = c.id)
    and not exists (select 1 from public.winback_texts w where w.customer_id = c.id and w.status in ('sending', 'sent', 'failed'));
  get diagnostics n = row_count;
  update public.customer_imports set undone_at = now() where id = p_import and org_id = p_org;
  return n;
end $$;
