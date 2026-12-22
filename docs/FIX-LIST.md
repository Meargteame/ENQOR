# Fix list (analysis of 2026-12-18)

This comes from one full review of the code, the go-live checklist and the business. Work through it top to bottom. Tick each item when it's fixed and tested, and add a line saying what changed.

**Checks on 2026-12-18:** typecheck passes, 290 of 290 tests pass and the production build works. Lint is clean in `src/` and `tests/`. The 28k lint problems all come from build folders (`.next-b`, `.next`), so lint should skip them (see L-9).

**Progress (2026-12-18):** all P0 code items are done. Still open in P0: **A-2** (needs your legal details), and the setup steps you do in Vercel, Supabase and Twilio (G-1, G-2, A-6, sign-up switch), all written into `docs/GO-LIVE.md`. Backup of the code before these changes: `../.backup/2026-12-18-before-p0/`.

**Browser test (2026-12-19):** a full click-through on a production build against the test Supabase project (7 new migrations applied there): onboarding, public form, missed call, inbound text, job runner, leads list, lead page, team invite, Twilio page and every app page all work. Test data deleted afterwards.
- **Found and fixed:** in production builds every refusal message ("already on the team", "hours close before they open", "only an owner can…") showed as a generic "Something went wrong". User-facing messages now reach the error screen (`src/lib/errors.ts`, `src/app/(app)/error.tsx`), with a Go back button.

