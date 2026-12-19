-- FIX-LIST L-4: jobs stuck in "running" (the runner crashed or timed out mid-job) were put back to
-- "pending" with no limit, so a job could run forever, and a text that had already gone out could be
-- sent again. Now a stuck job is:
--   * marked done if it already recorded a message (the send happened; don't repeat it),
--   * marked failed if it has used all its attempts,
--   * otherwise put back to pending as before.

create or replace function public.claim_jobs(p_limit int default 25) returns setof public.jobs
language plpgsql security definer set search_path = public as $$
begin
  update public.jobs j
     set status = 'done', locked_at = null,
         result = coalesce(j.result, 'sent before the runner stopped')
   where j.status = 'running' and j.locked_at < now() - interval '10 minutes'
     and exists (select 1 from public.messages m where m.job_id = j.id);

  update public.jobs j
     set status = 'failed', locked_at = null,
         last_error = coalesce(j.last_error, 'stopped while running, no attempts left')
   where j.status = 'running' and j.locked_at < now() - interval '10 minutes'
     and j.attempts >= j.max_attempts;

  update public.jobs j
     set status = 'pending', locked_at = null
   where j.status = 'running' and j.locked_at < now() - interval '10 minutes';

  return query
  update public.jobs j
     set status = 'running', locked_at = now(), attempts = j.attempts + 1
   where j.id in (
     select id from public.jobs
      where status = 'pending' and run_at <= now()
      order by run_at
      limit p_limit
      for update skip locked
   )
  returning j.*;
end $$;

revoke execute on function public.claim_jobs(int) from public, anon, authenticated;
