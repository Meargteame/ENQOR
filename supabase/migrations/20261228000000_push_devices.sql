-- Phone alerts: the phones and computers where someone turned on ENQOR notifications.
--
-- One row per browser (the push address is unique to it). A device belongs to a person, not a business:
-- who gets an alert is decided from the team list each time, and it goes to that person's devices.
-- Server only, like the other tables since 20261222000000_no_client_reads.sql: no policies, no grants.
-- Adds a table and changes nothing else, so it can run before the deployment that uses it.
--
-- To undo: drop table public.push_devices;
create table public.push_devices (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  label       text not null default 'Device',
  last_ok_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index push_devices_user on public.push_devices (user_id);
create trigger push_devices_touch before update on public.push_devices
  for each row execute function public.touch_updated_at();

alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;