**Progress (P2 and website, 2026-12-18):** L-1 to L-9 and W-1 to W-8 are done (361 tests, type check, lint, build, SQL tests). L-10 (hosting plans) is yours. Backup before this work: `../.backup/2026-12-18-before-p2/`. What changed:
- **L-1:** resuming a lead re-queues the follow-ups the pause cancelled and that never went out. Overdue ones go out an hour after resuming, not all at once.
- **L-2:** "512-555-0142 ext 3" saves the number, and "Phone extension: 3" is added to the message.
- **L-3:** each move of a visit gets its own confirmation, so moving it back confirms the time again. Saving the same time twice does nothing.
- **L-4:** new migration `20261218000300_stuck_jobs.sql`. A stuck job whose message already went out is marked done; one with no attempts left is marked failed.
- **L-5:** demo mode no longer accepts unsigned webhooks on a Vercel preview unless `ALLOW_UNSIGNED_WEBHOOKS=true` (only do that with a separate Supabase project).
- **L-6:** new migration `20261218000400_same_org_links.sql`: messages, calls, jobs, visits, quotes, tasks, alerts and history must belong to the same business as their lead or customer.
- **L-7:** invites find existing accounts with a direct lookup (migration `20261218000500_user_lookup.sql`) and refuse to re-invite someone already on the team (that would have overwritten their role). Only operators set the email sender, and it must be a real address. Cron and health secrets are compared in constant time. Security headers added (no framing except the public form). Existing accounts now accept invitations first (see the follow-up below).
- **L-8:** a business without its own sender emails as "Business name <ENQOR address>".
- **L-9:** lint ignores every `.next*` folder; the old `.next-b` folder was deleted.
- **W-1 to W-8:** the website wording now matches the product: texts billed by Twilio on the customer's own account, setup with our help and 1–3 weeks for A2P, text-back for mobile callers, built for US businesses, only follow-ups respect quiet hours, and customers either contacted you first or agreed to texts.
- **Follow-up (same day):** invitations for existing accounts now wait for them to accept or decline (migration `20261218000600_invitations.sql`; admins can cancel a pending invite in Settings). A Content-Security-Policy is on every page (scripts, connections and frames limited to this site and Supabase; checked in a browser on the public pages). An optional Cloudflare Turnstile captcha on the public form, off until `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set.
- Production now needs **7 new migrations** in total (`20261218000000` to `20261218000600`).

**Progress (P1, 2026-12-18):** all P1 code items are done and tested (350 tests, type check, lint, production build, SQL tests). What changed:
- **M-1/M-2:** `/api/health` now has an email check; the every-minute cron alerts on bad email settings or a localhost/http `PUBLIC_BASE_URL`.
- **M-3:** handled by setup, not code: only an ENQOR operator can set a business phone number, and public sign-up gets turned off (GO-LIVE step 7). Keep demo businesses off production until bring-your-own Twilio (R-1).
- **B-3:** START sets stopped leads back to paused, so staff can resume them.
- **B-4:** replies thread onto a booked lead if it was booked in the last 30 days or has an upcoming visit; a lost lead starts a new one.
- **B-5:** withheld numbers get their own lead with no phone and no text-back; the staff alert says "a withheld number".
- **B-6:** a call or text is only treated as a duplicate once it is linked to a lead, so Twilio retries finish the job.
- **B-7:** a short per-contact lock (new table `contact_locks`) stops double submissions and quick repeat calls making two leads.
- **B-8:** the staff alert says why no text-back was sent (withheld, opted out, emergency stop, not a US/CA number).
- **B-9:** quote follow-up emails wait for allowed hours and skip Sunday.
- **B-10:** hours where closing is before opening are refused with a hint to use 24-hour times.
- **B-11:** incoming calls are noted as "ringing"; the cron sweeps calls with no end-of-call result after 5 minutes and treats them as missed.
- **S-7:** only an owner can grant, change or remove owner, and a business always keeps one owner.
- New migration for P1: `20261218000200_contact_locks.sql` (production now needs 3 new migrations in total).


Priority:
- **P0**: fix before the pilot customer goes live.
- **P1**: fix during the pilot.
- **P2**: later.

---

## P0: before the pilot

### Security

- [x] **S-1. Any user can make themselves owner or move into another business (critical).**
  - ✅ 2026-12-18: Migration `20261218000000_lock_down_client_writes.sql`: signed-in users can no longer write any table directly (the app only writes from the server), anon has no table access. SQL tests in `supabase/tests/rls_test.sql`.
  - Where: `supabase/migrations/20261202000000_init.sql:267`. The `mem_self_update` policy only checks `user_id = auth.uid()`, so a user can change `role` and `org_id` on their own row through the Supabase REST API.
  - Fix: a new migration that drops `mem_self_update`. Either `revoke update on memberships from authenticated` and grant update only on the alert columns (`full_name, phone, notify_*, on_call, in_rotation`), or add a trigger that blocks changes to `org_id`, `user_id` and `role` unless the caller is the service role. Add a test.

- [x] **S-2. Any signed-in user can read the `/ops` pages.**
  - ✅ 2026-12-18: Every `/ops` page calls `requireOperator()`; test in `tests/ops.test.ts` checks all of them.
  - Where: only `src/app/(ops)/ops/layout.tsx:54` checks access. `ops/page.tsx`, `ops/[orgId]/page.tsx` and `ops/system/page.tsx` don't. Next.js can skip the layout when the request header says the layout is already loaded, which leaks every business, every org ID and team emails (`src/lib/ops.ts:166`).
  - Fix: call `requireOperator()` in every ops page, or better, inside each data function in `src/lib/ops.ts`.

- [x] **S-3. Anyone can sign up, create a business and claim a phone number.**
  - ✅ 2026-12-18: Only operators (`OPS_ADMIN_EMAILS`) can set the Twilio number; others see it read-only. Test: `tests/settings-security.test.ts`. **You still need to** turn off public sign-up (GO-LIVE step 7).
  - Where: `signInWithOtp` creates users, `create_organization` is open, and admins can set any `sms_number` (`src/app/(app)/actions.ts:333`).
  - Fix:
    - Now: turn off "Allow new users to sign up" in Supabase Auth once the owner and pilot accounts exist.
    - Code: only operators can assign `sms_number`.

- [x] **S-4. The public form can be used for spam and SMS fraud.**
  - ✅ 2026-12-18: `sendSms` refuses anything but US/Canada (Caribbean +1 codes blocked); form rate limits (5 per visitor per 10 min, 40 per business per hour) via migration `20261218000100_rate_limits.sql`; browsers can't set `source`; links stripped from names. Turnstile not added (needs a Cloudflare account). Tests: `tests/enquiry-api.test.ts`.
  - Where: `src/app/api/enquiries/route.ts:38-77`, `src/lib/workflows/rules.ts:244`, `src/lib/workflows/runner.ts:210`. There's a honeypot field but no rate limit or captcha, and any international number is accepted. The caller can set `source:"sms"`, which skips the consent check. The name goes into texts, so it can carry a link.
  - Fix:
    - Rate-limit per IP and per form key, and add Cloudflare Turnstile.
    - Accept only +1 numbers.
    - Ignore `source` on keyless requests.
    - Strip URLs from names.
    - In Twilio: turn on Geo Permissions (US/CA only) and SMS Pumping Protection.

- [x] **S-5. The public form can change another customer's lead, including their SMS consent.**
  - ✅ 2026-12-18: Filter values quoted, and emails with filter characters refused.
  - Where: `src/lib/workflows/engine.ts:176` and `:200`. The email goes unescaped into PostgREST `.or()` filters. An email like `x@y.z,id.not.is.null` with consent ticked matches the newest open lead and sets `sms_consent=true` (`engine.ts:249`), which is a TCPA risk.
  - Fix: use separate `.eq()` queries, or quote the values, and reject emails that contain commas or parentheses.

### Texting compliance (A2P 10DLC): without this, no text gets delivered

- [x] **A-1. Add an A2P step to GO-LIVE.md.** US carriers block texts until the A2P campaign is approved, which takes about 1–3 weeks. Twilio accepts the send, then reports it undelivered (30034). Don't move the customer's live calls to ENQOR until the campaign is approved. Start the registration early.
  - ✅ 2026-12-18: GO-LIVE step 6.
- [x] **A-2. Fill in the legal placeholders.** Done 2026-12-19: Meareg Teame Gebremeskel dba ENQOR, support@enqor.site, Addis Ababa, Ethiopia, effective December 20, 2026, Delaware law, 30 days. Still worth a lawyer read.
  - Where: `src/app/(marketing)/legal/content.ts:12-17` (`[COMPANY LEGAL NAME]`, `[SUPPORT EMAIL]`, address, effective date, governing law, retention days).
  - Why: reviewers open `/privacy` and `/sms-terms`.
- [x] **A-3. Change the form's consent wording.**
  - ✅ 2026-12-18: Hosted form uses the registered wording with links to `/sms-terms` and `/privacy`.
  - Where: `src/app/f/[key]/page.tsx:25` still says "Up to 5 messages per request" and has no HELP line or links to `/sms-terms` and `/privacy`.
  - Fix: use the wording from section 3 of `docs/a2p-registration.md` (fix A).
- [x] **A-4. Handle HELP and INFO.**
  - ✅ 2026-12-18: HELP/INFO no longer create leads. Twilio sends the help reply itself, so ENQOR doesn't reply on top of it.
  - Where: `engine.ts:507` and `rules.ts:120-121` only know STOP and START, so "HELP" creates a junk lead and gets no reply.
  - Fix: reply with the help text and skip creating a lead (fix B).
- [x] **A-5. Make what we tell Twilio match what the app actually sends.**
  - ✅ 2026-12-18: Guide now says "Embedded links: Yes" and lists the verbal-consent path; quote 3 names the business and is about their quote; visit texts carry "Reply STOP to opt out".
  - Staff alerts contain links (`runner.ts:145`), but the guide says "Embedded links: No" (`a2p-registration.md:72`). Either change the guide or stop putting links in staff texts.
  - `quote_3_sms` doesn't name the business (`src/lib/settings.ts:139`).
  - Visit confirmations and reminders have no "Reply STOP to opt out" (`settings.ts:151`).
  - The "verbal consent" option on manual leads (`actions.ts:142-144`) isn't described in the campaign's opt-in section.
- [x] **A-6. After approval, set the Messaging Service's incoming messages to "Defer to sender's webhook".** Otherwise adding the number to the service can replace its `/api/twilio/sms` webhook.
  - ✅ 2026-12-18: Written into GO-LIVE step 6.4 (a Twilio setting you change).

### Bugs that lose or mishandle real customers

- [x] **B-1. Real enquiries get treated as opt-outs.**
  - ✅ 2026-12-18: Only bare keywords and real "stop texting me" phrases opt out; the message still creates or joins a lead and the team gets a "asked not to be texted" alert. Tests: `tests/opt-out.test.ts`.
  - Where: `rules.ts:122-135` and `engine.ts:507-522`.
  - Example: "No heat, please don't text, call me asap" opts the customer out, sends "unsubscribed", and creates no lead and no staff alert. The same happens with "stop sending the tech tomorrow" and a bare "Cancel" after a visit text.
  - Fix: use only exact STOP keywords for automatic opt-out (STOP, UNSUBSCRIBE, END, QUIT, CANCEL as the whole message). For plain-language phrases, flag the lead for a person and still create or thread it and alert staff.
- [x] **B-2. An urgent reply after the first reminder cancels all further alerts.**
  - ✅ 2026-12-18: The urgent ladder uses its own keys. Test in `tests/workflow.test.ts`.
  - Where: `engine.ts:565-573`, with the dedupe keys in `runner.ts:465,475`. `dedupe_key` is unique forever, and the new urgent chain reuses `notify:unanswered:<lead>` and `sla:2:<lead>`, so it's silently skipped.
  - Fix: give each chain its own keys, e.g. `sla:urgent:2:<lead>`, or include the chain's start time in the key.
  - Repro: `../.checks/repro*.test.ts`.

### Go-live setup

- [x] **G-1. Set every Vercel production env var from GO-LIVE step 3.**
  - ✅ 2026-12-18: GO-LIVE step 3 now says every row is required. **You** set them in Vercel.
  - The local `.env.production.local` is missing `SMS_PROVIDER`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `DEFAULT_EMAIL_FROM`, `OPS_ALERT_EMAIL` and `OPS_ADMIN_EMAILS`. If Vercel matches it, texting and email run in demo mode.
- [x] **G-2. Use one host everywhere: `https://www.enqor.site`.**
  - ✅ 2026-12-18: GO-LIVE uses `https://www.enqor.site` everywhere and lists both redirect URLs. **You** set them.
  - Where: `PUBLIC_BASE_URL`, Supabase Site URL, `cron.sql` and the Twilio webhooks.
  - Why: Twilio signature checks need the exact host.
  - Add both `https://www.enqor.site/auth/callback` and `https://enqor.site/auth/callback` to Supabase's Redirect URLs.
