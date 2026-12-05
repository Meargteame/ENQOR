-- Tenant isolation test: a member of org A must not see org B's leads.
grant select, insert, update, delete on all tables in schema public to authenticated;

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

insert into public.organizations(id, name) values
  ('10000000-0000-0000-0000-00000000000a', 'Org A'),
  ('10000000-0000-0000-0000-00000000000b', 'Org B');

insert into public.memberships(org_id, user_id, role) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'staff');

insert into public.leads(org_id, name) values
  ('10000000-0000-0000-0000-00000000000a', 'Lead of A'),
  ('10000000-0000-0000-0000-00000000000b', 'Lead of B');

insert into public.jobs(org_id, kind, run_at) values
  ('10000000-0000-0000-0000-00000000000a', 'staff_notify', now() - interval '1 minute'),
  ('10000000-0000-0000-0000-00000000000a', 'staff_notify', now() + interval '1 hour');

-- claim_jobs returns only due jobs, and only once
do $$
declare n int;
begin
  select count(*) into n from public.claim_jobs(10);
  if n <> 1 then raise exception 'claim_jobs expected 1 due job, got %', n; end if;
  select count(*) into n from public.claim_jobs(10);
  if n <> 0 then raise exception 'claim_jobs re-claimed a running job'; end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare n int;
begin
  select count(*) into n from public.leads;
  if n <> 1 then raise exception 'user A sees % leads, expected 1', n; end if;
  if exists (select 1 from public.leads where name = 'Lead of B') then
    raise exception 'user A can see org B lead';
  end if;
end $$;

-- user B (staff) cannot delete, cannot see A
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
declare n int;
begin
  delete from public.leads;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'staff deleted % leads', n; end if;
  update public.leads set name = 'hacked' where name = 'Lead of A';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'user B updated org A lead'; end if;
end $$;

-- a user without membership can create an organization and becomes owner
reset role;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-00000000000c', 'c@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
declare v uuid; n int;
begin
  v := public.create_organization('Org C', 'America/Chicago');
  select count(*) into n from public.organizations;
  if n <> 1 then raise exception 'new owner sees % orgs', n; end if;
end $$;
reset role;

select 'ALL RLS TESTS PASSED' as result;
