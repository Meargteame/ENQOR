-- Quote pages: a private link for each quote, where the customer reads it and says yes or no.
--
-- link_token: the secret part of the link (/q/{token}). Every quote gets its own, old ones too.
-- details: what's included, shown on the page. viewed_at: when the customer first opened it.
-- accepted_name: the name they typed to accept.
-- Adds four columns to quotes and changes nothing else, so it can run before the deployment that uses it.
-- Until it has run, the app keeps "Mark as sent" and hides the links.
--
-- To undo: alter table public.quotes drop column link_token, drop column details, drop column viewed_at, drop column accepted_name;
alter table public.quotes
  add column link_token    text not null default replace(gen_random_uuid()::text, '-', ''),
  add column details       text check (char_length(details) <= 2000),
  add column viewed_at     timestamptz,
  add column accepted_name text check (char_length(accepted_name) <= 120);
alter table public.quotes add constraint quotes_link_token_key unique (link_token);