- [x] **G-3. Test the team invite once before the customer uses it.**
  - ✅ 2026-12-18: Invites now create the account and send our own email linking to `/login?email=…`. Test in `tests/settings-security.test.ts`.
  - Where: `inviteUserByEmail` (`actions.ts:396`) probably fails at `/auth/callback`, which expects the PKCE `?code=` flow.
  - Workaround: invitees sign in through `/login`, since their membership already exists. Then fix the callback to also handle `token_hash`/`type=invite`.

---

## P1: during the pilot

### Monitoring and setup
- [x] **M-1. Email problems fail silently.** With `EMAIL_PROVIDER` unset, email runs in demo mode, and `DEFAULT_EMAIL_FROM` falls back to `alerts@example.com` (`src/lib/env.ts:16,19`). `/api/health` only checks texting. Fix: add an email check to `smsConfigProblem` and health.
- [x] **M-2. A wrong `PUBLIC_BASE_URL` breaks Twilio without any alert.** It falls back to `http://localhost:3000` (`env.ts:11`), so every signature check fails with 403. Fix: in production, flag a localhost or non-https base URL in the config check.
- [x] **M-3. Using one platform Twilio account means every business on the deployment, including demos, sends through the pilot's A2P brand.** Keep demo businesses in demo mode, or plan the bring-your-own-Twilio work (`docs/BACKLOG.md`) right after the pilot.

