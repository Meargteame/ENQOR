# Go-live checklist (pilot week)

Do these in order. Each step says what to check. `docs/DEPLOY.md` has the longer background; this is the short, ordered version for the first real customer. Variable meanings are in `.env.example`.

**Why the live site bounces "Get started" to the home page:** the Vercel build has no `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, so the app runs in landing-only mode. Those two values are baked in when Vercel *builds*, so after adding them you must **redeploy** (step 3).

## 1. Create the production Supabase project

1. supabase.com → **New project**. Name it `enqor-prod`. Region: closest to your customers (US East for US HVAC). Save the database password in a password manager.
2. **Database → Extensions:** enable `pg_cron` and `pg_net`.
3. **Project Settings → API:** keep this tab open. You need the Project URL, the `anon` key and the `service_role` key (step 3).

## 2. Run all migrations

There are 15 files in `supabase/migrations/`. They must run **in filename order**.

- With the Supabase CLI (easiest):
  ```
  supabase login
  supabase link --project-ref <your-project-ref>
  supabase db push
  ```
- Without the CLI: open **SQL Editor**, paste each file in filename order (`20261202000000_init.sql` first, `20261211000000_ops.sql` last) and run one at a time.

**Check:** **Table Editor** lists `organizations`, `leads`, `jobs`, `opt_outs`, `error_groups`, `system_status`, `ops_actions`, and every table shows **RLS enabled**.

## 3. Set the Vercel environment variables, then redeploy

Vercel → your project → **Settings → Environment Variables → Production**. Generate each secret separately:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL from step 1 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` key |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` key (secret) |
| `PUBLIC_BASE_URL` | `https://<your production domain>`, no trailing slash |
| `CRON_SECRET` | a generated secret |
| `INBOUND_EMAIL_SECRET` | a generated secret |
| `INTEGRATIONS_ENCRYPTION_KEY` | a generated secret. **Back it up somewhere safe.** |
| `SMS_PROVIDER` | `twilio` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio Console → Account Info |
| `EMAIL_PROVIDER` | `resend` |
| `RESEND_API_KEY` | from Resend (step 4) |
| `DEFAULT_EMAIL_FROM` | e.g. `ENQOR <alerts@yourdomain.com>` (domain verified in Resend) |
| `OPS_ALERT_EMAIL` | the inbox that should get problem alerts |
| `OPS_ADMIN_EMAILS` | your own sign-in email (opens `/ops`) |

Leave `WEBHOOKS_ALLOW_LOCAL` and `NEXT_DIST_DIR` unset. Leave `TWILIO_MESSAGING_SERVICE_SID` empty until your A2P campaign is approved.

Then **Deployments → ⋯ on the latest → Redeploy** (untick "Use existing build cache").

**Check:** `https://<domain>/login` shows the dark sign-in box, not the home page.

## 4. Your own SMTP for sign-in emails

Supabase's built-in sender is limited to a few emails an hour and is for testing only.

1. Resend → **Domains** → add your sending domain → add the DNS records it shows → wait for "Verified".
2. Resend → **API Keys** → create one called `supabase-smtp` (and one for `RESEND_API_KEY` in step 3 if you haven't).
3. Supabase → **Authentication → Emails → SMTP Settings** → turn on custom SMTP:
   - Host `smtp.resend.com`, port `465`
   - Username `resend`, password = the API key
   - Sender email `login@yourdomain.com`, sender name `ENQOR`
4. Supabase → **Authentication → URL Configuration:** Site URL = your `PUBLIC_BASE_URL`; Redirect URLs: add `https://<domain>/auth/callback`.

**Check:** sign in at `/login` with your own email. The link arrives from your domain and opens the app.

## 5. Make the job runner run every minute

1. Open `supabase/cron.sql`. Replace `YOUR-DOMAIN` with your domain (no `https://`) and `YOUR_CRON_SECRET` with the **same** value as `CRON_SECRET` in Vercel. **Do not commit the edited file.**
2. Supabase → **SQL Editor** → paste and run it.
3. Check it is scheduled and firing (queries are at the bottom of the file).

`vercel.json` keeps a once-a-day Vercel cron as a backup; leave it.

## 6. Twilio (needed for Tasks 3–4; the number itself can come later)

1. Twilio Console → upgrade the account from trial (trial accounts can only text verified numbers).
2. Buy a local US number. On it set **A call comes in** → Webhook `POST https://<domain>/api/twilio/voice` and **A message comes in** → Webhook `POST https://<domain>/api/twilio/sms`.
3. In ENQOR → **Settings**, enter that number as the business's texting number and the office phone as the one calls forward to.

## 7. Tell me "done"

Then I verify: the site loads, the sign-in email arrives, the dashboard works, and the job runner runs every minute.

## 8. Monitoring (set up 2026-12-18)

**Two layers, both email `OPS_ALERT_EMAIL`:**

1. **ENQOR's own alerts.** New errors, errors that come back after being marked fixed, and errors that reach 10/100/1000 occurrences. Also "ENQOR is misconfigured" if texting falls back to demo mode (checked every minute by the job runner). Sent through Resend from `alerts@enqor.site`. Open errors are listed on `/ops/system`; "Mark fixed" there.
2. **Outside uptime check (UptimeRobot, free).** HTTP(s) monitor on `https://www.enqor.site/api/health`, every 5 minutes, emailing the owner. Covers what ENQOR can't report itself: the whole site down, the database down, the job runner stopped, jobs piling up, texting misconfigured (`/api/health` answers 503 for all of these).

**Send a test alert** (proves the whole path works; it shows up in `/ops/system`, then click "Mark fixed"):

```
curl -X POST https://www.enqor.site/api/errors -H "content-type: application/json" \
  -d '{"message":"ENQOR test alert - safe to ignore","url":"https://www.enqor.site/ops/system"}'
```

The same message only alerts once. Change the text (e.g. add the date) to test again.

**Detailed health** (timings, counts, the reason a check fails): `curl https://www.enqor.site/api/health -H "Authorization: Bearer <CRON_SECRET>"`.
