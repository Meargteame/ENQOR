-- Optional: run the job queue every minute from Supabase instead of Vercel Cron
-- (Vercel's per-minute crons need a Pro plan). Enable the pg_cron and pg_net
-- extensions in Database > Extensions first, then replace the URL and secret.
select cron.schedule(
  'enqor-run-jobs',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-APP.vercel.app/api/cron/run',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET')
  );
  $$
);