### Bugs
- [x] **B-3. START doesn't resubscribe anyone.** Leads stay `automation='stopped'` (`engine.ts:513,523-527`, `runner.ts:176`). Fix: on START, set the open leads back to active.
- [x] **B-4. Replies from booked customers become brand-new enquiries** and get "thanks for contacting us" (`engine.ts:529-531`). Fix: thread replies onto a booked lead with an upcoming visit, or onto any recent lead.
- [x] **B-5. Withheld-number callers are merged and "texted".** `+266696687` and `Anonymous` aren't recognised (`engine.ts:375,395,434-444`), although `call-screening.ts:27` already has the list. Fix: create a lead with no phone, skip the text-back, and adjust the staff alert wording.
- [x] **B-6. A failure partway through loses the lead.** The `calls`/`messages` row is written first and used to detect retries, so Twilio's retry is skipped as a duplicate (`engine.ts:376-393`, `480-496`). Fix: do it in one RPC or transaction, or mark the call or message processed only at the end.
- [x] **B-7. A double-submitted form, or two quick calls or texts, creates duplicate leads and texts.** There's no unique constraint (`engine.ts:237,270-296`). Fix: an advisory lock or an upsert keyed on org plus phone/email inside an RPC.
- [x] **B-8. The staff missed-call alert always says "Text-back sent"**, even when it was skipped.
- [x] **B-9. Quote follow-up emails ignore quiet hours and the no-Sunday rule** (`runner.ts:218` only checks SMS).
- [x] **B-10. Business hours like "8:00-5:00" are saved as never open** (`actions.ts:286-298`). Fix: reject hours where the end is before the start.
- [x] **B-11. The missed-call text-back isn't sent when the Twilio callback fails.** There's no backup status callback, so if `dial-status` fails, nothing records the missed call.

