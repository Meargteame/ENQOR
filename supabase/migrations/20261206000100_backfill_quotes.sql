-- Module 5 — leads already at "Quote sent" before quote records existed get one, so they show on
-- the Quotes page. Single option at the recorded amount, valid 30 days from when it was sent
-- (older ones expire on the next job-queue run). A reply after the quote counts as an answer.
insert into public.quotes (org_id, lead_id, customer_id, title, options, status, sent_at, expires_at, responded_at)
select
  l.org_id,
  l.id,
  l.customer_id,
  'Quote',
  jsonb_build_array(jsonb_build_object('label', 'Quote', 'amount', l.quote_amount)),
  'sent',
  coalesce(l.quote_sent_at, l.updated_at),
  coalesce(l.quote_sent_at, l.updated_at) + interval '30 days',
  case when l.last_inbound_at > coalesce(l.quote_sent_at, l.updated_at) then l.last_inbound_at end
from public.leads l
where l.status = 'quote_sent'
  and not exists (select 1 from public.quotes q where q.lead_id = l.id);
