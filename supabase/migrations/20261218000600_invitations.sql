-- FIX-LIST L-7: inviting someone who already has an ENQOR account added them to the business straight
-- away, without asking. Now they get an invitation they accept or decline when they next sign in.
-- (A brand-new account is still added directly: signing in from the invite email is the acceptance.)
-- Server only: the app reads and writes this through the service role.

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  email       text not null check (email = lower(trim(email))),
  role        text not null default 'staff' check (role in ('admin', 'staff')),
  full_name   text,
  invited_by  uuid,
  created_at  timestamptz not null default now(),
  unique (org_id, email)
);
create index invitations_email_idx on public.invitations(email);

alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated;
