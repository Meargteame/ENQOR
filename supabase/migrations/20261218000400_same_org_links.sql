-- FIX-LIST L-6: a record attached to a lead or customer must belong to the same business.
-- Until now only lead_id / customer_id was checked, so server code with a bug could attach one
-- business's message, call or visit to another business's lead. These composite foreign keys make the
-- database refuse that. Their delete actions match the existing keys (cascade, or clear the link).
--
-- Existing rows are checked at the end; if any old row breaks the rule, the check is reported as a
-- notice and the key still applies to every new or changed row.

alter table public.leads     add constraint leads_id_org_key     unique (id, org_id);
alter table public.customers add constraint customers_id_org_key unique (id, org_id);

alter table public.lead_events  add constraint lead_events_same_org  foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;
alter table public.messages     add constraint messages_same_org     foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;
alter table public.calls        add constraint calls_same_org        foreign key (lead_id, org_id) references public.leads(id, org_id) on delete set null (lead_id) not valid;
alter table public.jobs         add constraint jobs_same_org         foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;
alter table public.alerts       add constraint alerts_same_org       foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;
alter table public.tasks        add constraint tasks_same_org        foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;
alter table public.appointments add constraint appointments_same_org foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;
alter table public.quotes       add constraint quotes_same_org       foreign key (lead_id, org_id) references public.leads(id, org_id) on delete cascade not valid;

alter table public.leads        add constraint leads_customer_same_org        foreign key (customer_id, org_id) references public.customers(id, org_id) on delete set null (customer_id) not valid;
alter table public.appointments add constraint appointments_customer_same_org foreign key (customer_id, org_id) references public.customers(id, org_id) on delete set null (customer_id) not valid;
alter table public.quotes       add constraint quotes_customer_same_org       foreign key (customer_id, org_id) references public.customers(id, org_id) on delete set null (customer_id) not valid;

do $$
declare r record;
begin
  for r in
    select conrelid::regclass as tbl, conname from pg_constraint
     where connamespace = 'public'::regnamespace and contype = 'f' and not convalidated
       and conname like '%same_org'
  loop
    begin
      execute format('alter table %s validate constraint %I', r.tbl, r.conname);
    exception when foreign_key_violation then
      raise notice 'L-6: % has old rows linked across businesses; % applies to new rows only. Fix those rows, then run: alter table % validate constraint %;', r.tbl, r.conname, r.tbl, r.conname;
    end;
  end loop;
end $$;
