# ENQOR

**Never lose an enquiry to silence.** Enquiry recovery for service businesses, starting with HVAC.
Powers the Groundwork Leads service.

ENQOR captures every enquiry (website form, missed call, text), replies within seconds, alerts the
right person, chases anyone nobody has reached, hands off cleanly to staff, and reports what was
recovered.

## What's in the MVP

| Module | What it does | Where |
| --- | --- | --- |
| Lead management | One record per enquiry, statuses New → Contacted → Qualified → Quote sent → Booked / Lost, owner, full history, duplicate merging (same phone/email within 30 days) | `src/lib/workflows/engine.ts`, `/leads` |
| Capture | Hosted form `/f/<key>`, JSON/form API `POST /api/enquiries`, manual entry | `src/app/api/enquiries` |
| Missed-call recovery | Twilio number forwards to the office; unanswered calls create a lead, send one text-back per 2 hours, alert staff, and are marked recovered when the caller re-engages | `src/app/api/twilio/voice` |
| Follow-up automation | Instant SMS/email reply (business-hours, after-hours and urgent versions), 24h follow-up if nobody has reached them, optional quote follow-up sequence | `src/lib/workflows/runner.ts` |
| Human handoff | "I'll handle this lead", any customer reply, a logged call or a manual text stops automated follow-ups | `claimLead`, `handleInboundSms` |
| Response-time alerts | Alert if not contacted within N business minutes; escalate to owners after a further N minutes; urgent leads after hours go to on-call staff | `slaCheck` |
| Reliability | Every automated action is a queued job: retries with backoff (1, 5, 25 min), permanent errors fail fast, failures raise an alert and tell a person to follow up by hand, emergency stop, stuck-job recovery, deduplicated webhooks | `jobs` table, `/activity` |
| Compliance | SMS only with recorded consent (or in reply to someone who called/texted), STOP and plain-language opt-outs, quiet hours (20:00–08:00), no Sunday follow-ups, daily cap, Twilio signature checks | `rules.ts`, `runner.ts` |
| Reporting | Enquiries, median first response and first human contact, automated messages, booked/lost, missed calls recovered, recovered jobs and value, by source, lost reasons | `/reports` |
| Client configuration | Hours, rules, templates, team alerts, on-call, numbers, all per business without code; one login can manage several client businesses | `/settings` |
| Access | Supabase Auth (magic link), row-level security per business, owner/admin/staff roles, lead deletion for data requests | `supabase/migrations` |

**Deliberately not built yet** (add when a paying client needs it): AI qualification, AI voice,
CRM/FSM integrations (ServiceTitan, Housecall Pro, Jobber), workflow builder, billing, multi-location.

## Stack

Next.js 15 (App Router) · Supabase (Postgres, Auth, RLS) · Twilio (voice + SMS) · Resend (email) · Vercel

## Setup

1. **Install**
   ```bash
   npm install
   cp .env.example .env.local
   ```
2. **Supabase**: create a project, then run `supabase/migrations/20261202000000_init.sql` in the SQL editor
   (or `supabase db push`). Copy the URL, anon key and service-role key into `.env.local`.
   In Authentication → URL configuration, add `http://localhost:3000/auth/callback` (and your production URL).
3. **Run in demo mode** (default `SMS_PROVIDER=simulated`, `EMAIL_PROVIDER=simulated`): nothing is sent;
   every message is logged on the lead's history and marked `simulated`.
   ```bash
   npm run dev
   ```
   Sign in, create the business, open Settings → Demo tools to simulate a missed call or an inbound text,
   or submit the hosted form. Visit `/activity` → "Run due automations now" to fire scheduled jobs locally.
4. **Go live with Twilio**
   - Buy a local number; register it for A2P 10DLC (required for US business texting). Put the
     registered Messaging Service SID in `TWILIO_MESSAGING_SERVICE_SID`.
   - Number → Voice "A call comes in": `POST https://<app>/api/twilio/voice`
   - Number → Messaging "A message comes in": `POST https://<app>/api/twilio/sms`
   - Set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `PUBLIC_BASE_URL` to the exact
     public URL (signature checks depend on it).
   - In ENQOR Settings, set the Twilio number and the office phone calls should forward to.
5. **Email**: set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and verify the sending domain in Resend.
6. **Scheduler**: run `supabase/cron.sql` in Supabase so `/api/cron/run` is called every minute. `vercel.json` only calls it once a day, as a backup.
   Set `CRON_SECRET` in Vercel and in `cron.sql`.
   Immediate messages don't wait for the scheduler; they're sent right after each webhook.

## Tests

```bash
npm test             # rules + end-to-end workflow tests (in-memory DB)
npm run typecheck
npm run verify:sql   # applies migrations to a local Postgres and checks RLS tenant isolation
                     # (needs PGHOST/PGPORT/PGUSER for a local Postgres)
```

The workflow tests walk through the MVP definition of done: enquiry → lead → staff alert →
acknowledgement → missed call → follow-up → handoff stops automation → booked/lost → failure
produces an alert and a recoverable job. Plus consent, STOP, quiet hours, duplicates and emergency stop.

## Before real customer data

- Have a lawyer review the consent wording on the hosted form and your client contract (TCPA, state rules).
- Complete A2P 10DLC registration per client number.
- Turn on Supabase backups and point-in-time recovery.
- Rotate `CRON_SECRET` and keep `SUPABASE_SERVICE_ROLE_KEY` server-only.