### Security
- [x] **S-6. Database rules allow more than the app's permission checks.** Staff can bypass the `allLeads`, `reports`, `closeLeads` and `editCustomers` restrictions by calling the database directly. Admins can write `organizations`, `api_keys`, `webhook_endpoints` and `integration_credentials` directly. Fix: make the client role read-only on these tables and route all writes through server actions.
  - ✅ 2026-12-18: Fixed by the S-1 migration.
- [x] **S-7. Admins can demote or remove the owner** (`actions.ts:365`, `:417`, `init.sql:266`). Fix: only owners can grant or remove owner, and a business always keeps at least one owner.
- [x] **S-8. A bad time zone in `create_organization` breaks the Monday weekly summaries for every business** (`summary.ts:163` throws outside its `try`). Fix: validate the time zone in SQL and catch errors per business.
  - ✅ 2026-12-18: `create_organization` now falls back to the default time zone and name.

---

## P2: later

- [x] **L-1. Resuming a paused lead doesn't restart its follow-ups** (`engine.ts:723-728`).
- [x] **L-2. Phone numbers with an extension ("ext 3", "x12") become null and the raw value is lost** (`rules.ts:240-248`).
- [x] **L-3. Moving a visit away and back to its original time sends no new confirmation**, because the old dedupe key is reused.
- [x] **L-4. Stuck jobs: `claim_jobs` re-queues jobs stuck for 10 minutes without checking `max_attempts`, so a text can be sent twice** (`init.sql:213`). Add tests against the real SQL.
- [x] **L-5. Preview deployments can accept forged webhooks if they share production Supabase keys** (`env.ts:238`, `sms.ts:57`, `email/inbound/route.ts:222`). Use separate keys, or fail closed.
- [x] **L-6. Child records don't check that their lead belongs to the same business.** Use composite foreign keys on `(org_id, lead_id)`.
- [x] **L-7. Smaller security items:**
  - `inviteMember` adds existing accounts without asking them, and `listUsers` stops at 1,000 users.
  - `email_from` is free text.
  - The CRON_SECRET comparison isn't constant-time.
  - There are no security headers (CSP, frame-ancestors).
- [x] **L-8. Customer emails go out as "ENQOR <alerts@…>" when a business has no `email_from`** (`runner.ts:255`).
- [x] **L-9. Lint should skip the build folders.** Add `.next*/**` to the ignores in `eslint.config.mjs`, then delete the old `.next-b` folder.
- [ ] **L-10. Hosting plans.** Vercel Hobby doesn't allow commercial use, so move to Vercel Pro. Supabase Pro adds backups and point-in-time recovery.

---

## Doc corrections

### GO-LIVE.md
- [x] **D-1. Step 1.3 and step 3:** say "anon (or *Publishable*) key" and "service_role (or *Secret*) key".
  - ✅ 2026-12-18: Done.
- [x] **D-2. Step 2:** add "or paste `../enqor-all-migrations.sql` once". It matches the 15 files. Add `webhook_endpoints` and `integration_credentials` to the tables to check.
  - ✅ 2026-12-18: Done.
