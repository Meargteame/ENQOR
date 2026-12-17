-- Runs the ENQOR job queue EVERY MINUTE from Supabase (Vercel's free plan only allows a daily cron,
-- which vercel.json keeps as a backup). Automatic texts, follow-ups, reminders, escalations and
-- webhook deliveries all depend on this.
--
-- Before running:
--   1. Database > Extensions: enable `pg_cron` and `pg_net`.
--   2. Replace YOUR-DOMAIN with your production domain (no https://, no trailing slash) and
--      YOUR_CRON_SECRET with the same value as the CRON_SECRET variable in Vercel.
-- Safe to run again: scheduling the same job name replaces it.
select cron.schedule(
  'enqor-run-jobs',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-DOMAIN/api/cron/run',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 55000
  );
  $$
);

-- Check it is scheduled every minute:
--   select jobname, schedule, active from cron.job where jobname = 'enqor-run-jobs';
-- Check it is actually firing (each row is one run) and that the app answered 200:
--   select status, start_time from cron.job_run_details order by start_time desc limit 5;
--   select status_code, created from net._http_response order by created desc limit 5;
