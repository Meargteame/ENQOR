# ENQOR — Implementation plan

The target is the full **HVAC Conversion System**: seven modules in the owner's priority order.

```
Enquiry sources (phone · website · email · SMS)
        ↓
Central lead management (capture · identify · assign · track)
        ↓
Missed-call recovery · Lead follow-up · Quote follow-up · Human handoff
        ↓
Booked jobs and conversion reporting (appointments · outcomes · performance · ROI)

Reliability, security, integrations and audit logs support every layer.
```

Every feature below was checked against the code on 2026-12-04:
- ✅ **Built:** works today (tested in demo mode; live Twilio and email aren't connected yet).
- 🟡 **Partial:** some of it exists; the gap is spelled out.
- ❌ **Missing:** not built.

We work **one item at a time**, and each item ends with screenshots or a demo for approval.

---

## Working rules

- **One step at a time:** show screenshots, get approval, then move on.
- **One helper agent at a time:** never several in parallel.
- **Docker:** only inside Ubuntu WSL (`wsl -d Ubuntu -- docker ...`). Never Docker Desktop.
- **Design rules:** see [DESIGN.md](DESIGN.md):
  - Instrument Sans only.
  - Pill buttons with a glassy edge.
  - Halftone dots.
  - Visuals over words.
  - Our own components instead of browser defaults (dropdowns etc.).
  - No meaningless decoration.
- **Honesty:** never invent customers, logos, testimonials or stats. Prices are samples until the owner sets them.
- **Every step must still pass:** `tsc`, `eslint`, `vitest`, and every page must load. The test server is a production build (`next build && next start -p 4000`) because the dev server is too slow on this machine.

---

## Module 1 — Enquiry capture and central lead management *(priority 1)*

| Feature | Status | What exists / what's missing |
|---|---|---|
| Lead records | ✅ | Name, phone, email, address, message, urgency, consent, full history on each lead |
| Customer records | ✅ | Done 2026-12-04 (1.1): `customers` table, auto-matched by phone or email, Customers list and customer page (history, equipment, notes), "Returning customer" link on leads |
| Source and service type | ✅ | 8 sources, 6 job types, auto-detected from the message |
| Lead status | ✅ | New → Contacted → Qualified → Quote sent → Booked / Lost |
| Assigned employee | ✅ | Done 2026-12-04 (1.2): assign/reassign/unassign picker on the lead, "you've been assigned" alert, reminders and replies go to the assignee, Everyone / Mine / Unassigned filter, assignee avatars on list, board and waiting cards, optional "Share evenly" auto-assignment with an in-rotation switch per teammate and on-call routing after hours |
| Follow-up dates | ✅ | Done 2026-12-04 (1.3): follow-ups on every lead (call back, send quote, check in, site visit) with quick times, owner and note; reminder alert at the due time to the owner; snooze/reschedule; tick to complete; auto-closed when the lead is booked or lost; Tasks page (overdue / today / coming up / done); due count in the sidebar; next follow-up shown on the Leads list |
| Quote and booking status | 🟡 | Quote amount, sent date, booked value. Missing: appointment date/time, quote records (see Module 5) |
| Duplicate detection | ✅ | Same phone or email within 30 days merges into the open lead |

**To build:**
- **1.1 Customers ✅ (built, awaiting approval):**
  - A `customers` table (one per household: name, phones, emails, address, notes, equipment).
  - Leads link to a customer.
  - A customer page showing every enquiry, quote and job.
  - Auto-match on phone and email.
- **1.2 Assignment ✅ (built, awaiting approval):**
  - An assign/reassign picker on the lead.
  - An optional round-robin or on-call auto-assign.
  - A "My leads" filter.
  - Assignee avatars on lists and the board.
- **1.3 Follow-up dates and tasks ✅ (built, awaiting approval):**
  - A `tasks` table (lead, assignee, due at, type: call back / send quote / check in, done at).
  - "Next follow-up" on every lead.
  - Overdue tasks shown on Leads and sent as alerts.
- **1.4 Appointments ✅ (built, awaiting approval):**
  - An `appointments` table (lead, customer, kind: estimate / repair / install / maintenance, arrival window, technician, note, status: scheduled / done / no one home / cancelled).
  - "Book a visit" on the lead: day chips, standard arrival windows (8–10, 10–12, 12–2, 2–4, 4–6) or a custom time, technician, note.
  - The technician gets an alert. With SMS consent the customer gets a confirmation (held for quiet hours) and a reminder the day before (skipped if the visit is under 12 hours away). Moving a visit re-confirms; old texts go stale.
  - Booking a visit on a new lead marks it Contacted (stops the response clock). Losing a lead cancels its visits. Booking the job keeps the visit texts.
  - Schedule page: visits by day, "Needs an outcome" for past visits, tiles (Today, Next 7 days, No technician, Done this week), Everyone / Mine. Sidebar shows my visits today.
  - The leads list shows the next visit in the Response column.

---

## Module 2 — Missed-call recovery *(priority 2)*

| Feature | Status | What exists / what's missing |
|---|---|---|
| Missed-call detection | ✅ | The business number rings the office for 20 s; unanswered, busy or failed calls count as missed. Not yet tested on a live number |
| Approved SMS response | ✅ | Instant text-back from an editable template, with the next opening time when closed |
| Automatic callback task | ✅ | Every missed call gets one owned "Call back" task (due within the target, or at opening); retries at +1h, +3h, next morning |
| Call-back tracking | ✅ | Tapping Call logs it and asks how it went; tries, first call-back time and outcome per missed call |
| Recovered enquiry status | ✅ | "Recovered" / "Missed call" tags, a missed → texted → called → reached → booked trail, per-caller funnel in Reports |

**To build:**
- **2.1 Callback tasks ✅ (built, awaiting approval):** created automatically for every missed call, owned by the assignee (missed-call leads are now auto-assigned and linked to customers), with attempts logged and retries scheduled.
- **2.2 Recovered status ✅ (built, awaiting approval):**
  - A visible "Recovered" marker on the lead.
  - A missed-call timeline.
  - Recovered value in Reports.
- **2.3 Live test** on a real Twilio number (needs the owner's Twilio account; see Launch).

---

## Module 3 — Automated lead follow-up *(priority 3)*

| Feature | Status | What exists / what's missing |
|---|---|---|
| Acknowledgement messages | ✅ | Text and/or email by open / closed / urgent, with a gas-safety line for urgent leads |
| Follow-up reminders (to the team) | ✅ | Reminder at the target time, escalation 30 min later |
| Follow-up messages (to the customer) | ✅ | Editable sequences in Settings (new enquiries, quotes): up to 6 steps, text or email, timeline preview, built-in stop rules |
| Unanswered enquiry alerts | ✅ | Missed-target alerts, plus the Activity page |
| Human handoff | ✅ | Claim, reply-pauses-automation, reply forwarded; urgent replies re-flag the lead; email replies captured |
| Quiet hours / opt-out rules | ✅ | 8 PM–8 AM, no Sundays, 1 text a day, STOP / START |
| Urgent-word editor | ✅ | Settings → Urgent words, with a "test a message" box |

**To build:**
- **3.1 Sequence builder in Settings ✅ (built, awaiting approval):** add, remove and reorder steps (wait X hours → text or email → template), with a preview timeline.
- **3.2 Urgent replies ✅ (built, awaiting approval):**
  - Re-check every inbound reply for urgent words.
  - If found: flag the lead urgent, switch to the 10-min target, send an urgent alert.
- **3.3 Email replies ✅ (built, awaiting approval; needs an inbound email provider to go live):** inbound email webhook → match the lead → add to the conversation → pause automation → alert.
- **3.4 Urgent-word editor ✅ (built, awaiting approval):** in Settings, with a "test a message" box.

---

## Module 4 — Human handoff and failure handling *(priority 4)*

| Feature | Status | What exists / what's missing |
|---|---|---|
| Escalate important conversations | ✅ | Configurable ladder (up to 4 steps: whoever has it, everyone, on call, owners/admins, or a named person), also for replies nobody answers; weekly on-call schedule |
| Failed automation alerts | ✅ | A failed send creates an alert plus a staff notification |
| Retry handling | ✅ | Jobs retry up to 4 times; manual "Retry" in Activity |
| Manual fallback | ✅ | Per-lead pause, "Run queue now", demo mode |
| Emergency stop | ✅ | One switch pauses every automatic customer message; staff alerts keep working |

**To build:**
- **4.1 Escalation chain ✅ (built, awaiting approval):** step 1 the assignee → step 2 on-call → step 3 owner, with timings per step.
- **4.2 On-call schedule ✅ (built, awaiting approval):** who's on call by day and time, used for after-hours urgent leads.

---

## Module 5 — Quote follow-up *(priority 5)*

| Feature | Status | What exists / what's missing |
|---|---|---|
| Quote status tracking | 🟡 | "Quote sent" status, amount and date. Missing: a quote record (several quotes or options per lead, e.g. Good / Better / Best), an expiry date, and states (draft → sent → viewed → accepted / declined / expired) |
| Follow-up scheduling | 🟡 | A 24 h / 72 h / 7-day sequence exists but is **off by default**, and its timings are fixed (comes with 3.1) |
| Customer response tracking | 🟡 | Replies are logged and pause automation. Missing: a "responded to quote" marker, last-contact date and a "no response in X days" flag per quote |
| Accepted / rejected / lost | 🟡 | Booked = accepted and Lost exist. Missing: an explicit Declined vs Expired, and declined quotes with a reason |
| Lost reasons | ✅ | Price, went elsewhere, no response, timing, not a fit, spam, other |

**To build:**
- **5.1 Quotes ✅ (built, awaiting approval):** `quotes` table (title, up to 3 options with price and note, sent / expires / responded / decided dates, status draft → sent → accepted / declined / expired, decline reason) and a Quotes panel on the lead: add or revise a quote (Good / Better / Best in one click, valid 14 / 30 / 60 days), save as draft, mark as sent, "They said yes" (pick the option → lead booked at that price) and "They said no" (reason, optionally close the lead as lost). Marking a lead "Quote sent" from the status picker still creates a quote record; leads already at Quote sent were backfilled. Quotes expire automatically on their date. A customer reply marks the quote answered. **Not built: "viewed"**, which needs a customer-facing quote page (owner decision).
- **5.2 Quote pipeline ✅ (built, awaiting approval):** new Quotes page (sidebar, olive tile): value waiting on an answer, needs a nudge (no reply and no call or text for N days, default 3), expiring this week, won in 30 days; open quotes in lanes by age (this week / last week / older / expired), nudges first; decided in the last 30 days. Everyone / Mine.
- **5.3 Quote sequences ✅ (built, awaiting approval):** on by default for new businesses (businesses that already saved Follow-ups keep their choice; the test business has it off). Each nudge is tied to its quote and stops on reply, yes, no, expiry, a revised quote, or STOP. Settings → Follow-ups also sets the default validity and the nudge threshold.

---

## Module 6 — Conversion analytics *(priority 6)*

| Metric | Status | Notes |
|---|---|---|
| Enquiries received | ✅ | 7 / 30 / 90 days, by source |
| Response times | ✅ | Median first reply, median time to a person |
| Follow-ups completed | 🟡 | Counts automatic messages sent. Missing: tasks completed vs overdue (needs 1.3) |
| Appointments booked | 🟡 | Booked count and value. Appointment data now exists (1.4); not yet on Reports |
| Conversion rates | 🟡 | Booked rate by source. Missing: a full funnel (enquiry → contacted → quoted → booked) and quote win rate |
| Recovered opportunities | ✅ | Missed calls recovered, value booked from follow-ups |
| Performance by employee | ❌ | Response time and bookings per person |
| Trends over time | ❌ | Week-by-week charts |
| ROI | ❌ | Revenue recovered vs ENQOR cost |

**To build:**
- **6.1 Funnel and trends ✅ (built, awaiting approval):** the funnel already existed; added "Week by week" (last 12 weeks, Monday to Sunday, booked part highlighted, weekly average and booked rate).
- **6.2 Per-employee table ✅ (built, awaiting approval):** "By teammate" on Reports: leads assigned, median time to reach (amber when slower than the target), calls & texts, quotes sent, booked count and value, follow-ups done and overdue, plus a "Not assigned" row.
- **6.3 Quote win rate and pipeline ✅ (built, awaiting approval):** win rate of decided quotes, value won and average, value waiting on an answer today, what happened to quotes sent in the period, which option people pick when given a choice, and why they said no.
- **6.4 ROI card ✅ (built, awaiting approval):** recovered value (same conservative rule as before) against what the business pays, which an owner or admin types in on the card (no price is assumed). Shows "N×" once something has been recovered.
- **6.5 Weekly email ✅ (built, awaiting approval):** every Monday from 8 AM local time (Tuesday as a catch-up) to owners and admins with email alerts on: enquiries, booked and value, median time to reach, still waiting, missed calls, open quotes and nudges, quotes won, overdue follow-ups, link to Reports. Sent once per week (`weekly_summaries` table); on by default; turn off or "Email me a preview" on the Reports page.

---

## Module 7 — Integrations and reusable infrastructure *(priority 7)*

| Integration | Status | Notes |
|---|---|---|
| Website forms | ✅ | Hosted enquiry page `/f/{key}` and JSON endpoint `/api/enquiries` |
| Email (sending) | 🟡 | Resend is wired in but only tested against the local inbox |
| Email (receiving) | ❌ | See 3.3 |
| Phone provider | 🟡 | Twilio only, untested live |
| SMS provider | 🟡 | Twilio only, untested live |
| Existing CRMs (ServiceTitan, Housecall Pro, Jobber) | ❌ | No sync |
| Outgoing webhooks / API keys | ❌ | Can't push "new lead" or "booked" events to other systems, and there are no per-business API keys |
| Google Business / Facebook leads | 🟡 | Listed as sources, but nothing imports them automatically |

**To build:**
- **7.1 Outgoing webhooks:** pick events, set the URL, signed payloads, delivery log and retries.
- **7.2 API keys** per business (create / revoke) for the enquiries endpoint and future API. Built by Session B; live: `POST /api/enquiries` accepts `Authorization: Bearer enq_live_…` (the org comes from the key; `key` optional), checked end to end (valid 200, bad or revoked 401, last used stamped). CORS still doesn't allow `Authorization`: keys are for servers only.
- **7.3 First CRM connector:** the owner picks which one; push booked jobs and customers.
- **7.4 Integrations page** in Settings: one card per connection with its status.

---

## Reliability and client administration *(supports every layer — required before production)*

| Feature | Status | Notes |
|---|---|---|
| Workflow execution logs | ✅ | Every job with attempts, errors and results; every lead event; Activity page |
| Failed automation alerts | ✅ | See Module 4 |
| Retry handling | ✅ | See Module 4 |
| Client-specific permissions | ✅ | Owner / admin / staff roles, row-level security per business, and per-business staff rights (Settings → What staff can do): see every lead or only their own, Reports and revenue, mark booked or lost, edit customers, delete leads. Checked on the server. The database policies still allow any member to read every lead in their business; the app enforces "own leads only" |
| Credential management | ❌ | Twilio and email keys are global server settings. Missing: per-business numbers or sub-accounts and a safe way to store each client's credentials |
| Audit log of user actions | ✅ | Lead actions on each lead's history. Settings, team, customer edits and lead deletions in an append-only `audit_log` (who, what, before → after), shown to owners and admins at Settings → Change history |
| Operator console | ❌ | No admin view across all client businesses (health, failed jobs, usage) for whoever runs ENQOR |
| Monitoring | ✅ | Built in, no outside service: unexpected server, browser, job and runner errors grouped in `error_groups` with counts; alerts to `OPS_ALERT_EMAIL` / `OPS_ALERT_WEBHOOK` when an error is new, comes back, or hits 10/100/1000; `/api/health` for an uptime monitor (503 when the database is down, the job runner has stopped, or jobs are more than 10 min late). Needs an uptime service (e.g. any free pinger) pointed at `/api/health` in production |

**To build:**
- ~~**R.1** An audit log for settings, team and deletions.~~ Done: `audit_log` table (no update/delete policies), `src/lib/audit.ts` (`logAudit`, `diff`, `actorOf`; never throws), `/settings/history` with filters.
- ~~**R.2** Finer permissions.~~ Done: `settings.staff` + `src/lib/permissions.ts` (`permsFor`, `assertCan`, `canSeeLead`, `leadScope`); `requireMember` returns `perms` and accepts `{ can }`; `requireLead` hides leads a limited member can't see. Leads, lead page, Quotes, Tasks, Schedule, Customers, Activity, Reports and the sidebar all follow it. Changes are recorded in the change history.
- **R.3** Credential storage per business.
- **R.4** Operator console.
- ~~**R.5** Error monitoring.~~ Done:
  - `src/instrumentation.ts` (`onRequestError`) catches every uncaught server error (pages, server actions, API routes).
  - `src/components/error-reporter.tsx` + `/api/errors` catch browser errors (capped at 300 an hour per server; server errors that reach the browser are skipped because the server already recorded them).
  - The job runner records crashes (provider refusals stay as the business's own alerts) and writes a heartbeat.
  - `src/lib/monitoring.ts`: `captureError` (never throws), grouping by kind + message without ids/numbers + route pattern, alert rules (max one per group per 15 min, 20 an hour overall), `healthReport`, and `listErrorGroups` / `resolveErrorGroup` for the operator console (R.4).
  - Messages meant for the user are now `UserError` (`src/lib/errors.ts`) and aren't treated as bugs.
  - Found and fixed while testing: the four Twilio webhooks crashed (500) on non-form bodies, and `/api/enquiries` did on `text/plain`; they now answer 403 / 400.

---

## Design track (runs alongside, one screen at a time)

**Done:**
- Landing page.
- Logo.
- Leads screen (List and Board).
- Sidebar colour-tile icons.
- Our own dropdown component (replaced all 9 browser dropdowns).

**Next:**

| # | Screen | Status |
|---|---|---|
| D.1 | Leads: final approval | 🟡 awaiting OK |
| D.2 | Lead detail: journey strip with the status control, sticky chat on the right (customer's first message as a bubble, events as icon pills, Messages/Everything filter, one composer for text / note / call log), work cards on the left; phones: journey, chat, then the rest | 🟡 awaiting OK |
| D.3 | Reports: coloured headline tiles (enquiries, booked value, recovered by follow-up, time to reach them; orange when past the target) over a slim strip of the other figures; funnel as four stage columns in the journey colours with step-to-step pills, beside the return card; one "Enquiries over time" panel with a Per day / Per week switch | 🟡 awaiting OK |
| D.4 | Activity | ❌ |
| D.5 | Settings: nav grouped into Your business / Automation / People / Connect, with the sections reordered to match; a coloured icon tile on each section heading (journey colours); a live "Your week" chart above the hours editor (open shifts, hatched quiet hours, a now marker, hours open a week, open or closed now) | 🟡 awaiting OK |
| D.6 | Dark login and sign-up | ❌ |
| D.7 | Onboarding | ❌ |
| D.8 | Public enquiry form | ❌ |
| D.9 | Phone pass on every screen | ❌ |

New screens from the modules (Customers, Tasks, Quotes, Integrations, Operator console) get designed as they're built.

---

## Launch track *(after the core modules)*

- **L.1 Billing:** owner sets real prices and plans → Stripe checkout, plan limits.
- **L.2 Live Twilio:** account, number, A2P 10DLC registration (takes days) → end-to-end test.
- **L.3 Live email:** provider and sending domain (SPF / DKIM).
- **L.4 Deploy:** hosting, domain, hosted database, scheduled-job runner, backups.
- **L.5 Pre-launch:** privacy policy and terms, consent wording, one real HVAC pilot, remove test data.

---

## Order of work

Following the owner's priority list:

1. **Module 1:** customers, assignment, follow-up tasks, appointments.
2. **Module 2:** callback tasks, recovered status.
3. **Module 3:** sequence builder, urgent replies, email replies, urgent-word editor.
4. **Module 4:** escalation chain, on-call schedule.
5. **Module 5:** quotes, quote pipeline, quote sequences. ✅ built, awaiting approval.
6. **Module 6:** analytics additions. ✅ built, awaiting approval.
7. **Module 7:** webhooks, API keys, CRM connector.
8. **Reliability R.1–R.5**, then the **Launch track**.

Design screens are finished alongside: each module's new screens are built in the new design from the start.

## What the owner needs to provide (and when)

| When | What |
|---|---|
| Throughout | Feedback on each step (annotated screenshots work best) |
| Module 7.3 | Which CRM to connect first |
| L.1 | Real prices and plan contents |
| L.2 | Twilio account and number, business details for A2P registration |
| L.3 | Email provider and a sending domain |
| L.4 | Hosting, domain, database account |