- [x] **D-3. Step 3:**
  - ✅ 2026-12-18: Done.
  - Use `https://www.enqor.site`, the same host as in steps 4, 5, 6 and 8.
  - `DEFAULT_EMAIL_FROM` = `ENQOR <alerts@enqor.site>`.
  - Replace the Messaging Service SID line with: "Texts are blocked until A2P is approved."
- [x] **D-4. Step 4:** list both Redirect URLs (www and apex).
  - ✅ 2026-12-18: Done.
- [x] **D-5. New step 6a, A2P:** fixes A-2 to A-5 first, then `docs/a2p-registration.md`, then "Defer to sender's webhook" (A-6).
  - ✅ 2026-12-18: Done.
- [x] **D-6. Step 6:** replace "Tasks 3–4" with something plain. Add: "Twilio account = the customer's; put its SID and token in Vercel and redeploy."
  - ✅ 2026-12-18: Done.
- [x] **D-7. New "first customer" step:**
  - ✅ 2026-12-18: Done.
  1. Sign in, and create the business at `/onboarding`.
  2. Settings → Team → invite the customer as admin.
  3. Turn off public sign-ups.
  4. Send a test enquiry at `/f/<key>`.
  5. Make a test call from a mobile, don't answer it, and check the text arrives.
- [x] **D-8. Step 8:** set up UptimeRobot only after step 5 (health returns 503 until the cron runs). Note that email problems don't trip the health check (until M-1 is fixed).
  - ✅ 2026-12-18: Done.

### Other docs
- [x] **D-9. `README.md:59` says `vercel.json` runs every minute.** It runs once a day. `supabase/cron.sql` is what runs every minute.
  - ✅ 2026-12-18: Done.
- [x] **D-10. `DEPLOY.md:73` says to replace `YOUR-APP.vercel.app`,** but `cron.sql` uses `YOUR-DOMAIN`.
  - ✅ 2026-12-18: Done.

### Marketing site: claims that are no longer true
- [x] **W-1. "1,000 texts included, then $0.02"** contradicts bring-your-own Twilio. Where: `src/app/(marketing)/pricing/page.tsx:15-16, 130, 146-151, 289` and `pricing/plans.tsx:94-95`.
- [x] **W-2. "One local number from ENQOR"** isn't accurate: the number comes from the customer's own Twilio account. Where: `(marketing)/page.tsx:44`, `pricing/page.tsx:26, 81`.
- [x] **W-3. "Set up in about ten minutes"** ignores Twilio and A2P, which take weeks. Where: `page.tsx:360, 488`, `live.tsx:822`.
- [x] **W-4. "Texts back every caller"** isn't true for withheld numbers, landlines or opted-out callers. Where: `page.tsx:236`.
- [x] **W-5. "The inbox you already have"** needs Postmark, SendGrid or Mailgun inbound routing. Where: `page.tsx:256`.
- [x] **W-6. "US and Canada"** isn't backed by the product or the A2P work. Where: `page.tsx:271`.
- [x] **W-7. "Never during quiet hours"** contradicts PRODUCT_FACTS, because instant and urgent replies go out at any hour. Where: `trust/page.tsx:8`.
- [x] **W-8. "Every customer ENQOR texts reached out to you first"** isn't always true, because staff can record verbal consent. Where: `trust/page.tsx:208, 441`.

---

## Business decisions (recommendations, not decided)

**Positioning:** basic missed-call text-back is a commodity (bundled free, or $19–99/mo). ENQOR should lead with response discipline: urgent triage, the callback clock, escalation, on-call, and recovery reports in dollars. The target is owner-operated shops of about 2–15 people.

**Pricing (old proposal, replaced 2026-12-22 by the one plan in `src/lib/offer.ts`):**
- **Pilot:** free for 30 days, then $99/mo locked for 12 months, in exchange for data access and a case study.
- **Launch:** one plan at **$149/mo per location** (about $124/mo on annual), with unlimited users and every feature. Reports should not be held back to higher tiers.
- **Each extra location:** +$99/mo.
- **Optional setup session for Twilio and A2P:** $249.
- **Customer's own Twilio cost:** about $35/mo, or $60–90 in peak season, plus about $20 one-time for A2P.
- **ROI framing:** one recovered repair (about $350) pays for about two months.

