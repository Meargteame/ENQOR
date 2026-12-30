# Go-live checklist (pilot week)

Do these in order. Each step says what to check. `docs/DEPLOY.md` has the longer background; this is the short, ordered version for the first real customer. Variable meanings are in `.env.example`.

**One address everywhere:** the live site is `https://www.enqor.site`. Use exactly that (with `www`, no trailing slash) in Vercel, Supabase, `cron.sql` and Twilio. Twilio's security check compares the exact address, so a mix of `enqor.site` and `www.enqor.site` makes every call and text fail.

**Why the live site bounces "Get started" to the home page:** the Vercel build has no `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, so the app runs in landing-only mode. Those two values are baked in when Vercel *builds*, so after adding them you must **redeploy** (step 3).

**Start the texting registration (step 6) on day one.** US carriers block texts from a business number until its A2P 10DLC registration is approved, which takes about 1–3 weeks. Everything else here takes a day.

## 1. Create the production Supabase project

1. supabase.com → **New project**. Name it `enqor-prod`. Region: closest to your customers (US East for US HVAC). Save the database password in a password manager.
2. **Database → Extensions:** enable `pg_cron` and `pg_net` (only the job runner in step 5 needs them).
3. **Project Settings → API (or API Keys):** keep this tab open. You need the Project URL, the `anon` key (newer dashboards call it the **Publishable** key) and the `service_role` key (the **Secret** key) for step 3.

## 2. Run all migrations

There are 31 files in `supabase/migrations/`. They must run **in filename order**.

- With the Supabase CLI (easiest):
  ```
  supabase login
  supabase link --project-ref <your-project-ref>
  supabase db push
  ```
  If `supabase link` complains about a missing config, run `supabase init` first.
- Without the CLI: open **SQL Editor**, paste `enqor-all-migrations.sql` (one folder up from the repo; if you made it before 2026-12-22, add the newest file to the end) and run it once. Or paste each file in filename order (`20261202000000_init.sql` first, `20261228000800_blocked_numbers.sql` last).

**Already live and only adding the sales CRM?** Run just `supabase/migrations/20261219000100_sales_crm.sql` in the SQL Editor (it creates the five private `sales_*` tables behind `/crm`).

**Already live from before 2026-12-22?** Run just `supabase/migrations/20261222000000_no_client_reads.sql`. It removes signed-in users' direct read access to the tables, which the app never uses. It changes no data, can run before or after the deployment, and the file ends its notes with how to undo it. Afterwards sign in and open Leads: everything should look the same.

**Adding the inbox?** Run `supabase/migrations/20261228000100_inbox.sql` (two functions and an index, no data changed). Inbox shows in the menu as soon as it has run; before that it stays hidden.

**Adding ad tracking?** Run `supabase/migrations/20261228000200_ad_sources.sql` (adds two tables). Integrations → Ad tracking and the ads table in Reports work as soon as it has run. Each ad number is bought in the business's own Twilio account, with Voice and SMS.

**Adding lead emails?** (Angi, Thumbtack, Yelp, Google Local Services, Facebook)
1. Run `supabase/migrations/20261228000300_lead_mail.sql` (adds two tables).
2. In Resend → Domains, add `in.enqor.site`, turn on **Receiving**, and add the MX record it shows to that subdomain only. Don't change the MX record of `enqor.site` itself, or your own email stops.
3. In Resend → Webhooks, add `https://www.enqor.site/api/email/inbound?token=<INBOUND_EMAIL_SECRET>` for the event `email.received`.
4. In Vercel set `INBOUND_EMAIL_DOMAIN` to `in.enqor.site`, and `RESEND_INBOUND_API_KEY` to a Resend key with full access (a sending-only key can't read email). Redeploy.
5. Check it: Integrations → Lead emails, copy the address, forward a lead email to it. It appears on that page within a minute.

**Adding customer import?** Run `supabase/migrations/20261228000400_customer_import.sql` (one table, four empty columns on customers, one function). Customers → Import customers appears as soon as it has run.

**Adding win-back texts?** These are marketing texts, so do the first two steps before the third:
1. Change three lines on the legal pages (`src/app/(marketing)/legal/content.ts`, and the copies in `docs/legal/`), and have a lawyer look at them. The Terms say ENQOR isn't for "marketing blasts", and the SMS Terms say "We do not send marketing or promotional texts". Suggested: "You will send marketing texts only to your own customers who agreed to them in writing, and keep proof", and "A business may send you an occasional offer or reminder, only if you agreed to marketing texts from it. Reply STOP to end them."
2. Each business that wants them needs a Twilio registration that covers marketing (see "Win-back texts" in `docs/a2p-registration.md`). Without it phone companies can block the number, missed-call texts included.
3. Run `supabase/migrations/20261228000500_winback.sql` after the customer import file (two tables, two functions). Customers → Win-back texts appears for owners and admins as soon as it has run.

**Adding maintenance plans?** Run `supabase/migrations/20261228000600_maintenance_plans.sql` after the win-back file (two tables, one function). Customers → Maintenance plans appears as soon as it has run. Reminders stay off until an owner ticks "Send reminders" there; before that, add the reminder sample to the business's text registration (`docs/a2p-registration.md`).

**Adding quote pages?** Run `supabase/migrations/20261228000700_quote_pages.sql` after the maintenance plans file (four columns on quotes). Until it has run, quotes can only be marked as sent. Before a business texts its first quote link, check that its text registration has the quote sample and "Embedded links: Yes" (`docs/a2p-registration.md`).

**Adding blocked callers?** Run `supabase/migrations/20261228000800_blocked_numbers.sql` (one table, one index, no data changed). "Block this caller" on leads and Settings → Calls → Blocked callers appear as soon as it has run. Then call the ENQOR number from a blocked phone once: it should not ring.

**Turning on phone alerts?** First run `supabase/migrations/20261228000000_push_devices.sql` (adds one table). Then run `npx web-push generate-vapid-keys` once, set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in Vercel, and redeploy. Until both keys are set the feature stays hidden. Check it in Settings → Team and alerts → Turn on alerts → Send a test.

**Check:** **Table Editor** lists `organizations`, `leads`, `jobs`, `opt_outs`, `error_groups`, `system_status`, `ops_actions`, `webhook_endpoints`, `integration_credentials`, `rate_limits`, `contact_locks`, `invitations` and `sales_companies`, and every table shows **RLS enabled**.

## 3. Set the Vercel environment variables, then redeploy

Vercel → your project → **Settings → Environment Variables → Production**. Generate each secret separately:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL from step 1 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` / Publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` / Secret key (secret) |
| `PUBLIC_BASE_URL` | `https://www.enqor.site` (exactly; no trailing slash) |
| `CRON_SECRET` | a generated secret |
| `INBOUND_EMAIL_SECRET` | a generated secret |
| `INTEGRATIONS_ENCRYPTION_KEY` | a generated secret. **Back it up somewhere safe.** |
| `SMS_PROVIDER` | `twilio` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | **optional**: leave unset. Each business connects its own Twilio account in the app (step 6). |
| `EMAIL_PROVIDER` | `resend` |
| `RESEND_API_KEY` | from Resend (step 4) |
| `DEFAULT_EMAIL_FROM` | `ENQOR <alerts@enqor.site>` (the domain must be verified in Resend) |
| `OPS_ALERT_EMAIL` | the inbox that should get problem alerts |
| `OPS_ADMIN_EMAILS` | your own sign-in email (opens `/ops`, and lets you set a business's Twilio number) |

**Every row is required except the Twilio one.** Without `SMS_PROVIDER` or `EMAIL_PROVIDER`, texts or emails quietly run in demo mode and nothing reaches anyone. Your local `.env.production.local` is missing the last six rows, so don't copy from it.

Optional spam check on the public form: set both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (a free Cloudflare Turnstile widget for `www.enqor.site`). Leave them unset to keep it off. When it's on, website forms that post straight to `/api/enquiries` are refused, so those businesses embed the hosted form instead (Settings shows the snippet).

Company finder for your sales CRM (`/crm/find`): it opens on companies you don't have yet, easiest to reach first, and searches the free company list in `data/hvac` (see the README there), so it needs no key. If `TOMTOM_API_KEY` is set (free sign-up at developer.tomtom.com, no card), companies only TomTom knows are added on top; without the list, the page uses TomTom alone. Emails, contact forms and pictures are read from each company's own website when you search.

Optional, for adding more company lists from inside the CRM (`/crm/find/lists`): `GITHUB_LISTS_TOKEN`, a GitHub key that can only start and read this repository's jobs. Steps are in `docs/COMPANY-LISTS.md`. It costs nothing and needs no database step.

Optional Jobber connection: in the free Jobber Developer Center (developer.getjobber.com) create an app with callback URL `https://www.enqor.site/integrations/jobber/callback` and the scopes to read and write clients and requests, then set `JOBBER_CLIENT_ID` and `JOBBER_CLIENT_SECRET` (and optionally `JOBBER_API_VERSION`). Leave them unset to hide the Connect with Jobber button (businesses get the Zapier route instead). Housecall Pro needs nothing here: each business pastes its own API key.

Leave `WEBHOOKS_ALLOW_LOCAL`, `ALLOW_UNSIGNED_WEBHOOKS` and `NEXT_DIST_DIR` unset. `TWILIO_MESSAGING_SERVICE_SID` is optional: set it after the A2P campaign is approved (step 6) if you send through the Messaging Service.

Then **Deployments → ⋯ on the latest → Redeploy** (untick "Use existing build cache").

**Check:** `https://www.enqor.site/login` shows the dark sign-in box, not the home page.

## 4. Your own SMTP for sign-in emails

Supabase's built-in sender is limited to a few emails an hour and is for testing only.

1. Resend → **Domains** → add your sending domain → add the DNS records it shows → wait for "Verified".
2. Resend → **API Keys** → create one called `supabase-smtp` (and one for `RESEND_API_KEY` in step 3 if you haven't).
3. Supabase → **Authentication → Emails → SMTP Settings** → turn on custom SMTP:
   - Host `smtp.resend.com`, port `465`
   - Username `resend`, password = the API key
   - Sender email `login@enqor.site`, sender name `ENQOR`
4. Supabase → **Authentication → URL Configuration:** Site URL = `https://www.enqor.site`. Redirect URLs: add **both** `https://www.enqor.site/auth/callback` and `https://enqor.site/auth/callback` (sign-in links go back to whichever address the person typed).

5. **Sign-in email templates** (added 2026-12-19, after the `/auth/confirm` route is live): Supabase → **Authentication → Emails → Templates**. In **Magic Link** and in **Confirm signup**, replace the link line with:

   ```html
   <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">Sign in to ENQOR</a></p>
   ```

   In **Reset Password**, use this line instead (it opens the page for choosing a new password):

   ```html
   <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery">Choose a new ENQOR password</a></p>
   ```

   Why: the default link (`{{ .ConfirmationURL }}`) only works in the exact browser that asked for it. Opened on a phone, in another browser or Chrome profile, or after an email scanner touched it, it fails with "That sign-in link didn't work". The token link works anywhere, once. The Site URL in step 4 must be `https://www.enqor.site`.

6. **Passwords:** Supabase → **Authentication → Sign In / Providers → Email**: keep **Confirm email** on (team invitations and accounts are matched by email address, so an unconfirmed one must never get in) and set **Minimum password length** to `8`.

**Check:** at `/login`, choose **Forgot password?**, set a password from the email, sign out and sign in with it. Then ask for a sign-in link with your own email. The link arrives from your domain and opens the app. Then try it the hard way: request a link on your computer and open the email on your phone. It should sign the phone in.

## 5. Make the job runner run every minute

1. Open `supabase/cron.sql`. Replace `YOUR-DOMAIN` with `www.enqor.site` (no `https://`) and `YOUR_CRON_SECRET` with the **same** value as `CRON_SECRET` in Vercel. **Do not commit the edited file.**
2. Supabase → **SQL Editor** → paste and run it.
3. Check it is scheduled and firing (queries are at the bottom of the file).

`vercel.json` keeps a once-a-day Vercel cron as a backup; leave it.

## 6. Twilio and texting registration (A2P 10DLC)

**Texting switch:** when a business connects Twilio for the first time, ENQOR keeps texting **off** (a yellow banner says so). Missed calls, voicemails and staff email alerts work straight away; callers aren't texted, because carriers would block the texts. Once Twilio shows the A2P campaign as approved, turn on **Settings → Calls → Texting is approved**.

Each business uses **its own** Twilio account and connects it to ENQOR in one step. The `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` env vars are optional now (only a fallback for a business that hasn't connected its own).

1. The business creates a Twilio account and **upgrades it from trial** (trial accounts can only text verified numbers and can't register).
2. Buy a local US number in Twilio. Then in ENQOR: **Integrations → Twilio**, paste the **Account SID** and **Auth token** (Twilio Console home page) and press **Connect**. ENQOR checks them, finds the number, points its calls and texts at ENQOR and saves it as the business's number. With several numbers it asks which one.
3. **Register for A2P 10DLC now**, following `docs/a2p-registration.md`. Before submitting, the legal pages must have no `[PLACEHOLDERS]` (FIX-LIST A-2). Approval takes about 1–3 weeks. **Until it's approved, carriers block every text**: Twilio accepts the send, then reports it undelivered (error 30034). So don't move the customer's real calls onto the ENQOR number until it's approved.
4. When the campaign is approved, Twilio adds the number to a **Messaging Service**. In that Messaging Service → **Integration → Incoming Messages**, choose **"Defer to sender's webhook"** (or point it at `https://www.enqor.site/api/twilio/sms`). Otherwise adding the number can silently replace step 2's texting webhook. Also paste the opt-out and help messages from `docs/a2p-registration.md` into **Opt-Out Management**.
5. Turn on **Messaging → Settings → Geo permissions** for the United States and Canada only, and **SMS Pumping Protection**. ENQOR already refuses to text other countries; this is the second lock.

## 7. Set up the first customer

**Since the one-plan offer, start with `docs/ONBOARDING.md`:** the client pays, fills in one form and turns on forwarding. The steps below are the background, and still apply when the client's phone account is in their own name.

1. Sign in at `/login` with your own email (the one in `OPS_ADMIN_EMAILS`). On `/onboarding`, go through the six setup steps for the customer's business; you become its owner. (Already have a business open? Use **Create a company** in the menu at the top left.) What's left shows as **Finish setup** on the Leads page.
2. **Integrations → Twilio → Connect** (step 6.2), then **Settings → Business:** enter the office phone that calls should ring. In **Settings → Calls**:
   - **Mobile to ring** (keep-your-number mode): enter the customer's mobile. Left empty it rings the *owner's* mobile from Team, and until you hand over ownership that is you.
   - **Your other phone lines:** list the customer's other numbers, so a forwarded call that shows one of them isn't texted.
   - **Backup if ENQOR can't be reached:** in the customer's Twilio, create a TwiML Bin with the text shown there, paste its address and save. Then check the number in Twilio shows it under "Primary handler fails". Businesses connected before this existed: do the same.
3. **Settings → Team:** add the customer as **Admin**. They get an email with a link to `/login`, where they ask for a sign-in link and then press **Join**. Until they do, they aren't on the team and get no alerts. They can set a password with **Forgot password?**.
4. **Public sign-up: kept ON (owner decision, 2026-12-19).** Anyone can create an account and a business. To close it later: Supabase → **Authentication → Sign In / Providers → "Allow new users to sign up"** → off (team members added in Settings still get in).
5. Send a test enquiry from the business's form (`/f/<key>`, shown in Settings) and check it appears.
6. Once A2P is approved: call the Twilio number from a mobile that isn't in Team, don't answer at the office, and check the text-back arrives. In keep-your-number mode, call the main number instead, check that the lead shows the number you called from (if its history says "the phone system showed one of your own numbers", ask the phone company to pass the caller's number on), then ring the texting number back and check the mobile rings and 1 connects you. (Texts from a number in Team are saved as team notes, not customers.)

## 8. Tell me "done"

Then I verify: the site loads, the sign-in email arrives, the dashboard works, and the job runner runs every minute.

## 9. Monitoring (set up 2026-12-18)

**Two layers, both email `OPS_ALERT_EMAIL`:**

1. **ENQOR's own alerts.** New errors, errors that come back after being marked fixed, and errors that reach 10/100/1000 occurrences. Also "ENQOR is misconfigured" if texting falls back to demo mode (checked every minute by the job runner). Sent through Resend from `alerts@enqor.site`. Open errors are listed on `/ops/system`; "Mark fixed" there.
2. **Outside uptime check (UptimeRobot, free).** HTTP(s) monitor on `https://www.enqor.site/api/health`, every 5 minutes, emailing the owner. Covers what ENQOR can't report itself: the whole site down, the database down, the job runner stopped, jobs piling up, texting misconfigured (`/api/health` answers 503 for all of these). **Set it up after step 5**: health answers 503 ("has never run") until the job runner has run once.

Email problems (provider, key or sender wrong) don't trip the health check yet (FIX-LIST M-1). The test alert below is how you know email works.

**Send a test alert** (proves the whole path works; it shows up in `/ops/system`, then click "Mark fixed"):

```
curl -X POST https://www.enqor.site/api/errors -H "content-type: application/json" \
  -d '{"message":"ENQOR test alert - safe to ignore","url":"https://www.enqor.site/ops/system"}'
```

The same message only alerts once. Change the text (e.g. add the date) to test again.

**Detailed health** (timings, counts, the reason a check fails): `curl https://www.enqor.site/api/health -H "Authorization: Bearer <CRON_SECRET>"`.
