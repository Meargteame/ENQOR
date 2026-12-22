-- Tenant isolation test: a member of org A must not see org B's leads.
-- (Supabase's default table grants are mirrored in supabase_stub.sql.)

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

-- L-4: stuck jobs are retried only while attempts remain, and never after their message went out
do $$
declare n int; v_sent uuid; v_spent uuid; v_retry uuid; st text;
begin
  delete from public.jobs;
  insert into public.jobs(org_id, kind, status, attempts, max_attempts, locked_at)
    values ('10000000-0000-0000-0000-00000000000a', 'customer_message', 'running', 1, 4, now() - interval '20 minutes') returning id into v_sent;
  insert into public.messages(org_id, direction, channel, to_addr, body, job_id)
    values ('10000000-0000-0000-0000-00000000000a', 'outbound', 'sms', '+15125550100', 'hi', v_sent);
  insert into public.jobs(org_id, kind, status, attempts, max_attempts, locked_at)
    values ('10000000-0000-0000-0000-00000000000a', 'customer_message', 'running', 4, 4, now() - interval '20 minutes') returning id into v_spent;
  insert into public.jobs(org_id, kind, status, attempts, max_attempts, locked_at)
    values ('10000000-0000-0000-0000-00000000000a', 'customer_message', 'running', 1, 4, now() - interval '20 minutes') returning id into v_retry;

  select count(*) into n from public.claim_jobs(10);
  if n <> 1 then raise exception 'L-4: expected only the retryable stuck job to be claimed, got %', n; end if;
  select status::text into st from public.jobs where id = v_sent;
  if st <> 'done' then raise exception 'L-4: a job whose text went out was %', st; end if;
  select status::text into st from public.jobs where id = v_spent;
  if st <> 'failed' then raise exception 'L-4: a job with no attempts left was %', st; end if;
  select status::text into st from public.jobs where id = v_retry;
  if st <> 'running' then raise exception 'L-4: the retryable job was %', st; end if;
  delete from public.messages; delete from public.jobs;
end $$;

-- Review item 12: a signed-in session can't read (or write) any table directly, now or in later migrations.
do $$
declare t record;
begin
  for t in select c.oid::regclass as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') loop
    if has_table_privilege('authenticated', t.name, 'select, insert, update, delete') then
      raise exception 'a signed-in user has direct access to %', t.name;
    end if;
  end loop;
  create table public.made_by_a_later_migration (id int);
  if has_table_privilege('authenticated', 'public.made_by_a_later_migration', 'select') then
    raise exception 'a signed-in user could read a table created by a later migration';
  end if;
  drop table public.made_by_a_later_migration;
  if not has_table_privilege('service_role', 'public.leads', 'select') then raise exception 'the server lost read access'; end if;
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform count(*) from public.leads;
  raise exception 'a signed-in user could read leads directly';
exception when insufficient_privilege then null; end $$;
reset role;

-- The policies are still a second lock: if read access were ever granted again, businesses stay apart.
grant select on public.leads, public.organizations, public.memberships, public.lead_events to authenticated;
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

-- Signed-in users can't write to any table directly (FIX-LIST S-1 / S-6). Every write goes
-- through server code, which checks membership and permissions. Each attempt below must either
-- be refused outright or change nothing; the checks after `reset role` confirm nothing changed.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin delete from public.leads; exception when insufficient_privilege then null; end $$;
do $$ begin update public.leads set name = 'hacked'; exception when insufficient_privilege then null; end $$;
-- S-1: staff B tries to make themselves owner, then to move into org A as owner.
do $$ begin
  update public.memberships set role = 'owner' where user_id = auth.uid();
exception when insufficient_privilege then null; end $$;
do $$ begin
  update public.memberships set org_id = '10000000-0000-0000-0000-00000000000a', role = 'owner' where user_id = auth.uid();
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.memberships(org_id, user_id, role)
    values ('10000000-0000-0000-0000-00000000000a', auth.uid(), 'owner');
exception when insufficient_privilege then null; end $$;
-- Writing into another business's lead history.
do $$ begin
  insert into public.lead_events(org_id, lead_id, type)
    select '10000000-0000-0000-0000-00000000000b', id, 'note' from public.leads limit 1;
exception when insufficient_privilege or not_null_violation or foreign_key_violation then null; end $$;

-- Even the owner of A can't write directly (only the server can).
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin update public.organizations set name = 'renamed'; exception when insufficient_privilege then null; end $$;
do $$ begin update public.leads set name = 'edited directly'; exception when insufficient_privilege then null; end $$;

-- Anonymous visitors can't read anything.
set role anon;
set request.jwt.claim.sub = '';
do $$ declare n int; begin
  select count(*) into n from public.leads;
  raise exception 'anon could read leads (% rows)', n;
exception when insufficient_privilege then null; end $$;

reset role;
do $$
begin
  if (select count(*) from public.leads) <> 2 then raise exception 'a direct delete removed leads'; end if;
  if exists (select 1 from public.leads where name in ('hacked', 'edited directly')) then
    raise exception 'a direct update changed a lead';
  end if;
  if exists (select 1 from public.organizations where name = 'renamed') then
    raise exception 'a direct update renamed a business';
  end if;
  if (select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-00000000000b') <> 1
     or not exists (select 1 from public.memberships
                    where user_id = '00000000-0000-0000-0000-00000000000b'
                      and org_id = '10000000-0000-0000-0000-00000000000b' and role = 'staff') then
    raise exception 'S-1: staff B changed their own role or business';
  end if;
  if exists (select 1 from public.lead_events) then raise exception 'a direct insert wrote lead history'; end if;
end $$;

-- a user without membership can create an organization and becomes owner
insert into auth.users(id, email) values ('00000000-0000-0000-0000-00000000000c', 'c@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$
declare v uuid; n int;
begin
  v := public.create_organization('Org C', 'America/Chicago');
  select count(*) into n from public.organizations;
  if n <> 1 then raise exception 'new owner sees % orgs', n; end if;
  -- S-8: a made-up time zone falls back to the default instead of breaking the weekly summaries.
  v := public.create_organization('  ', 'Mars/Olympus_Mons');
  if (select timezone from public.organizations where id = v) <> 'America/New_York' then
    raise exception 'create_organization accepted an invalid time zone';
  end if;
  if (select name from public.organizations where id = v) <> 'My HVAC company' then
    raise exception 'create_organization accepted a blank name';
  end if;
end $$;
reset role;

-- S-4: the rate limiter counts per bucket and window, and only the server can call it.
do $$
begin
  if not public.hit_rate_limit('test:a', 2, 600) then raise exception 'rate limit: 1st hit refused'; end if;
  if not public.hit_rate_limit('test:a', 2, 600) then raise exception 'rate limit: 2nd hit refused'; end if;
  if public.hit_rate_limit('test:a', 2, 600) then raise exception 'rate limit: 3rd hit allowed'; end if;
  if not public.hit_rate_limit('test:b', 2, 600) then raise exception 'rate limit: buckets not separate'; end if;
end $$;
set role authenticated;
do $$ begin
  perform public.hit_rate_limit('test:c', 2, 600);
  raise exception 'a signed-in user could call hit_rate_limit';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform count(*) from public.rate_limits;
  raise exception 'a signed-in user could read rate_limits';
exception when insufficient_privilege then null; end $$;
reset role;

-- B-7: contact locks are exclusive until released (or expired), and server-only.
do $$
declare o uuid := '10000000-0000-0000-0000-00000000000a';
begin
  if not public.acquire_contact_lock(o, '+15125550142', 15) then raise exception 'lock: first acquire failed'; end if;
  if public.acquire_contact_lock(o, '+15125550142', 15) then raise exception 'lock: second acquire succeeded'; end if;
  if not public.acquire_contact_lock(o, '+15125550143', 15) then raise exception 'lock: contacts not separate'; end if;
  perform public.release_contact_lock(o, '+15125550142');
  if not public.acquire_contact_lock(o, '+15125550142', 15) then raise exception 'lock: not released'; end if;
  update public.contact_locks set locked_until = now() - interval '1 second' where contact = '+15125550142';
  if not public.acquire_contact_lock(o, '+15125550142', 15) then raise exception 'lock: expired lock not taken over'; end if;
end $$;
set role authenticated;
do $$ begin
  perform public.acquire_contact_lock('10000000-0000-0000-0000-00000000000a', 'x', 15);
  raise exception 'a signed-in user could take a contact lock';
exception when insufficient_privilege then null; end $$;
reset role;

-- L-6: a record can't be attached to another business's lead or customer, and deletes still work
do $$
declare v_lead uuid; v_cust uuid; v_call uuid; n int;
begin
  select id into v_lead from public.leads where org_id = '10000000-0000-0000-0000-00000000000b' limit 1;
  begin
    insert into public.messages(org_id, lead_id, direction, channel, to_addr, body)
      values ('10000000-0000-0000-0000-00000000000a', v_lead, 'outbound', 'sms', '+15125550100', 'x');
    raise exception 'L-6: a message was attached to another business''s lead';
  exception when foreign_key_violation then null; end;

  insert into public.customers(org_id, name) values ('10000000-0000-0000-0000-00000000000b', 'Cust B') returning id into v_cust;
  begin
    update public.leads set customer_id = v_cust where org_id = '10000000-0000-0000-0000-00000000000a';
    raise exception 'L-6: a lead was linked to another business''s customer';
  exception when foreign_key_violation then null; end;

  -- same business still works, and deleting the lead clears the call's link instead of failing
  update public.leads set customer_id = v_cust where id = v_lead;
  insert into public.calls(org_id, lead_id, call_sid, from_number, to_number)
    values ('10000000-0000-0000-0000-00000000000b', v_lead, 'CA-l6', '+15125550100', '+15125550101') returning id into v_call;
  insert into public.messages(org_id, lead_id, direction, channel, to_addr, body)
    values ('10000000-0000-0000-0000-00000000000b', v_lead, 'outbound', 'sms', '+15125550100', 'x');
  delete from public.customers where id = v_cust;
  if (select customer_id from public.leads where id = v_lead) is not null then raise exception 'L-6: customer link not cleared'; end if;
  delete from public.leads where id = v_lead;
  select count(*) into n from public.calls where id = v_call and lead_id is null and org_id = '10000000-0000-0000-0000-00000000000b';
  if n <> 1 then raise exception 'L-6: deleting a lead did not keep the call with its link cleared'; end if;
  if exists (select 1 from public.messages where lead_id = v_lead) then raise exception 'L-6: messages not deleted with the lead'; end if;
end $$;

-- L-7: account lookup by email works past 1,000 users and only for the server
do $$
begin
  if public.auth_user_id_by_email(' A@Example.com ') <> '00000000-0000-0000-0000-00000000000a' then
    raise exception 'L-7: user lookup by email failed';
  end if;
  if public.auth_user_id_by_email('nobody@example.com') is not null then raise exception 'L-7: lookup invented a user'; end if;
end $$;
set role authenticated;
do $$ begin
  perform public.auth_user_id_by_email('a@example.com');
  raise exception 'L-7: a signed-in user could look up accounts by email';
exception when insufficient_privilege then null; end $$;
reset role;

-- L-7: invitations are server only
insert into public.invitations(org_id, email, role) values ('10000000-0000-0000-0000-00000000000a', 'b@example.com', 'staff');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform 1 from public.invitations;
  raise exception 'L-7: a signed-in user could read invitations';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.invitations(org_id, email) values ('10000000-0000-0000-0000-00000000000a', 'x@example.com');
  raise exception 'L-7: a signed-in user could create an invitation';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  insert into public.invitations(org_id, email) values ('10000000-0000-0000-0000-00000000000a', 'Mixed@Example.com');
  raise exception 'L-7: an uppercase email was stored';
exception when check_violation then null; end $$;
delete from public.invitations;

select 'ALL RLS TESTS PASSED' as result;
