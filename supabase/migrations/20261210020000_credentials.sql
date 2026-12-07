-- R.3 — Credential storage per business (Session B).
-- One row per business per provider. All field values live in one encrypted JSON blob
-- (AES-256-GCM, see src/lib/integrations/crypto.ts); `hints` holds only what is safe to show
-- (non-secret fields in full, secret fields as their last 4 characters). The server never sends
-- secrets_enc to the browser.
create table public.integration_credentials (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  provider         text not null,                      -- twilio | resend | (CRM providers later)
  secrets_enc      text not null,
  hints            jsonb not null default '{}',
  status           text not null default 'unchecked',  -- unchecked | ok | failed
  last_checked_at  timestamptz,
  last_error       text,
  created_by       uuid references auth.users(id) on delete set null,
  updated_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (org_id, provider)
);
create trigger integration_credentials_touch before update on public.integration_credentials
  for each row execute function public.touch_updated_at();

alter table public.integration_credentials enable row level security;
create policy integration_credentials_select on public.integration_credentials for select using (public.is_admin(org_id));
create policy integration_credentials_insert on public.integration_credentials for insert with check (public.is_admin(org_id));
create policy integration_credentials_update on public.integration_credentials for update using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy integration_credentials_delete on public.integration_credentials for delete using (public.is_admin(org_id));
