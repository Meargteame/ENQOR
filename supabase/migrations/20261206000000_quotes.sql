-- Module 5 — Quotes. A lead can have several quotes (e.g. a revised one); each quote can offer up to
-- three options (Good / Better / Best). Status: draft → sent → accepted | declined | expired.
create table public.quotes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  lead_id        uuid not null references public.leads(id) on delete cascade,
  customer_id    uuid references public.customers(id) on delete set null,
  title          text not null default 'Quote',
  options        jsonb not null default '[]'::jsonb,   -- [{ "label": "Better", "amount": 8900, "note": "..." }]
  chosen_option  int,                                  -- index into options once accepted
  status         text not null default 'draft',        -- draft | sent | accepted | declined | expired
  sent_at        timestamptz,
  expires_at     timestamptz,
  responded_at   timestamptz,                          -- first customer reply after it was sent
  decided_at     timestamptz,                          -- accepted / declined / expired
  decline_reason text,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint quotes_status check (status in ('draft', 'sent', 'accepted', 'declined', 'expired'))
);
create index quotes_org_open_idx on public.quotes(org_id, sent_at) where status = 'sent';
create index quotes_lead_idx on public.quotes(lead_id);

create trigger quotes_touch before update on public.quotes
  for each row execute function public.touch_updated_at();

alter table public.quotes enable row level security;
create policy quotes_select on public.quotes for select using (public.is_member(org_id));
create policy quotes_insert on public.quotes for insert with check (public.is_member(org_id));
create policy quotes_update on public.quotes for update using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy quotes_delete on public.quotes for delete using (public.is_admin(org_id));
