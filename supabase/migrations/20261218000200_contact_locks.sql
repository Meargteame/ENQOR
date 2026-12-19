-- Short per-contact locks (docs/FIX-LIST.md B-7).
--
-- "Find this person's open lead, or create one" is two steps. A double-clicked form, or two calls
-- a few seconds apart, could both find nothing and both create a lead, each sending its own
-- acknowledgement text. The server takes this lock around those two steps, so the second request
-- waits and then joins the first one's lead.
--
-- A lock expires by itself after p_seconds, so a crashed request can't block a contact for long.
-- Server only.

create table public.contact_locks (
  org_id        uuid not null references public.organizations(id) on delete cascade,
  contact       text not null,
  locked_until  timestamptz not null,
  primary key (org_id, contact)
);
alter table public.contact_locks enable row level security;
revoke all on public.contact_locks from anon, authenticated;

create or replace function public.acquire_contact_lock(p_org uuid, p_contact text, p_seconds int default 15)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_got boolean;
begin
  insert into public.contact_locks as l (org_id, contact, locked_until)
    values (p_org, p_contact, now() + make_interval(secs => p_seconds))
  on conflict (org_id, contact) do update
    set locked_until = excluded.locked_until
    where l.locked_until < now()
  returning true into v_got;
  return coalesce(v_got, false);
end $$;

create or replace function public.release_contact_lock(p_org uuid, p_contact text)
returns void
language sql security definer set search_path = public as $$
  delete from public.contact_locks where org_id = p_org and contact = p_contact;
$$;

revoke execute on function public.acquire_contact_lock(uuid, text, int) from public, anon, authenticated;
revoke execute on function public.release_contact_lock(uuid, text) from public, anon, authenticated;
