-- Importing past customers from a file.
--
-- customer_imports: one row per file, so an import can be seen later and undone.
-- customers: when they were last served, whether they agreed to marketing texts (and who says so), and the file they came from.
-- Adds one table, four empty columns and one function. Changes no data, so it can run before the deployment that uses it.
-- Until it has run, the app hides the import.
--
-- To undo: drop function public.undo_customer_import(uuid, uuid);
--   alter table public.customers drop column last_service_on, drop column marketing_ok_at, drop column marketing_ok_source, drop column import_id;
--   drop table public.customer_imports;
create table public.customer_imports (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  file_name  text not null,
  created_by uuid,
  rows       int not null default 0,
  added      int not null default 0,
  updated    int not null default 0,
  done_at    timestamptz,
  undone_at  timestamptz,
  created_at timestamptz not null default now(),
  unique (id, org_id)
);
create index customer_imports_org on public.customer_imports (org_id, created_at desc);
alter table public.customer_imports enable row level security;
revoke all on public.customer_imports from anon, authenticated;

alter table public.customers
  add column last_service_on     date,
  add column marketing_ok_at     timestamptz,  -- set only when the business's own list says yes
  add column marketing_ok_source text,
  add column import_id           uuid,
  add constraint customers_import_same_org foreign key (import_id, org_id) references public.customer_imports (id, org_id) on delete set null (import_id);
create index customers_import on public.customers (import_id) where import_id is not null;

-- Removes the customers an import added, except any that have been in touch or were edited since.
create function public.undo_customer_import(p_org uuid, p_import uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.customers c
  where c.org_id = p_org and c.import_id = p_import and c.updated_at = c.created_at
    and not exists (select 1 from public.leads l where l.customer_id = c.id)
    and not exists (select 1 from public.appointments a where a.customer_id = c.id)
    and not exists (select 1 from public.quotes q where q.customer_id = c.id);
  get diagnostics n = row_count;
  update public.customer_imports set undone_at = now() where id = p_import and org_id = p_org;
  return n;
end $$;
revoke all on function public.undo_customer_import(uuid, uuid) from public, anon, authenticated;
grant execute on function public.undo_customer_import(uuid, uuid) to service_role;