**Pilot: what to measure**
- Before starting: 4 weeks of the customer's call logs as a baseline.
- Calls, the press-1 answer rate, and missed calls.
- Text delivery rate, including 30007 filtering and landlines.
- Reply rate.
- Median time to callback.
- Missed callers who were reached, then booked, and their dollar value.
- Urgent leads: speed and false positives.
- STOP rate.
- Staff adoption.
- Setup hours, and days until A2P approval.

**Pilot success (proposed):**
- At least 95% of text-backs delivered.
- Median callback under 15 business minutes.
- At least 60% of missed callers reached.
- At least 2 recovered bookings in 30 days, or recovered value at least 5× the price.
- Opt-out rate under 3%.
- The owner agrees to pay.

**Ask the pilot customer:**
- Which number is on Google and the trucks, and would they forward it or port it?
- Which FSM do they use?
- What do they do after hours today?
- What would they pay, and what would make them cancel?
- Is press-1 annoying for staff?
- Would they pay for us to do the setup?
- May we cite their results?

**Risks:**
- A2P can be rejected or delayed, and a rejection restarts the clock.
- Bring-your-own Twilio setup is hard for non-technical owners.
- Carrier filtering.
- TCPA: quote follow-ups read as marketing. Florida and Oklahoma require prior written consent for automated marketing texts. Get a lawyer to review before scaling.

## Product roadmap after the pilot (in order)
- [x] **R-1. Bring-your-own Twilio per business** *(built 2026-12-19: one-step connect, per-business sending and webhook checks, hourly connection health with alerts, setup guide; see docs/BACKLOG.md §1.)* (`docs/BACKLOG.md`), with a guided setup wizard and live status checks. Move staff alerts to email or web push to cut SMS cost and the link problem.
- [x] **R-2. Keep the existing number.** *(built 2026-12-19: Settings → Calls → "My number forwards missed calls to ENQOR"; every forwarded call is a missed call, texted back at once, office never rung; loop guard via Twilio ForwardedFrom; a forward showing the business's own caller ID is treated as withheld; in-app carrier codes (Verizon *71/*73, GSM **004*/##004#), landline/VoIP note and porting note. tests/keep-number.test.ts.)* Carrier no-answer/busy forwarding into the ENQOR number, treated as missed immediately, plus porting guidance. This is the biggest sales blocker today.
- [x] **R-3. Voicemail capture and transcription,** *(built 2026-12-19: after the apology the caller hears a beep and can talk up to 2 min; Twilio records + transcribes; saved as a "voicemail" lead event (no migration), shown on the lead with a player and transcript; team alert "Voicemail from … (24s): “…” Listen: …" ~90 s later so the transcript is in it; urgent words flag the lead; playback streams from the business's Twilio account to members who can see the lead; Settings → Calls toggle (on by default). src/lib/workflows/voicemail.ts, tests/voicemail.test.ts.)* instead of the text-to-speech line and hang-up (`src/app/api/twilio/voice/dial-status/route.ts:45`).
- [x] **R-4. Push into Jobber and Housecall Pro** *(2026-12-19. Webhook half: outgoing webhooks were built but never fired; logEvent now queues them and the every-minute cron sends and retries them, new event call.voicemail. tests/webhook-wiring.test.ts. Direct half: Housecall Pro (business pastes its API key, MAX plan) and Jobber (Connect with Jobber, OAuth) under Integrations → CRM. Each new lead is sent 2 minutes after it arrives (so the voicemail transcript is in the notes) as a customer + lead (HCP) or client + request (Jobber), once only, reusing the CRM customer for repeat callers; a rejected key fails at once and alerts, outages retry. Jobber needs JOBBER_CLIENT_ID/SECRET from a free Jobber Developer Center app; until set, the page offers Zapier. tests/crm.test.ts.)* (create the customer and the job), or at least an outbound webhook or Zapier.
- [ ] **R-5. AI text qualification of missed callers** *(deferred 2026-12-19: no AI key/budget yet)* before any AI voice. Add review requests later for retention.

Competitor research, with prices and sources, is from the 2026-12-18 analysis: Jobber, Housecall Pro, ServiceTitan, GoHighLevel, Podium, Hatch, Broadly, CallRail, Rosie, Smith.ai, Avoca, Sameday.
