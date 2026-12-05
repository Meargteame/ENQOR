-- Module 1.1 — Customers.
-- One record per household/customer. Every lead (enquiry) links to a customer, so a returning
-- customer's enquiries, quotes and jobs show up together instead of as unrelated leads.
-- Matching (in the app): same phone OR same email within the business.

create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name        text,
  phone       text,             -- E.164
  email       text,
  address     text,
  equipment   text,             -- free text: "Carrier furnace 2014, Trane AC 2019"
  notes       text,             -- gate code, dog in yard, prefers mornings...
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index customers_org_phone_idx on public.customers(org_id, phone);
create index customers_org_email_idx on public.customers(org_id, lower(email));
create index customers_org_created_idx on public.customers(org_id, created_at desc);

create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

alter table public.leads add column customer_id uuid references public.customers(id) on delete set null;
create index leads_customer_idx on public.leads(customer_id);

alter table public.customers enable row level security;
create policy customers_select on public.customers for select using (public.is_member(org_id));
create policy customers_insert on public.customers for insert with check (public.is_member(org_id));
create policy customers_update on public.customers for update using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy customers_delete on public.customers for delete using (public.is_admin(org_id));

-- Backfill: walk existing leads oldest-first and attach each to a customer with the same phone or
-- email, creating one when none exists. Later leads fill in details the customer is missing.
do $$
declare
  l record;
  c uuid;
begin
  for l in select * from public.leads where customer_id is null order by created_at loop
    c := null;
    if l.phone is not null or l.email is not null then
      select id into c from public.customers
      where org_id = l.org_id
        and ((l.phone is not null and phone = l.phone) or (l.email is not null and lower(email) = lower(l.email)))
      order by created_at
      limit 1;
    end if;
    if c is null then
      insert into public.customers (org_id, name, phone, email, address, created_at)
      values (l.org_id, l.name, l.phone, l.email, l.address, l.created_at)
      returning id into c;
    else
      update public.customers set
        name = coalesce(name, l.name),
        phone = coalesce(phone, l.phone),
        email = coalesce(email, l.email),
        address = coalesce(address, l.address)
      where id = c;
    end if;
    update public.leads set customer_id = c where id = l.id;
  end loop;
end $$;
