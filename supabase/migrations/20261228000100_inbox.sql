-- One inbox: every conversation of a business, and which ones wait for a person.
--
-- Waiting = the customer did something (texted, emailed, left a voicemail, filled in the form, or called
-- and got no one) after the last thing a person on the team did about it. Automatic replies don't count as an answer.
-- Counted here rather than in the app because the menu shows the number on every page.
-- Adds two functions and an index and changes no data. Until it has run, the app hides the inbox.
--
-- To undo: drop function public.inbox_waiting(uuid, timestamptz, uuid); drop function public.inbox_threads(uuid, timestamptz, uuid, boolean, int); drop index public.lead_events_org_created_idx;
create index if not exists lead_events_org_created_idx on public.lead_events (org_id, created_at desc);

-- p_user: only this person's leads and unassigned ones (staff who may not see every lead). Null = all.
create or replace function public.inbox_threads(p_org uuid, p_since timestamptz, p_user uuid default null, p_waiting boolean default false, p_limit int default 50)
returns table (lead_id uuid, last_at timestamptz, waiting_since timestamptz)
language sql stable security definer set search_path = public as $$
  with things as (
    select m.lead_id, m.created_at, m.direction = 'inbound' as from_customer, m.direction = 'outbound' and not m.automated as answer
      from messages m
     where m.org_id = p_org and m.created_at >= p_since and m.audience = 'customer' and m.lead_id is not null
    union all
    select e.lead_id, e.created_at,
           e.type in ('duplicate_enquiry', 'missed_call', 'voicemail', 'ai_call') or (e.type = 'created' and e.data->>'source' is distinct from 'manual'),
           e.type in ('appointment_booked', 'appointment_moved')
             or (e.actor = 'user' and e.type in ('contact_attempt', 'manual_sms', 'status_changed', 'quote_sent', 'quote_accepted', 'quote_declined', 'conversation_done'))
      from lead_events e
     where e.org_id = p_org and e.created_at >= p_since
       and e.type in ('created', 'duplicate_enquiry', 'missed_call', 'voicemail', 'ai_call', 'appointment_booked', 'appointment_moved',
                      'contact_attempt', 'manual_sms', 'status_changed', 'quote_sent', 'quote_accepted', 'quote_declined', 'conversation_done')
  ), answered as (
    select t.lead_id, max(t.created_at) as at from things t where t.answer group by t.lead_id
  ), threads as (
    select t.lead_id,
           max(t.created_at) as last_at,
           -- The first thing they sent that nobody has answered: how long they've really waited.
           min(t.created_at) filter (where t.from_customer and t.created_at > coalesce(a.at, '-infinity')) as waiting_since
      from things t left join answered a on a.lead_id = t.lead_id
     group by t.lead_id
  )
  select t.lead_id, t.last_at, t.waiting_since
    from threads t join leads l on l.id = t.lead_id and l.org_id = p_org
   where (p_user is null or l.assigned_to is null or l.assigned_to = p_user)
     and (not p_waiting or t.waiting_since is not null)
   order by (case when p_waiting then t.waiting_since end) asc, t.last_at desc
   limit p_limit
$$;

create or replace function public.inbox_waiting(p_org uuid, p_since timestamptz, p_user uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.inbox_threads(p_org, p_since, p_user, true, 1000)
$$;

-- The server asks, after checking who is signed in; nobody else may.
revoke execute on function public.inbox_threads(uuid, timestamptz, uuid, boolean, int) from public, anon, authenticated;
revoke execute on function public.inbox_waiting(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.inbox_threads(uuid, timestamptz, uuid, boolean, int) to service_role;
grant execute on function public.inbox_waiting(uuid, timestamptz, uuid) to service_role;
