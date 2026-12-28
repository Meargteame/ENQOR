# ENQOR product facts (verified against the code, 2026-12-02)

Use only these on marketing pages. Source files: `src/lib/settings.ts`, `src/lib/workflows/engine.ts`,
`src/lib/workflows/runner.ts`, `src/lib/workflows/rules.ts`, `src/app/api/**`.

## What it is
Lead capture and follow-up for heating and cooling (HVAC) companies. Every enquiry (missed call, text,
website form, manual entry) becomes a lead with a reply already sent, the team alerted, and a callback
clock running. Runs in the browser (desktop and phone). Sign-in is by emailed magic link, no password.

## Price (2026-12-22)
- $299 a month for one location, $149 a month for each extra location, no setup fee, month to month.
- First month refunded if at least 10 calls from mobiles were missed in the first 30 days of texting and no missed caller
  replied (/refunds).
- A client who cancels keeps ENQOR until the month they paid for ends, with no part-month refund (2026-12-22).

## Calls
- Two ways to use it (Settings → Calls, 2026-12-19):
  - **Customers call the ENQOR number** (default): calls ring the office phone first, as below.
  - **Keep your existing number**: the business's phone company forwards calls it doesn't answer (or busy) to
    the ENQOR number. Every call that arrives is already missed: the caller hears "Sorry we missed your call.
    {company} will text you right away…", gets the missed-call text, and a lead and alert are made. The office
    is never rung (that would loop). Settings shows the carrier codes with the number filled in (Verizon `*71`,
    off `*73`; AT&T/T-Mobile `**004*…#`, off `##004#`). Texts come from the ENQOR number unless the business
    ports its number into Twilio.
    **Customers who ring the texting number back** (texted by ENQOR in the last 14 days) ring a mobile first,
    with the same press-1 screen: the one in Settings → Calls, else the owner's from Team. Unanswered, they can
    leave a voicemail. Answered counts as reached. Can be switched off. Limit: if the phone company doesn't say
    a call was forwarded, a recently texted customer who redials the main number also rings the mobile.
- **What the caller is told:** "will text you right away" is only said when a text is going out (texting approved,
  number not hidden or opted out, not already texted in the last 2 hours). Otherwise "will call you back".
- **Backup if ENQOR is down (optional, Settings → Calls):** an address Twilio reads instead, such as a TwiML Bin
  that rings the office or the mobile. Not set by default, and only for calls: texts sent during an outage are
  not covered.
- **Your other phone lines (Settings → Calls):** some phone systems forward a call showing the business's own number
  instead of the caller's. The office phone and the ENQOR number are always recognised, and other lines can be
  listed. Such a call still becomes a lead and alerts the team, each on its own, but nobody is texted.
- **Warning when calls stop (Settings → Calls, default 3 working days, 0 = off):** if a business that has had calls gets
  none for that long, its Activity page says so and the people running ENQOR get one email. Checked once an hour.
- **Voicemail (R-3, on by default, Settings → Calls):** every missed caller hears the apology, then "Or leave a
  message after the beep." and can talk for up to 2 minutes. The recording and Twilio's transcript (American
  English, 3–119 s recordings) appear on the lead with a player; the team gets "Voicemail from … (24s): “…”
  Listen: …" about 90 s later; urgent words in the transcript flag the lead urgent, start the 10-minute target
  if nobody has reached them, and put "URGENT" in front of the alert. Twilio charges the business a
  few cents per voicemail. Recordings stay in the business's Twilio account.
