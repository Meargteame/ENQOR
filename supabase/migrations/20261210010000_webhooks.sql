-- Module 7.1 — Outgoing webhooks (Session B).
-- A business registers endpoints (URL + events). Each event becomes one delivery row per endpoint,
-- sent with an HMAC-SHA256 signature and retried with backoff. The signing secret is stored
-- encrypted (AES-256-GCM, key in INTEGRATIONS_ENCRYPTION_KEY) because we need it to sign.

create table public.webhook_endpoints (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  url           text not null check (char_length(url) between 8 and 500),
  description   text check (char_length(description) <= 80),
  events        text[] not null default '{}',
  secret_enc    text not null,                       -- encrypted signing secret
  secret_last4  text not null,
  enabled       boolean not null default true,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index webhook_endpoints_org_idx on public.webhook_endpoints(org_id);
create trigger webhook_endpoints_touch before update on public.webhook_endpoints
  for each row execute function public.touch_updated_at();

create table public.webhook_deliveries (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  endpoint_id      uuid not null references public.webhook_endpoints(id) on delete cascade,
  event_id         uuid not null,                     -- same for every endpoint receiving one event
  event_type       text not null,
  payload          jsonb not null,
  status           text not null default 'pending',   -- pending | sending | succeeded | failed
  attempts         int not null default 0,
  max_attempts     int not null default 6,
  next_attempt_at  timestamptz not null default now(),
  locked_at        timestamptz,
  last_status_code int,
  last_error       text,
  last_duration_ms int,
  delivered_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index webhook_deliveries_due_idx on public.webhook_deliveries(next_attempt_at) where status = 'pending';
create index webhook_deliveries_org_idx on public.webhook_deliveries(org_id, created_at desc);
create index webhook_deliveries_endpoint_idx on public.webhook_deliveries(endpoint_id, created_at desc);
create trigger webhook_deliveries_touch before update on public.webhook_deliveries
  for each row execute function public.touch_updated_at();

-- Claims due deliveries for the sender (safe with concurrent runners), like claim_jobs.
create or replace function public.claim_webhook_deliveries(p_limit int default 25) returns setof public.webhook_deliveries
language plpgsql security definer set search_path = public as $$
begin
  update public.webhook_deliveries set status = 'pending', locked_at = null
   where status = 'sending' and locked_at < now() - interval '5 minutes';

  return query
  update public.webhook_deliveries d
     set status = 'sending', locked_at = now(), attempts = d.attempts + 1
   where d.id in (
     select id from public.webhook_deliveries
      where status = 'pending' and next_attempt_at <= now()
      order by next_attempt_at
      limit p_limit
      for update skip locked
   )
  returning d.*;
end $$;
revoke execute on function public.claim_webhook_deliveries(int) from public, anon, authenticated;

-- Admins only; writes go through server actions after an admin check.
alter table public.webhook_endpoints enable row level security;
create policy webhook_endpoints_select on public.webhook_endpoints for select using (public.is_admin(org_id));
create policy webhook_endpoints_insert on public.webhook_endpoints for insert with check (public.is_admin(org_id));
create policy webhook_endpoints_update on public.webhook_endpoints for update using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy webhook_endpoints_delete on public.webhook_endpoints for delete using (public.is_admin(org_id));

alter table public.webhook_deliveries enable row level security;
create policy webhook_deliveries_select on public.webhook_deliveries for select using (public.is_admin(org_id));
