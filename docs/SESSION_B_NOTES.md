# Session B notes

What Session B has built, how it works, and what the owner or Session A still need to do. Session A folds these into `IMPLEMENTATION.md` / `PRODUCT_FACTS.md`.

---

## 7.3 CRM connection ✅ (built; decided by Session B per the owner's standing instruction)

**How it works:** CRMs are reached through the webhooks from 7.1, with no separate sync engine. The owner points a webhook at Zapier, Make, Pipedream or n8n, and that tool creates or updates the contact in HubSpot, Jobber, Housecall Pro or any other CRM. No code is needed.

**What was built:**
- **`/integrations/crm`:**
  - the route a lead takes, as three tiles (ENQOR → Zapier or Make → your CRM)
  - "Your connections": every webhook pointed at an automation service, with on/off state and event count
  - set-up in four steps
  - a table of the fields to match (`lead.name`, `lead.phone`…)
- **CRM tile on `/integrations`:**
  - it is computed from real data, not a "Coming soon" placeholder
  - it shows as on when an enabled endpoint's host is `zapier.com`, `make.com`, `integromat.com`, `pipedream.net` or `n8n.cloud`
  - its status reads "Connected through X"; otherwise "Connect through Zapier or Make"
- **Code:** `automationService(url)` and `crmConnection()` in `src/lib/integrations/overview.ts`.

**Checks:**
- 209/209 tests pass, including 2 new ones for host matching and the CRM tile.
- Type check and lint are clean.
- The CRM page, integrations and activity pass at 390 px.

**Not tested against a real Zapier endpoint:** that would send test data to an outside service.