- The business gets an ENQOR (Twilio) phone number. Calls to it ring the office phone for **20 seconds**.
- Call screening (2026-12-18): when the office phone picks up it hears "ENQOR call. Press 1 to accept." Only
  pressing 1 connects the caller and counts as answered. The office sees the caller's real number as caller ID
  (the ENQOR number if the caller's is withheld); the caller hears ringing until someone accepts.
- If nobody answers, voicemail picks up, the line is busy, a key other than 1 is pressed, or the caller hangs up
  during the whisper (or no office phone is set), it counts as a missed call: the caller gets an instant
  text (`missed_call_sms`): "Hi, this is {company}. Sorry we missed your call! How can we help? Reply here
  or we'll call you back {when}. Reply STOP to opt out." `{when}` is "shortly" while open, or the next
  opening time ("Monday at 8:00 AM") when closed.
- The team gets a text: "Missed call from {phone}. Text-back sent. Call them back: {link}".
- Repeat enquiries from the same phone/email within 30 days merge into the open lead (no duplicates).
- Every missed call gets a "Call back" task (one per lead, however many times they call), owned by the lead's
  assignee or the whole team, due within the response target (or when the business opens). It's linked to
  a customer record and auto-assigned like any other lead.
- Tapping Call in the app notes the call; the lead page then asks "How did it go?" (Reached them / Left
  voicemail / No answer). No answer or voicemail moves the call-back to the next try: in 1 hour, then
  3 hours, then the next business morning (always inside business hours), and its owner is reminded then.
  Reaching them closes the call-back and marks the missed call recovered (a reply by text also counts).
- Each lead with a missed call shows the recovery trail: missed → texted back → called back (tries) →
  reached → booked, with the time each step took. Leads are tagged "Missed call" or "Recovered".
- Reports show missed-call recovery per caller (texted back, called back, reached, booked + value) and the
  median time to call back.

## Follow-up sequences, replies and urgent words
- Two editable follow-up sequences in Settings → Follow-ups: "New enquiries nobody has reached" (starts when
  an enquiry arrives) and "Quotes waiting for an answer" (starts when a quote is marked sent). Each has
  up to 6 steps: after N hours or days, send a text or an email, with its own message and a live preview.
  Automated texts always carry "Reply STOP to opt out." Quiet hours, no-Sunday and the daily follow-up text
  limit still apply (instant replies and visit texts don't count toward that limit).
- A sequence stops when the customer replies, someone calls or takes the lead, the lead is booked or lost,
  or they text STOP.
- Replies by email: the business points its email provider's inbound route (Postmark, SendGrid or Mailgun)
  at ENQOR. Replies thread onto the customer's open lead (quoted history removed), pause follow-ups and
  alert the team; emails from someone new become an email enquiry.
- Any reply (text or email) containing an urgent word flags the lead urgent; if nobody has reached them
  yet it moves to the 10-minute target. The alert starts with "URGENT".
- Heating or cooling that has stopped ("furnace died", "AC is down") counts as urgent in every channel, whatever
  is on the list of urgent words. A repeat enquiry that turns urgent also moves to the 10-minute target.
- If a text to a customer isn't delivered (a landline, a blocked number), the team is told to call instead.
- A teammate's text to the ENQOR number (their mobile is in Team) is saved as a team note on the lead their last
  alert was about, never as a new customer. They're told the customer hasn't seen it. STOP moves their alerts to email.
- Urgent words are editable in Settings → Urgent words, with a box to test a message against them.

## Quotes
- Each lead can have quotes with up to 3 priced options (e.g. Good / Better / Best), a valid-until date
  (default 30 days, set per quote) and a status: draft, sent, accepted, declined, expired. The business sends
  the quote itself as usual; ENQOR records it, tracks it and follows up. ENQOR does not send the quote
  document and cannot tell whether the customer opened it.
- "They said yes" books the lead at the chosen option's price. "They said no" records why (price, went with
  someone else, timing, not a fit, stopped responding, other) and can close the lead as lost.
- Sent quotes expire automatically on their date. A quote is flagged "Needs a nudge" when there's been no
  reply and no call or text from the team for 3 days (configurable).
- The Quotes page shows the value waiting on an answer, quotes needing a nudge, quotes expiring this week,
  quotes won in the last 30 days, and open quotes grouped by age.

## On call and escalation
- Settings → On call & escalation. A weekly on-call schedule (one person per day; each shift runs midday to
  midday). When it's on, it decides who gets urgent enquiries after hours and the "on call" escalation step;
  when it's off, each person's "On call" switch does.
- The escalation ladder: up to 4 steps. Step 1 fires when the response target is missed (15 business
  minutes by default, 10 real minutes for urgent leads); each later step N minutes after that. Each step tells
  whoever has the lead (everyone if nobody), everyone with alerts on, whoever is on call, owners and admins,
  or a named person. Default: whoever has it at the target, owners and admins 30 minutes later.
  It stops as soon as someone calls, texts, takes or updates the lead.
- Optional: replies nobody answers. If a customer writes back and nobody calls, texts or updates the lead
  within N minutes (default 30), the same ladder runs ("No answer yet: … replied N min ago").

## Customers
- Every enquiry is linked to a customer record (one per household), matched by the same phone OR email.
  A returning customer gets a new lead but the same customer, so their history (enquiries, quotes, booked
  jobs, lifetime value), equipment and notes stay together.

## Assignment
- Any teammate can assign a lead to someone on the team (or unassign it). The assignee gets a
  "you've been assigned" alert, and from then on the reminders and customer replies for that lead go to
  them instead of the whole team; escalations still go to owners/admins. Assigning does not stop the
  response clock: claiming ("I'll handle this lead") still does.
- Optional automatic assignment ("Share evenly", off by default): each new lead goes to the teammate in the
  rotation with the fewest open leads; after hours, urgent leads go to an on-call teammate in the rotation.
- Leads can be filtered to Everyone / Mine / Unassigned.

## Follow-up tasks
- Any lead can get dated follow-ups (Call back, Send quote, Check in, Site visit, Follow up) with an owner and
  a note. Quick times: in 1 hour, in 3 hours, tomorrow 9 AM, in 2 days, next Monday, or any date/time (in the
  business's time zone). The owner gets an alert when it falls due (unowned → whole team). Snooze moves it;
  ticking it completes it; booking or losing the lead closes open follow-ups.
- A Tasks page lists Overdue / Today / Coming up / Recently done (Mine or Everyone); the sidebar shows how
  many are due today or overdue.

## Visits (appointments)
- Any lead can have site visits booked: estimate, repair, installation or maintenance, with a day, an arrival
  window (8–10, 10–12, 12–2, 2–4, 4–6 or a custom time), a technician and a note.
- The technician gets an alert. If the customer gave SMS consent, they can get a confirmation text (sent outside
  quiet hours) and a reminder the day before (only when the visit is more than 12 hours away). Moving a visit
  sends a new confirmation; cancelled or moved visits never send stale texts.
- Booking a visit on a new lead marks it contacted. Losing a lead cancels its upcoming visits.
- A Schedule page lists visits by day, with past visits that still need an outcome (done / no one home /
  cancelled) at the top.

## Booking by text (2026-12-22, Settings → Booking by text, off by default)
- The missed-call text, and the open/closed text replies, gain "Reply BOOK to pick a visit time." when there's a free time.
  BOOK (or "can I schedule a visit") gets up to three open arrival windows, at most two on one day. A number books it,
  MORE shows other times, CHANGE moves a visit the customer booked. ENQOR then asks for a name and address if it has none.
- The business sets the days, arrival windows, visits per window, shortest notice, how far ahead, days off and an optional
  price line in its own words. Every scheduled visit counts, the team's too. **It can't see any other calendar**, so the
  business sets aside times. Two customers can't take the last place.
- The visit is on the Schedule, the lead becomes Booked (Qualified for a quote visit), the callback clock stops and the team
  gets one alert with the address. Urgent leads keep their 10-minute clock. The team can move or cancel it as usual.
- Someone who describes a repair, replacement or tune-up gets the times once, and the team still gets the message. No heat
  and no cooling go to a person first. Gas or carbon monoxide gets the safety line and never a booking.
- Fixed words, no AI: anything else goes to a person. No cost beyond the texts (a list of times is usually two text segments).
- Picking a time agrees to texts about that visit only (day-before reminder). It doesn't count as consent to follow-ups.
- Not covered: writing the visit into Jobber, Housecall Pro or Google Calendar (webhooks get "appointment booked").

## Questions by text (2026-12-26, Settings → Questions by text, off by default)
- When a missed caller (or someone who texts first) writes back, ENQOR asks for what's missing, one text at a time: what's
  wrong, the address, the name. It skips what the message or their customer record already says. Fixed words, no AI, no cost
  beyond the texts (usually two or three out).
- The answers go on the lead and the customer record, and the team gets one alert with all of them: when they're in, or 5
  minutes after the customer goes quiet. The callback clock from the missed call keeps running.
- No heat and no cooling alert the team at once, and only the address is asked for. Gas or carbon monoxide gets the safety
  line and no questions.
- A person takes over when the customer asks for one, asks a question, or a teammate texts, calls or takes the lead. "How
  much do you charge?", "call me" and "wrong number" as a first reply get no questions. An address it can't read is asked for
  once more. An answer counts for 24 hours.
- With Booking by text on, a clear job is offered times first, as before, and the last text here says "Reply BOOK".
- Not covered: the answers aren't sent on to Jobber or Housecall Pro (new leads go there 2 minutes after the call), and the
  questions are in English only.

## Review requests (2026-12-22, Settings → Reviews, off by default)
- When a visit is marked done, one message with the business's own review link, 3 hours later by default, outside quiet
  hours and never on a Sunday. By text with consent, otherwise by email, otherwise not at all. At most once per customer in
  180 days. Not after estimate visits, or visits that ended over 14 days ago. A booked lead also has "Ask for a review now".
- Everyone gets the same words: no "were you happy?" step and no reward (Google bars both). ENQOR doesn't read reviews.

## Text us button (2026-12-22, Settings → Enquiry sources)
- One line of code puts a "Text us" button on the business's website. It opens a short form (message, name, mobile, the
  same unticked consent box), and the lead and text reply work as for the hosted form. It sets no cookies.

## Texts and forms
- Inbound texts and website-form enquiries create leads. Each business has a hosted enquiry page
  (`/f/{key}`) and a JSON endpoint (`/api/enquiries`) its existing website form can post to.
- Form leads can tick SMS consent (consent text, time and source are stored).
- Acknowledgement: text (if consented or they texted) and/or email, chosen by open/closed/urgent.
- When a customer replies to an open lead, the reply is forwarded to the team, automatic follow-ups are
  cancelled and automation pauses ("a person should take it from here").
- NOTE: a reply does not re-run urgency detection. Urgency is decided when the lead is created.

## Urgent sorting
- Urgent if the message contains any emergency keyword OR the job is no heat / no cooling. Keywords match whole
  words and phrases only ("no ac" does not match "no access"), and a keyword directly negated ("not an emergency",
  "not urgent", "non-emergency") does not count. "Furnace out" / "AC is out" count as no heat / no cooling.
- Default keywords: no heat, no cool, no ac, not cooling, not heating, gas smell, smell gas, carbon
  monoxide, co alarm, no hot water, emergency. Editable per business.
- Urgent leads: callback target **10 real minutes, any hour**; acknowledgement includes the gas safety line
  ("If you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility.").
- Any text that mentions gas or carbon monoxide gets the safety line straight away, at most once in 24 hours, for
  every business. An email reply to such an enquiry starts with the same advice. Off while texting isn't approved
  or the emergency stop is on (texts only).
- Job type guessed from words: No heat, No cooling, Repair, New system/replacement, Maintenance, Other.

## Callback clock and alerts
- Normal leads: callback target **15 business minutes** (counted only during open hours). Configurable.
- Default hours: Mon–Fri 8:00–17:00, Sat 9:00–13:00, Sun closed. Configurable per day, split shifts.
- Missed target → team reminder ("Not contacted yet (15 min): …"). **30 minutes** later → escalation.
- "Claim" (I'll handle this lead) hands the lead to one person and stops reminders for everyone else.
- Logging a call, texting from the lead, or changing status cancels pending checks/follow-ups.

## Follow-ups
- New-lead sequence: one follow-up text **24 hours** later if nobody has reached them (only with SMS consent).
- Someone who only called hasn't given consent, so their follow-up and quote texts are skipped (emails still go).
  When they tell the team texts are OK, "They said texts are OK" on the lead records it with who and when, and the
  texts still to come go out. It can't override an opt-out, and it's cleared if the phone number changes.
- Quote sequence (on by default for new businesses): text at 24 h, email at 72 h, text at 7 days after a
  quote is marked sent. It stops when the customer replies, says yes or no, the quote expires, a revised
  quote goes out, or they text STOP.
- Quiet hours **8 PM – 8 AM** (configurable): follow-ups wait. No follow-ups on **Sundays**. At most
  **1 automatic follow-up text per day** per lead. Instant replies to someone who just contacted you are
  allowed even in the evening.
- STOP (and plain-language "please stop", "no more texts", "don't text me", "remove me", "unsubscribe"…) opts the customer out at once;
  they get one confirmation. START resubscribes.

## Controls
- Emergency stop: one switch pauses all automatic customer messages for the business; staff alerts keep
  working; nothing is lost (held jobs resume).
- Per-lead automation pause/resume.
- Templates for every message are editable. Team roles: owner, admin, staff. Multiple businesses per account.
- What staff can do is set per business (Settings → What staff can do). Owners and admins can always do
  everything. Staff can be limited to their own leads (plus new leads nobody has taken), kept out of Reports
  and money totals, stopped from marking leads booked or lost, from editing customer records, and from
  deleting leads (off by default). Takes effect straight away.
- Demo mode: texts/emails are logged on the lead instead of sent.

## CRM (R-4, Integrations → CRM)
- Direct: Housecall Pro (the business pastes its API key; Housecall Pro gives API keys on its MAX plan) and
  Jobber (Connect with Jobber sign-in). Each new lead is sent 2 minutes after it arrives as a customer + lead
  (Housecall Pro) or client + request (Jobber), with phone, email, service, urgency, address, message, the
  voicemail transcript if there is one, and a link back to ENQOR. Sent once; repeat callers reuse the same CRM
  customer. The lead's history shows "Sent to the CRM". A failed send retries or raises an alert.
- Anything else: signed outgoing webhooks (Zapier, Make, own systems), events for new leads, status changes,
  voicemails and more.
- Only new leads are sent; later changes (booked, lost) are not written back to the CRM.

## Reports
- 7 / 30 / 90-day ranges. Enquiries, booked (count and value), recovered by follow-up (value), lost,
  median first reply, median time to first person, automatic messages sent, missed calls (and how many
  were called back or replied), enquiries by source with booked rate, reasons for lost leads.

- Reports also show: enquiries week by week for the last 12 weeks; quote win rate, value won, value waiting
  on an answer, quote outcomes, which option customers pick, and why they said no; a "By teammate" table
  (leads, median time to reach, calls and texts, quotes sent, booked, follow-ups done and overdue); and a
  return card comparing recovered value with what the business says it pays for ENQOR (entered by an owner).
- A weekly email goes to owners and admins (with email alerts on) every Monday morning with last week's
  numbers, including visits customers booked by text and review requests sent. It can be turned off on the Reports page.
## Safety and data
- Change history (Settings → Change history, owners and admins only): who changed settings, the team or
  customer records, and which leads were deleted, with before → after values. Entries can't be edited or
  removed in the app.
- Deleting a lead removes it with its messages, notes, visits and quotes. If it was the customer's only enquiry, their
  customer record and number go too. A number that opted out always stays on the opt-out list. Not covered: copies
  already sent to a CRM, recordings in the business's Twilio account, and the name in the change history.
- Invitations are limited: 20 a day per business, 30 per person, 3 to one address.
- API keys (Integrations page, owners and admins): a server can send enquiries with a key instead of the
  form key. Keys are shown once, stored hashed, and can be revoked at once.
- Unexpected errors are recorded and the people running ENQOR are alerted; a health check reports
  whether the database and the job runner are working.
- Twilio webhook signatures are verified (in live mode). Row-level security in Postgres isolates each
  business's data. Consent text and timestamp are stored per lead. Every message and event is logged
  on the lead's history.

## Not facts (do not claim)
- AI call answering. The code exists but is switched off and has never taken a real call (docs/AI-ANSWERING.md).
- No customer names, logos, testimonials, ratings, uptime, user counts, revenue figures.
- No integrations beyond: Twilio (calls/texts), email sending, website forms via the hosted page or API,
  Housecall Pro, Jobber, and outgoing webhooks (Zapier/Make). No ServiceTitan or other CRMs.
- Pricing is not decided: any prices are SAMPLES and must be labelled as such in the report to the owner.
