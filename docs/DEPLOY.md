# Deploying ENQOR (L.4)

> **Pilot week:** follow the shorter, ordered `docs/GO-LIVE.md`. This file is the longer background.

How to take ENQOR from the landing page that's live today to the full app, step by step. Do the steps in order. Each one says what you need and how to check it worked.

**Today:** Vercel serves the marketing site only. With no Supabase keys set, every app page (`/login`, `/leads`, …) redirects to `/`, and sign-ups say "open soon". Adding the Supabase keys in step 3 switches the full app on automatically.

**You'll need accounts for:** Supabase (database + sign-in), Vercel (already set up), a domain registrar, Twilio (calls and texts), and Resend (email). Twilio and Resend can wait. The app runs in **demo mode** without them: texts and emails are logged on each lead instead of sent.

---

## 1. Create the Supabase project

1. In Supabase, **New project**. Pick the region closest to your customers (e.g. East US). Save the database password in your password manager.
2. **Database → Extensions:** enable `pg_cron` and `pg_net` (used in step 6).

## 2. Create the database tables

Run every file in `supabase/migrations/` **in filename order** (oldest first). Each file only adds things, so the order matters but nothing is overwritten.

- **Easiest:** with the Supabase CLI, `supabase link --project-ref <your-ref>` then `supabase db push`.
- **Without the CLI:** open each file, paste it into **SQL Editor**, and run it, one at a time, in order.

**Check:** **Table Editor** shows `organizations`, `leads`, `jobs`, `webhook_endpoints`, `ops_actions` and others. All of them should show "RLS enabled".

## 3. Set the environment variables in Vercel

Vercel → your project → **Settings → Environment Variables** (Production). Values in Supabase are under **Project Settings → API**.

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` public key |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` key. **Secret: never share it or put it in the browser.** |
| `PUBLIC_BASE_URL` | Your final address, e.g. `https://app.yourdomain.com` (no trailing slash). Twilio signature checks depend on it matching exactly. |
| `CRON_SECRET` | A long random string (see "Making secrets" below) |
| `INBOUND_EMAIL_SECRET` | Another long random string |
| `INTEGRATIONS_ENCRYPTION_KEY` | 32 random bytes, base64 (see below). **Back it up**: losing it makes saved webhook secrets and account details unreadable. |
| `OPS_ADMIN_EMAILS` | Your own sign-in email (opens the operator console at `/ops`) |
| `OPS_ALERT_EMAIL` | Where error alerts go (your email) |
| `SMS_PROVIDER` | `simulated` for now (`twilio` in step 8) |
| `EMAIL_PROVIDER` | `simulated` for now (`resend` in step 9) |

Leave `WEBHOOKS_ALLOW_LOCAL` **unset** in production. It's for local testing only.

**Making secrets:** on any computer with Node installed:
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
Run it once per secret, so every secret is different.

Then **Deployments → Redeploy** so the new variables are used.

**Check:** visiting `/login` shows the dark sign-in page instead of redirecting to the home page.

## 4. Sign-in emails (Supabase Auth)

Supabase → **Authentication → URL Configuration**:
- **Site URL:** your `PUBLIC_BASE_URL`
- **Redirect URLs:** add `https://app.yourdomain.com/auth/callback`

Supabase's built-in email sender is rate-limited and meant for testing. Before real customers sign up, set **Authentication → SMTP** to your email provider (Resend works: use its SMTP settings), sending from an address on your domain.

**Check:** sign in at `/login` with your email. The link arrives, opens the app, and you land on onboarding.

## 5. Domain

Vercel → **Settings → Domains** → add `app.yourdomain.com` (and the bare domain for the marketing site if you want). Add the DNS records Vercel shows at your registrar. HTTPS is automatic.

Once the domain works, make sure `PUBLIC_BASE_URL` and the Supabase Site URL / Redirect URL use it, then redeploy.

## 6. The job runner (every minute)

Automatic texts, follow-ups, reminders and webhook deliveries are run by `/api/cron/run`. It needs calling **every minute**.

- Vercel's free plan only allows a **daily** cron, which `vercel.json` already sets. That's a backup, not enough on its own.
- Use Supabase instead: open `supabase/cron.sql` and replace `YOUR-APP.vercel.app` with your domain and `YOUR_CRON_SECRET` with your `CRON_SECRET`. Run it in **SQL Editor**.

**Check:** after a few minutes, the operator console's **System** page (`/ops/system`) shows "Job runner · Ran in the last minute", and `https://app.yourdomain.com/api/health` reports an ok status. That public address shows the status only; full details need the `CRON_SECRET`.

## 7. Uptime monitoring and backups

- Point any free uptime monitor at `https://app.yourdomain.com/api/health`. It returns an error code when the database is down, the runner has stopped, or jobs are late.
- **Backups:**
  - Supabase's free plan keeps daily backups for a short time only.
  - Before real customers, move to a paid plan with **Point-in-Time Recovery**, or at least daily backups you can restore from.
  - Practise one restore into a spare project, so you know it works.

## 8. Twilio (real calls and texts)

Skip this until you're ready to send real texts. Demo mode works without it.

1. Buy a local number in Twilio. For business texting in the US you must register for **A2P 10DLC** (brand + campaign), which takes days to approve. Create a **Messaging Service** and add the number to it.
2. On the number's settings:
   - **A call comes in:** Webhook, `POST https://app.yourdomain.com/api/twilio/voice`
   - **A message comes in:** Webhook, `POST https://app.yourdomain.com/api/twilio/sms`
   - Delivery status and the "call not answered" step are set by the app automatically.
3. Vercel variables: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`, then set `SMS_PROVIDER=twilio`. Redeploy.
4. In ENQOR **Settings**, enter the business's texting number (the Twilio number) and the office phone calls should ring.

**Check:** call the number from your mobile and don't answer at the office. You get the missed-call text, and a lead appears.

## 9. Resend (real email)

1. Add and verify your sending domain in Resend (it shows the DNS records to add).
2. Vercel: `RESEND_API_KEY`, `DEFAULT_EMAIL_FROM` (e.g. `ENQOR <alerts@yourdomain.com>`), and `EMAIL_PROVIDER=resend`. Redeploy.
3. **Optional, replies by email:** point Resend's inbound email webhook at `https://app.yourdomain.com/api/email/inbound?key=<business form key>&token=<INBOUND_EMAIL_SECRET>`.

## 10. Before the first real business

- Sign in, create your business, and fill in **Settings**: hours, numbers, team, alerts.
- Make a test enquiry through your own form link (`/f/<key>`) and check it arrives.
- Remove any test data (test businesses, test leads) using `/ops` to find them.
- Publish the privacy policy and terms (`docs/legal/`, after a lawyer has reviewed them) and link them from the site footer and the enquiry form.
- Make sure `OPS_ADMIN_EMAILS` and `OPS_ALERT_EMAIL` are set, so you can see problems.

## If something goes wrong

- **App pages still redirect to the home page:** the Supabase URL or anon key is missing in Vercel, or you didn't redeploy after adding them.
- **Sign-in link says it didn't work:** the Redirect URL in Supabase doesn't exactly match `…/auth/callback` on the domain you're using.
- **Texts not sending:** check `/ops/system` and the business's **Activity → Failed** tab. Twilio's error is shown there.
- **Twilio webhooks rejected:** `PUBLIC_BASE_URL` must exactly match the address set in Twilio (same `https`, same domain, no trailing slash).
- **"Secrets use a key this server doesn't have":** `INTEGRATIONS_ENCRYPTION_KEY` changed. Put the old key in `INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS`, redeploy, then click **Re-encrypt secrets** on `/ops/system`.
