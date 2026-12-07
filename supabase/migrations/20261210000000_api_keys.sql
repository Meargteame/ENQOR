-- Module 7.2 — API keys per business (Session B).
-- Server-to-server access to /api/enquiries (and future API). The full key is shown once at creation;
-- only its SHA-256 hash is stored, plus a short prefix and the last 4 characters for display.
create table public.api_keys (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 60),
  key_hash      text not null unique,                 -- hex sha256 of the full key
  prefix        text not null,                        -- e.g. 'enq_live_'
  last4         text not null check (char_length(last4) = 4),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  revoked_by    uuid references auth.users(id) on delete set null
);
create index api_keys_org_idx on public.api_keys(org_id, created_at desc);

-- Admins only. Writes normally go through server actions (service role) after an admin check;
-- these policies keep direct client access to the same rule.
alter table public.api_keys enable row level security;
create policy api_keys_select on public.api_keys for select using (public.is_admin(org_id));
create policy api_keys_insert on public.api_keys for insert with check (public.is_admin(org_id));
create policy api_keys_update on public.api_keys for update using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy api_keys_delete on public.api_keys for delete using (public.is_admin(org_id));
