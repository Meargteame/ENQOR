-- R.1 — audit log of user actions outside a lead's own history: settings changes, team changes,
-- deletions and the emergency stop. Append-only: there are no update or delete policies, and the
-- app writes with the service role. Owners and admins can read their business's log.
create table public.audit_log (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_label   text,                 -- name or email at the time, kept if the person is later removed
  action        text not null,        -- settings.changed | team.invited | team.updated | team.removed | lead.deleted | customer.updated
  target_type   text,
  target_id     text,
  summary       text not null,        -- one plain sentence
  changes       jsonb not null default '{}'::jsonb,  -- { "path": [before, after] }
  created_at    timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log(org_id, created_at desc);

alter table public.audit_log enable row level security;
create policy audit_log_select on public.audit_log for select using (public.is_admin(org_id));
