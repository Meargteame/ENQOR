-- Rate limits for public endpoints (docs/FIX-LIST.md S-4).
--
-- The enquiry form is public: its key is on every business's website. Without a limit, a script
-- can create thousands of leads, each one texting a number of the attacker's choosing and
-- alerting the whole team. Vercel runs many server instances, so the counter has to live here.
--
-- Fixed windows: each (bucket, window) row counts hits. hit_rate_limit() adds one and says whether
-- the caller is still within the limit. Server only, like claim_jobs.

create table public.rate_limits (
  bucket        text not null,
  window_start  timestamptz not null,
  hits          int not null default 0,
  primary key (bucket, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

create or replace function public.hit_rate_limit(p_bucket text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits int;
begin
  insert into public.rate_limits as r (bucket, window_start, hits) values (left(p_bucket, 200), v_start, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  -- Old windows are useless; clear them now and then instead of needing another cron job.
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_limit;
end $$;

revoke execute on function public.hit_rate_limit(text, int, int) from public, anon, authenticated;
