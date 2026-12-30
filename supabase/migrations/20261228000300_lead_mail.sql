-- Leads from other sites (Google Local Services, Angi, Thumbtack, Yelp, Facebook), read from the emails they send.
--
-- lead_mailboxes: one private address per business, leads-<token>@<domain>, that those emails are forwarded to.
-- lead_mails: every email that arrived there and what became of it, so one ENQOR couldn't read is never lost.
-- A lead's email is deleted with the lead. Emails that never became one are deleted after 30 days by the app.
-- Server only: no policies, no grants. Adds two tables and changes nothing else, so it can run before
-- the deployment that uses it. Until it has run, the app hides lead emails.
--
-- To undo: drop table public.lead_mails; drop table public.lead_mailboxes;
create table public.lead_mailboxes (
  org_id     uuid primary key references public.organizations(id) on delete cascade,
  token      text not null unique check (token ~ '^[a-z0-9]{12}$'),
  text_back  boolean not null default false,   -- the business says these sites' customers agreed to texts
  created_at timestamptz not null default now()
);

create table public.lead_mails (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  provider_id text not null,                   -- the email's Message-ID, so a retry isn't a second lead
  site        text,                            -- google_lsa | angi | thumbtack | yelp | facebook, null = another sender
  outcome     text not null default 'new' check (outcome in ('new', 'lead', 'reply', 'aside', 'confirm')),
  sender      text not null,
  subject     text,
  body        text not null default '',
  link        text,                            -- the site's own "reply" page
  code        text,                            -- Gmail's forwarding confirmation code
  lead_id     uuid,
  created_at  timestamptz not null default now(),
  unique (org_id, provider_id),
  constraint lead_mails_same_org foreign key (lead_id, org_id) references public.leads (id, org_id) on delete cascade
);
create index lead_mails_org_created on public.lead_mails (org_id, created_at desc);
create index lead_mails_lead on public.lead_mails (lead_id);

alter table public.lead_mailboxes enable row level security;
alter table public.lead_mails enable row level security;
revoke all on public.lead_mailboxes from anon, authenticated;
revoke all on public.lead_mails from anon, authenticated;