**Could come later (needs the owner's accounts):** a native HubSpot or Jobber sync using OAuth, which would need an app registered with each CRM.

---

## L.4 / L.5 Paperwork drafts ✅ (drafts, need the owner's inputs and a lawyer)

- **`docs/DEPLOY.md` (L.4):** step-by-step production launch, from today's landing-only Vercel deploy to the full app:
  - Supabase project, migrations in order, Vercel environment variables (with how to make secrets), sign-in email settings, domain
  - the every-minute job runner via `supabase/cron.sql` (the Vercel Hobby cron is daily only), uptime and backups
  - Twilio (A2P 10DLC, webhook addresses), Resend (domain, inbound email), a pre-launch checklist and troubleshooting
- **`docs/legal/privacy-policy.md` (L.5):** covers both businesses and the people who contact them.
  - Says ENQOR doesn't record calls, and lists exactly what is stored.
  - Includes the carrier-required "mobile numbers/consent are never shared for marketing" statement.
  - Lists the providers: Supabase, Vercel, Twilio, Resend.
- **`docs/legal/terms-of-service.md` (L.5):** puts texting compliance (consent, A2P registration, opt-outs) on the business. No prices: fees are a placeholder until pricing is decided.
- **Owner must fill in:** legal entity name, address, privacy and support emails, retention periods, governing law, fees.
- Parts marked ⚖️ need a lawyer: processor wording per US state, liability and indemnity, governing law.
- **Session A, later:** link both from the site footer and the enquiry form once published. The marketing site isn't assigned.

---

## D.9 Phone pass ✅ (Session B screens done; Session A has 3 to fix)

Every route was loaded at 390 px wide (owner role, Rivera test business), with a screenshot of each. The check looked for anything sticking out sideways (outside scroll areas) and for tap targets under 24 px tall.

**Session B screens: all pass, no changes needed.**
- login (all modes)
- onboarding
- `/f/[key]`
- activity (all tabs)
- integrations (overview, webhooks, API keys, accounts)
- `/ops`, `/ops/[orgId]`, `/ops/system`

The enquiry form's "small" controls are the hidden radios and the consent checkbox, which sit inside large labels (about 175×120 px tiles and a full-width label), so they're fine.

**Session A screens: please fix** (page width should be 390):

| Screen | Page width | What sticks out |
|---|---|---|
| `/schedule` | 405 | The only unclipped offenders found are three `svg` icons ending at x=392. Something else (possibly in a clipped container's parent) pushes the page to 405, so check the week/day grid. |
| `/settings` | 400 | The email reply editor: "Email reply · subject" label and input, "Email reply · body" label and textarea, and the "Preview · To the customer" box, all 10 px too wide. Probably a grid child missing `min-w-0`. |
| `/settings/history` | 463 | The "Customers" link (filter row) ends at x=459. The row needs to wrap or scroll. |

Also worth a look:
- **Small tap targets:** lead detail (10 under 24 px tall), settings (10) and reports (2).
- **Demo-mode banner on phones:** it wraps "Demo / mode" onto two lines (`(app)/layout.tsx`). Keeping the label on one line with `whitespace-nowrap` would fix it.

**Marketing pages** (`/`, `/features`, `/pricing`, `/trust`, unassigned): no overflow. Each has 11–14 controls under 24 px tall, probably footer and inline links. Not changed, since the marketing site isn't assigned.

The checking tool (`phone-pass.mjs`) is local to Session B's temp folder. Rerun the pass after both sessions' next changes.

---

## D.4 Activity page redesign ✅ (built; decided by Session B per the owner's standing instruction)

- **Tiles as tabs:** the four tabs are now tinted number tiles that link to them: Open alerts, Failed, Scheduled, Done (7 days). The tint carries the state:
  - red when alerts or failures need a person, otherwise neutral
  - orange when messages are held for quiet hours, otherwise blue
  - green for done
  - the open tab is outlined
- **Alerts:** each has a severity icon tile and shows its kind ("SLA escalation") next to the time and lead link. Resolve works as before.
- **Scheduled and Done:** a day-by-day trail. Each job sits on a vertical line with a dot whose colour is its state:
  - green: sent or checked
  - red: failed
  - orange: held, retrying or overdue
  - blue: scheduled
  - grey: skipped or cancelled
  - The "Scheduled" badge dot is blue to match.
- **Unchanged:** the same queries and staff visibility rules, plus the "Run due automations now", Retry and Resolve actions (Session A's `(app)/actions.ts` was not touched).
- **Files:** `src/app/(app)/activity/page.tsx` and `_components/jobs.tsx` (added `jobDot`).

---

## D.7 Onboarding ✅ (built; owner chose the "checklist" layout)

- `/onboarding` is on the same dark ground as `/login` (D.6).
  - Left: "Set up your business" and the five setup steps as a checklist: your business (now), business hours, phone numbers, team and alerts, enquiry form. Steps 2–5 are in Settings, each with a default.
  - Right: a white card with business name and time zone, then "Create business".
  - On phones the checklist is hidden, leaving the title and the card.
- Removed the old "Step 1 of 3" (the other steps are in Settings, not here).
- Same behaviour: `create_organization` RPC, then `/settings`. Anyone who already has a business is sent to `/leads`.
- **Hardening:** the server now accepts only a time zone from the offered list (else `America/New_York`) and caps the name at 80 characters.
- Files:
  - `src/app/onboarding/page.tsx`
  - `src/app/onboarding/_components/business-setup.tsx`
  - `src/app/onboarding/zones.ts`: a plain module, because a `"use client"` file can't share data with a server action
- `src/components/auth-aside.tsx` (the old light sign-in/onboarding frame) is no longer used anywhere. It's left in place; it can be deleted.

---

## D.8 Public enquiry form ✅ (built; owner chose the "band" layout)

- **Layout:** `/f/[key]` has a dark band with the business's initial and name, "How can we help?", an **open/closed line** and a big **tap-to-call** button. The form sits on a white rounded sheet below. It's phone first.
- **Open/closed line** (`src/app/f/[key]/hours.ts`, `openStatus`):
  - Uses the business's own hours and time zone (Session A's `isBusinessOpen` / `nextOpenTime` / `describeTime`).
  - Wording: "Open now · until 5:00 PM" or "Closed · opens tomorrow at 8:00 AM".
  - Shows nothing if no hours are set.
- **Service tiles:** each has an icon. The colour means something: warm for no heat, cool blue for no cooling, neutral for the rest.
- **Thank-you screen:** a short trail of what happens next:
  - request sent
  - "We'll be in touch shortly", or when closed, "We're closed right now · we'll get back to you tomorrow at 8:00 AM"
  - "Updates by text" only if they ticked consent and gave a phone number
  - a call button ("Can't wait?" for urgent requests or after hours)
- **Unchanged:** submission goes to `/api/enquiries` exactly as before (same fields, honeypot, phone-or-email check), and the consent text is word for word.
- **Not added:** an urgency picker, because `/api/enquiries` has no urgency field. The No heat and No cooling tiles plus the call button cover it. If wanted, Session A could add `urgency` to the API.
- **Tests:** `tests/enquiry-form.test.ts` (6): open now with closing time, closed until later today, tomorrow, or Monday (skipping a closed Sunday), Saturday short hours, and no hours set.

---

## D.6 Dark login and sign-up ✅ (built; owner chose the "centred" layout)

- `/login` is dark (ink ground) with one centred column. The halftone ENQOR mark is drawn very large and faint behind it, masked so the form sits in the hollow of the Q.
- **Sign in / Create account** switch. The same magic link does both (a new address gets an account and goes to onboarding), so the switch only changes the words. `/login?mode=signup` opens in sign-up mode, for marketing "Start" buttons.
- Same behaviour as before: `signInWithOtp` with the `/auth/callback` redirect, the "Check your email" state, and the `?link=failed` message for expired, used or other-browser links.
- Files:
  - `src/app/login/page.tsx` (now a server component)
  - `src/app/login/_components/sign-in.tsx` (form logic)
  - `src/app/login/_components/frames.tsx` (dark frame)
- `src/components/auth-aside.tsx` is unchanged and still used by onboarding (D.7). Its `LeadStory` is no longer used by login.

**Session A, optional:** point the marketing site's sign-up buttons at `/login?mode=signup`.

---

## R.4 Operator console ✅ (built, awaiting the owner's OK)

**What it is:** `/ops`, a private console for whoever runs ENQOR, across every business. Its own route group `src/app/(ops)/ops/` with its own layout (a dark top bar, so it's never mistaken for a business's app) and `actions.ts`.

- **Access:** signed-in users whose email is in `OPS_ADMIN_EMAILS` (comma separated, case-insensitive). Everyone else gets a plain 404; signed-out people go to `/login`. Every action re-checks. With the variable empty, nobody gets in.
- **Businesses (`/ops`):**
  - one row per business: state, team size, leads in 30 days, last active (latest lead or sign-in), and problems (failed jobs in 7 days, open alerts)
  - states: Needs attention, Emergency stop on, Active (in the last 14 days), New, Quiet
  - problems are listed first; search by name with `?q=`
- **Business (`/ops/[orgId]`):**
  - lead and booking counts, failed jobs grouped by kind with the latest error, open errors traced to the business ("Mark fixed"), and alerts by kind
  - integration status (Twilio/Resend checks, webhooks, API keys), team and setup
- **System (`/ops/system`):**
  - the `/api/health` checks and every open error group ("Mark fixed")
  - webhook delivery counts across businesses
  - the encryption key id with a count of secrets still under an older key, plus **Re-encrypt secrets**
  - the operator log
- **Privacy:**
  - No customer names, phones or emails are loaded.
  - Error text goes through `redactContact` (emails and phone-like numbers of 9+ digits masked; dates kept).
  - The business's texting number is shown only as Set or Not set.
- **Migration `20261211000000_ops.sql`:**
  - `ops_actions`: append-only log of operator actions (re-encrypt, error resolved)
  - `ops_business_stats()`: one row per business with the list's numbers; security definer, revoked from every client role
  - RLS is on with no policies (service role only), like `error_groups`
- **Code:**
  - `src/lib/ops.ts`
  - `reencryptStatus()` added to `src/lib/integrations/credentials.ts`
  - uses R.5's `healthReport`, `listErrorGroups` and `resolveErrorGroup`
- **Tests:** `tests/ops.test.ts` (18): access, 404 for non-operators in pages and actions, redaction, states and order, search, per-business counts and windows, no customer data in the detail, the log never throwing, mark fixed, re-encrypt with the old key present, missing or unset key.

**Owner to do:** set `OPS_ADMIN_EMAILS` in production to your own sign-in email.

**Shared files touched:** `.env.example`.

**Not included (could come later):** acting on a business's behalf (impersonation), switching the emergency stop from the console, billing columns (they arrive with L.1).

---

## R.3 Credential storage ✅ (built, awaiting the owner's OK)

**What it is:** a place for owners and admins to save their own Twilio and Resend details at `/integrations/accounts/twilio` and `/integrations/accounts/resend`. The details are **stored only**: sending still uses the server's env vars and demo mode until live sending is switched on.

- Migration `20261210020000_credentials.sql`: `integration_credentials` table with one row per org and provider. It holds `secrets_enc` (encrypted JSON), `hints` (non-secret values plus the last 4 characters of each secret) and `status` (`unchecked`, `ok` or `failed`), with `last_checked_at` and `last_error`. RLS is admin only.
- `src/lib/integrations/crypto.ts` uses AES-256-GCM with key rotation:
  - It writes `v2:<kid>:…`, where kid is the first 8 hex characters of sha256(key).
  - It reads v2 by kid, and the legacy v1 with the current or previous key.
  - Env vars: `INTEGRATIONS_ENCRYPTION_KEY` and an optional `INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS`.
  - `reencryptAll()` in `credentials.ts` rewrites credentials and webhook secrets under the current key, for use after a rotation (R.4 will expose it).
- `src/lib/integrations/credentials.ts`:
  - `PROVIDERS` holds the field specs, with format checks and plain-words hints.
  - `saveCredentials` resets the status to `unchecked`. A blank secret field keeps the stored value.
  - `testCredentials` makes a read-only call: Twilio `GET Accounts/{sid}.json`, Resend `GET /domains`. It records the result in plain words, e.g. "Twilio rejected these details (HTTP 401)".
  - `getCredentials` decrypts on the server only. Nothing secret is ever sent to the browser.
- The overview tiles show saved accounts ("Demo mode · your Twilio account is saved"). A failed check gives an attention state and the headline "Calls and texts: Twilio check failed."
- Tests: `tests/credentials.test.ts` (12), plus an overview case in `tests/integrations.test.ts`.

**Owner to do:** set `INTEGRATIONS_ENCRYPTION_KEY` in production (32 random bytes, base64). Without it, saving is refused with a clear message.

**Session A, later:** when live sending is switched on, read the org's details with `getCredentials(orgId, "twilio" | "resend")` and fall back to the env vars.

**Shared files touched:** `.env.example`.

---

## 7.4 Integrations page ✅ (built; owner chose the "flow" layout)

**What it does:** `/integrations` shows how leads reach ENQOR (calls and texts, web form, email replies, API keys) on the left, and where ENQOR sends things (texts, emails, webhooks, CRM) on the right. Lines join both sides through the ENQOR mark, and each line is coloured by its connection's state: pink on, dashed orange demo, red failing, dotted grey off or coming.
- Each card shows a status dot and line, plus one real figure, mostly counts over 30 days.
- The line under the title is the fact that most needs attention. Failing webhooks come first, then demo mode, then "N of 7 connections are on".
- Cards link to `/integrations/webhooks`, `/integrations/api-keys`, `/f/<key>` (the hosted form) or `/settings` (calls, texts and email, until L.2 and L.3).
- On the phone, the lines go and the two columns stack as lists.
- Staff see the "owners and admins only" message on all three pages.

**How it works:** `src/lib/integrations/overview.ts` (`loadConnections`, `overviewFinding`) computes each card from the database and environment. Nothing is typed in by hand.
- **Calls and texts:** leads with source `missed_call` or `sms`, plus demo mode or `org.sms_number`.
- **Web form:** leads with source `web_form`.
- **Email replies:** inbound email messages, plus whether `INBOUND_EMAIL_SECRET` is set.
- **Texts and emails sent:** outbound messages, plus the SMS and email provider settings.
- **API keys:** active keys and whether any has been used.
- **Webhooks:** endpoints that are on, plus failed or retrying deliveries in the last 24 h.

Tests: four in `tests/integrations.test.ts` (scoping and the 30-day window, plurals, demo or live, failing webhooks, nothing set up).

**Changed from 7.1 and 7.2:** the webhook and API key management moved to their own pages (`webhooks/page.tsx`, `api-keys/page.tsx`, sharing `_components/sections.tsx` and `_components/guard.tsx`).

**Needs Session A (optional):** a link from Settings to `/integrations`.

---

## 7.1 Outgoing webhooks ✅ (built, awaiting the owner's OK)

**What it does:** on `/integrations`, a business adds an endpoint (https address, optional label, chosen events). ENQOR then POSTs a signed JSON event there whenever one happens. Each endpoint can be tested, turned off and on, or removed. "Recent deliveries" shows the last 25 deliveries with their status, HTTP code and timing, plus a Retry button for failed ones.

**Events:** `lead.created`, `call.missed`, `lead.assigned`, `lead.customer_replied`, `appointment.booked`, `quote.sent`, `quote.accepted`, `quote.declined`, `lead.booked`, `lead.lost`, `lead.status_changed`, and `ping` (the test event). They're mapped from internal `lead_events` types in `publicEventsFor()`.

**Payload:** `{ id, type, created_at, business: { id, name }, lead: { id, name, phone, email, address, status, source, service_type, urgency, created_at, url }, data }`.

**Headers:** `ENQOR-Event`, `ENQOR-Delivery`, `ENQOR-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. The page shows the receiver-side check.

**How it works**
- Migration `20261210010000_webhooks.sql`:
  - `webhook_endpoints`: the signing secret is stored **encrypted**, plus its last 4 characters.
  - `webhook_deliveries`: one row per event per endpoint.
  - `claim_webhook_deliveries()`: claims due deliveries safely, like `claim_jobs`.
  - RLS: admins only.
- `src/lib/integrations/crypto.ts`: AES-256-GCM using `INTEGRATIONS_ENCRYPTION_KEY`. This is the base for R.3.
- `src/lib/integrations/webhooks.ts`:
  - **Sending:** 10 s timeout. Redirects aren't followed. Any 2xx counts as success.
  - **Retries:** 5 retries after 1 min, 5 min, 30 min, 2 h and 6 h (6 attempts in total), then the delivery is marked failed.
  - **Turned-off or removed endpoints:** a delivery for them fails at once.
  - **URL safety:** addresses must be https and must not be private or loopback. This is checked when the endpoint is saved and again via DNS when each delivery is sent.
  - **Endpoint limit:** 10 per business.
- `src/lib/integrations/events.ts` exports `emitIntegrationEvent(lead, type, data)`. It never throws, does nothing when no endpoint is subscribed, and starts sending straight away.
- Tests: `tests/webhooks.test.ts` (21). They cover:
  - encryption, including tampered ciphertext
  - URL rules and private IPs
  - signature round-trip, wrong secret, changed body, stale timestamp
  - event mapping, endpoint scoping and the endpoint cap
  - a 500 retried with backoff and then a success, giving up after the last attempt
  - redirects not followed, DNS resolving to a private address
  - a turned-off endpoint, test and retry, emit never throwing

**Environment (new)**
- `INTEGRATIONS_ENCRYPTION_KEY`: 32 random bytes, base64. **Required in production.**
  - Losing or changing it makes stored webhook secrets unreadable; affected endpoints would need to be re-added.
  - A local key is in `.env.local`, and the placeholder is in `.env.example`.
- `WEBHOOKS_ALLOW_LOCAL=1`: local testing only. It allows `http://` and private addresses. **Never set it in production.**

**Needs Session A (not live until this is done)**
1. In `logEvent` (`src/lib/workflows/engine.ts`), after the insert, add:
   `void emitIntegrationEvent(lead, type, data);`
   Import it from `@/lib/integrations/events`.
2. In `src/app/api/cron/run/route.ts`, add `await runDueWebhookDeliveries()` from `@/lib/integrations/webhooks` inside the loop, or once per run. Without this, first attempts still go out, but **retries never run**.

**Shared files touched:** `.env.example` (added the two variables above at the end).

**Not included (could come later):** editing an endpoint's events (for now, remove it and add it again), rotating the secret, automatically turning off endpoints that keep failing.

---

## 7.2 API keys ✅ (built, awaiting the owner's OK)

**What it does:** each business can create named API keys on `/integrations`, see when each was last used, and revoke them. A key lets a server (not a browser) send enquiries to `POST /api/enquiries` with `Authorization: Bearer enq_live_…`.

**How it works**
- Table `api_keys` (migration `20261210000000_api_keys.sql`): name, `key_hash` (SHA-256 hex, unique), `prefix`, `last4`, created/last-used/revoked timestamps and who created/revoked it. RLS: owners and admins only.
- The full key is `enq_live_` + 32 random bytes (base64url). It is returned once by `createApiKey` and shown once in the UI. Only the hash is stored; afterwards the UI shows `enq_live_…last4`.
- `src/lib/integrations/api-keys.ts`
  - `createApiKey(orgId, name, userId)`, `revokeApiKey(orgId, keyId, userId)`, `listApiKeys(orgId)`: all scoped by `org_id`.
  - `verifyApiKey(req)` → `{ ok: true, org, keyId }` or `{ ok: false, status: 401, reason, error }` with reason `missing | malformed | unknown | revoked`. Never throws. Stamps `last_used_at` on success.
- Page `src/app/(app)/integrations/` with its own `actions.ts`. Create and revoke require the owner or admin role (`requireMember({ admin: true })`). Staff see a short "owners and admins only" message.
- Revoked keys stay in the list (struck through) so there is a record; revoking is immediate and can't be undone.
- Tests: `tests/integrations.test.ts` (17): format, masking, name rules, hash-only storage, org scoping, revoke twice, valid / missing / malformed / unknown / revoked / other org's key, database failure.

**Needs Session A (not live until this is done)**
In `src/app/api/enquiries/route.ts`:
1. If the request has an `Authorization` header, call `verifyApiKey(req)` from `@/lib/integrations/api-keys`.
   - Fail → `NextResponse.json({ ok: false, error: r.error }, { status: 401 })`.
   - OK → use `r.org` instead of `loadOrgByKey(b.key)`, and make `key` optional in that case.
2. Without the header, keep the existing form-key flow unchanged.
3. Don't add `Authorization` to the CORS allowed headers: keys are for servers only, so browsers can't send them cross-site.
4. Suggested `source` for API enquiries: whatever the caller sends, defaulting to `web_form` as today.

Also: a link from Settings to `/integrations` if you want one (the sidebar already has an Integrations item).

**Shared files touched:** `src/components/nav-link.tsx` (new `integrations` icon, rose tile), `src/components/app-shell.tsx` (one `NavLink` line).

**Not included (could come later):** per-key scopes, rate limiting, key expiry.
