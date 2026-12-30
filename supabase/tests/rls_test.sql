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

-- Phone alerts: devices are server only
insert into public.push_devices(user_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-00000000000a', 'https://fcm.googleapis.com/fcm/send/x', 'k', 'a');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform 1 from public.push_devices;
  raise exception 'push: a signed-in user could read devices';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.push_devices(user_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-00000000000a', 'https://fcm.googleapis.com/fcm/send/y', 'k', 'a');
  raise exception 'push: a signed-in user could add a device directly';
exception when insufficient_privilege then null; end $$;
reset role;
delete from public.push_devices;

-- Ad tracking: server only, one business per number, and a lead's ad goes with the lead
insert into public.tracking_numbers(id, org_id, phone, name) values ('70000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', '+16145550190', 'Google Ads');
do $$ declare l uuid; begin
  insert into public.leads(org_id, phone) values ('10000000-0000-0000-0000-00000000000a', '+16145550191') returning id into l;
  insert into public.lead_origins(lead_id, org_id, number_id, name) values (l, '10000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-00000000000a', 'Google Ads');
  begin
    insert into public.tracking_numbers(org_id, phone, name) values ('10000000-0000-0000-0000-00000000000b', '+16145550190', 'Theirs');
    raise exception 'ads: two businesses share a number';
  exception when unique_violation then null; end;
  begin
    update public.lead_origins set org_id = '10000000-0000-0000-0000-00000000000b' where lead_id = l;
    raise exception 'ads: a lead''s ad was filed under another business';
  exception when foreign_key_violation then null; end;
  delete from public.tracking_numbers;
  if (select number_id is not null or name <> 'Google Ads' from public.lead_origins where lead_id = l) then raise exception 'ads: removing a number lost the ad name'; end if;
  delete from public.leads where id = l;
  if exists (select 1 from public.lead_origins where lead_id = l) then raise exception 'ads: a deleted lead left its ad behind'; end if;
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform 1 from public.tracking_numbers; raise exception 'ads: a signed-in user could read ad numbers'; exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public.lead_origins; raise exception 'ads: a signed-in user could read lead origins'; exception when insufficient_privilege then null; end $$;
reset role;

-- Lead emails: server only, no email twice, and a lead's email goes with the lead
do $$ declare l uuid; begin
  insert into public.lead_mailboxes(org_id, token) values ('10000000-0000-0000-0000-00000000000a', 'abcdefgh2345');
  if (select text_back from public.lead_mailboxes) then raise exception 'lead mail: texting is on by default'; end if;
  insert into public.leads(org_id, phone) values ('10000000-0000-0000-0000-00000000000a', '+16145550192') returning id into l;
  insert into public.lead_mails(org_id, provider_id, sender, outcome, lead_id) values ('10000000-0000-0000-0000-00000000000a', 'm1', 'angi', 'lead', l);
  begin
    insert into public.lead_mails(org_id, provider_id, sender) values ('10000000-0000-0000-0000-00000000000a', 'm1', 'angi');
    raise exception 'lead mail: the same email twice';
  exception when unique_violation then null; end;
  begin
    insert into public.lead_mails(org_id, provider_id, sender, lead_id) values ('10000000-0000-0000-0000-00000000000b', 'm2', 'angi', l);
    raise exception 'lead mail: filed under another business''s lead';
  exception when foreign_key_violation then null; end;
  delete from public.leads where id = l;
  if exists (select 1 from public.lead_mails) then raise exception 'lead mail: a deleted lead left its email behind'; end if;
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform 1 from public.lead_mailboxes; raise exception 'lead mail: a signed-in user could read addresses'; exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public.lead_mails; raise exception 'lead mail: a signed-in user could read emails'; exception when insufficient_privilege then null; end $$;
reset role;

-- Customer import: undo removes only customers nobody has touched, and only in the right business
do $$ declare i uuid; kept uuid; edited uuid; n int; begin
  insert into public.customer_imports(org_id, file_name) values ('10000000-0000-0000-0000-00000000000a', 'old.csv') returning id into i;
  insert into public.customers(org_id, import_id, name) values ('10000000-0000-0000-0000-00000000000a', i, 'Untouched');
  insert into public.customers(org_id, import_id, name) values ('10000000-0000-0000-0000-00000000000a', i, 'Called') returning id into kept;
  insert into public.customers(org_id, import_id, name, created_at, updated_at) values ('10000000-0000-0000-0000-00000000000a', i, 'Edited', now() - interval '1 day', now()) returning id into edited;
  insert into public.leads(org_id, customer_id, phone) values ('10000000-0000-0000-0000-00000000000a', kept, '+16145550193');
  begin
    insert into public.customers(org_id, import_id, name) values ('10000000-0000-0000-0000-00000000000b', i, 'Theirs');
    raise exception 'import: a customer filed under another business''s import';
  exception when foreign_key_violation then null; end;
  if public.undo_customer_import('10000000-0000-0000-0000-00000000000b', i) <> 0 then raise exception 'import: another business undid it'; end if;
  n := public.undo_customer_import('10000000-0000-0000-0000-00000000000a', i);
  if n <> 1 or not exists (select 1 from public.customers where id = kept) or not exists (select 1 from public.customers where id = edited) then raise exception 'import: undo removed the wrong customers (%)', n; end if;
  delete from public.leads where customer_id = kept;
  delete from public.customers where id in (kept, edited);
  delete from public.customer_imports where id = i;
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform 1 from public.customer_imports; raise exception 'import: a signed-in user could read imports'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.undo_customer_import('10000000-0000-0000-0000-00000000000a', gen_random_uuid()); raise exception 'import: a signed-in user could undo one'; exception when insufficient_privilege then null; end $$;
reset role;

-- Win-back: one open campaign, nobody twice, results count each lead once, and undoing an import keeps who was texted
do $$ declare o uuid := '10000000-0000-0000-0000-00000000000a'; i uuid; c uuid; c2 uuid; a uuid; b uuid; r record; begin
  insert into public.customer_imports(org_id, file_name) values (o, 'w.csv') returning id into i;
  insert into public.customers(org_id, import_id, name, phone) values (o, i, 'Texted', '+16145550301') returning id into a;
  insert into public.customers(org_id, import_id, name, phone) values (o, i, 'Waiting', '+16145550302') returning id into b;
  insert into public.winback_campaigns(org_id, name, body, registered_by) values (o, 'Tune-up', 'Hi', 'Sam') returning id into c;
  begin
    insert into public.winback_campaigns(org_id, name, body, registered_by, status) values (o, 'Two', 'Hi', 'Sam', 'paused');
    raise exception 'win-back: two open campaigns';
  exception when unique_violation then null; end;
  insert into public.winback_texts(org_id, campaign_id, customer_id, phone, status, sent_at, consent_at, answer) values (o, c, a, '+16145550301', 'sent', now() - interval '5 days', now(), 'reply');
  insert into public.winback_texts(org_id, campaign_id, customer_id, phone, consent_at) values (o, c, b, '+16145550302', now());
  begin
    insert into public.winback_texts(org_id, campaign_id, customer_id, phone, consent_at) values (o, c, b, '+16145550301', now());
    raise exception 'win-back: the same number twice';
  exception when unique_violation then null; end;
  begin
    insert into public.winback_texts(org_id, campaign_id, customer_id, phone) values (o, c, b, '+16145550303');
    raise exception 'win-back: a text with no consent on it';
  exception when not_null_violation then null; end;
  begin
    insert into public.winback_texts(org_id, campaign_id, customer_id, phone, consent_at) values ('10000000-0000-0000-0000-00000000000b', c, b, '+16145550304', now());
    raise exception 'win-back: filed under another business''s campaign';
  exception when foreign_key_violation then null; end;
  insert into public.leads(org_id, customer_id, phone, status, job_value, created_at) values (o, a, '+16145550301', 'booked', 400, now() - interval '4 days');
  insert into public.leads(org_id, customer_id, phone, created_at) values (o, a, '+16145550301', now() - interval '3 days');
  insert into public.leads(org_id, customer_id, phone, status, job_value, created_at) values (o, a, '+16145550301', 'booked', 999, now() - interval '9 days');
  select * into r from public.winback_stats(o);
  if (r.waiting, r.sent, r.replied, r.leads, r.booked, r.value) is distinct from (1, 1, 1, 2, 1, 400::numeric) then raise exception 'win-back: wrong results %', r; end if;
  if exists (select 1 from public.winback_stats('10000000-0000-0000-0000-00000000000b')) then raise exception 'win-back: another business''s results'; end if;
  delete from public.leads where customer_id = a;
  if public.undo_customer_import(o, i) <> 1 or not exists (select 1 from public.customers where id = a) then raise exception 'win-back: undo removed someone who was texted'; end if;
  delete from public.customers where id = a;
  if exists (select 1 from public.winback_texts) then raise exception 'win-back: a deleted customer left texts behind'; end if;
  delete from public.winback_campaigns; delete from public.customer_imports where id = i;
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform 1 from public.winback_campaigns; raise exception 'win-back: a signed-in user could read campaigns'; exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public.winback_texts; raise exception 'win-back: a signed-in user could read texts'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.winback_stats('10000000-0000-0000-0000-00000000000a'); raise exception 'win-back: a signed-in user could read results'; exception when insufficient_privilege then null; end $$;
reset role;

-- Maintenance plans: one open plan per customer, one reminder per tune-up, consent needs a source, and an import undo keeps members
do $$ declare o uuid := '10000000-0000-0000-0000-00000000000a'; i uuid; a uuid; b uuid; p uuid; begin
  insert into public.customer_imports(org_id, file_name) values (o, 'p.csv') returning id into i;
  insert into public.customers(org_id, import_id, name, phone) values (o, i, 'Member', '+16145550401') returning id into a;
  insert into public.customers(org_id, import_id, name, phone) values (o, i, 'Not a member', '+16145550402') returning id into b;
  insert into public.maintenance_plans(org_id, customer_id, name, started_on, renews_on, next_visit_on) values (o, a, 'Plan', '2026-01-01', '2027-01-01', '2026-07-01') returning id into p;
  begin
    insert into public.maintenance_plans(org_id, customer_id, name, started_on, renews_on, next_visit_on) values (o, a, 'Two', '2026-01-01', '2027-01-01', '2026-07-01');
    raise exception 'plans: two open plans for one customer';
  exception when unique_violation then null; end;
  begin
    insert into public.maintenance_plans(org_id, customer_id, name, started_on, renews_on, next_visit_on) values ('10000000-0000-0000-0000-00000000000b', b, 'X', '2026-01-01', '2027-01-01', '2026-07-01');
    raise exception 'plans: another business''s customer';
  exception when foreign_key_violation then null; end;
  begin
    update public.maintenance_plans set texts_ok_at = now() where id = p;
    raise exception 'plans: a yes to texts with no source';
  exception when check_violation then null; end;
  insert into public.plan_reminders(org_id, plan_id, customer_id, due_on, channel, to_addr) values (o, p, a, '2026-07-01', 'sms', '+16145550401');
  begin
    insert into public.plan_reminders(org_id, plan_id, customer_id, due_on, channel, to_addr) values (o, p, a, '2026-07-01', 'email', 'a@b.test');
    raise exception 'plans: reminded twice about one tune-up';
  exception when unique_violation then null; end;
  if public.undo_customer_import(o, i) <> 1 or not exists (select 1 from public.customers where id = a) then raise exception 'plans: undo removed a member'; end if;
  update public.maintenance_plans set ended_at = now() where id = p;
  insert into public.maintenance_plans(org_id, customer_id, name, started_on, renews_on, next_visit_on) values (o, a, 'Again', '2026-01-01', '2027-01-01', '2026-07-01');
  delete from public.customers where id = a;
  if exists (select 1 from public.maintenance_plans) or exists (select 1 from public.plan_reminders) then raise exception 'plans: a deleted customer left a plan behind'; end if;
  delete from public.customer_imports where id = i;
end $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform 1 from public.maintenance_plans; raise exception 'plans: a signed-in user could read plans'; exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public.plan_reminders; raise exception 'plans: a signed-in user could read reminders'; exception when insufficient_privilege then null; end $$;
reset role;

-- Inbox: who is waiting for a person
do $$
declare
  o uuid := '10000000-0000-0000-0000-00000000000a';
  me uuid := '00000000-0000-0000-0000-00000000000a';
  s timestamptz := now() - interval '1 day';
  before int; form uuid; thanks uuid; typed uuid; mine uuid; r record;
begin
  before := public.inbox_waiting(o, s);
  -- Filled in the form, only an automatic reply so far.
  insert into public.leads(org_id, source, message) values (o, 'web_form', 'No heat') returning id into form;
  insert into public.lead_events(org_id, lead_id, type, actor, data, created_at) values (o, form, 'created', 'customer', '{"source":"web_form"}', now() - interval '50 min');
  insert into public.messages(org_id, lead_id, direction, channel, to_addr, body, automated, created_at) values (o, form, 'outbound', 'sms', '+1', 'We got it', true, now() - interval '49 min');
  -- Answered by a person, then wrote twice more.
  insert into public.leads(org_id, source) values (o, 'sms') returning id into thanks;
  insert into public.messages(org_id, lead_id, direction, channel, to_addr, body, automated, created_at) values
    (o, thanks, 'inbound', 'sms', '+1', 'hi', false, now() - interval '40 min'), (o, thanks, 'outbound', 'sms', '+1', 'hello', false, now() - interval '30 min'),
    (o, thanks, 'inbound', 'sms', '+1', 'ok', false, now() - interval '20 min'), (o, thanks, 'inbound', 'sms', '+1', 'bye', false, now() - interval '10 min');
  -- Typed in by the team: nobody is waiting.
  insert into public.leads(org_id, source) values (o, 'manual') returning id into typed;
  insert into public.lead_events(org_id, lead_id, type, actor, data) values (o, typed, 'created', 'user', '{"source":"manual"}');
  if public.inbox_waiting(o, s) <> before + 2 then raise exception 'inbox: expected 2 more waiting, got %', public.inbox_waiting(o, s) - before; end if;
  select * into r from public.inbox_threads(o, s) t where t.lead_id = thanks;
  if r.waiting_since <> now() - interval '20 min' or r.last_at <> now() - interval '10 min' then raise exception 'inbox: wait is not counted from the first unanswered message'; end if;
  if not exists (select 1 from public.inbox_threads(o, s) t where t.lead_id = typed and t.waiting_since is null) then raise exception 'inbox: a lead the team typed in counts as waiting'; end if;
  if exists (select 1 from public.inbox_threads(o, s, null, true) t where t.lead_id = typed) then raise exception 'inbox: the waiting list shows an answered lead'; end if;
  -- "No reply needed" and a logged call end the wait; a note does not.
  insert into public.lead_events(org_id, lead_id, type, actor) values (o, thanks, 'conversation_done', 'user'), (o, form, 'note', 'user');
  if public.inbox_waiting(o, s) <> before + 1 then raise exception 'inbox: no reply needed did not end the wait, or a note did'; end if;
  insert into public.lead_events(org_id, lead_id, type, actor) values (o, form, 'contact_attempt', 'user');
  if public.inbox_waiting(o, s) <> before then raise exception 'inbox: a logged call did not end the wait'; end if;
  -- Staff limited to their own leads, and other businesses.
  insert into public.leads(org_id, source, assigned_to) values (o, 'missed_call', me) returning id into mine;
  insert into public.lead_events(org_id, lead_id, type, actor) values (o, mine, 'missed_call', 'system');
  if not exists (select 1 from public.inbox_threads(o, s, me) t where t.lead_id = mine) then raise exception 'inbox: my own lead is missing'; end if;
  if exists (select 1 from public.inbox_threads(o, s, '00000000-0000-0000-0000-00000000000b') t where t.lead_id = mine) then raise exception 'inbox: shows a lead assigned to someone else'; end if;
  if exists (select 1 from public.inbox_threads('10000000-0000-0000-0000-00000000000b', s) t where t.lead_id in (form, thanks, typed, mine)) then raise exception 'inbox: shows another business'; end if;
  delete from public.leads where id in (form, thanks, typed, mine);
end $$;
set role authenticated;
do $$ begin
  perform public.inbox_waiting('10000000-0000-0000-0000-00000000000a', now());
  raise exception 'inbox: a signed-in user could read it directly';
exception when insufficient_privilege then null; end $$;
reset role;

-- Quote pages: every quote has its own secret link, which nobody signed in can read or change directly.
do $$
declare o uuid := '10000000-0000-0000-0000-00000000000a'; l uuid; a text; b text;
begin
  insert into public.leads(org_id, source) values (o, 'manual') returning id into l;
  insert into public.quotes(org_id, lead_id) values (o, l) returning link_token into a;
  insert into public.quotes(org_id, lead_id) values (o, l) returning link_token into b;
  if a = b or a !~ '^[0-9a-f]{32}$' then raise exception 'quotes: links are not separate secrets'; end if;
  begin
    insert into public.quotes(org_id, lead_id, link_token) values (o, l, a);
    raise exception 'quotes: two quotes share a link';
  exception when unique_violation then null; end;
  delete from public.leads where id = l;
end $$;
set role authenticated;
do $$ begin
  perform link_token from public.quotes limit 1;
  raise exception 'quotes: a signed-in user could read the links directly';
exception when insufficient_privilege then null; end $$;
reset role;

-- Blocked numbers: per business, once each, and nobody signed in can read or change them directly.
insert into public.blocked_numbers(org_id, phone) values ('10000000-0000-0000-0000-00000000000a', '+16145550901'), ('10000000-0000-0000-0000-00000000000b', '+16145550901');
do $$ begin
  insert into public.blocked_numbers(org_id, phone) values ('10000000-0000-0000-0000-00000000000a', '+16145550901');
  raise exception 'blocked numbers: the same number twice';
exception when unique_violation then null; end $$;
set role authenticated;
do $$ begin perform 1 from public.blocked_numbers; raise exception 'blocked numbers: a signed-in user could read them'; exception when insufficient_privilege then null; end $$;
do $$ begin insert into public.blocked_numbers(org_id, phone) values ('10000000-0000-0000-0000-00000000000a', '+16145550902'); raise exception 'blocked numbers: a signed-in user could add one'; exception when insufficient_privilege then null; end $$;
reset role;
delete from public.blocked_numbers;

select 'ALL RLS TESTS PASSED' as result;
