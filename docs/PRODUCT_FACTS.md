# ENQOR product facts (verified against the code, 2026-12-02)

Use only these on marketing pages. Source files: `src/lib/settings.ts`, `src/lib/workflows/engine.ts`,
`src/lib/workflows/runner.ts`, `src/lib/workflows/rules.ts`, `src/app/api/**`.

## What it is
Lead capture and follow-up for heating and cooling (HVAC) companies. Every enquiry (missed call, text,
website form, manual entry) becomes a lead with a reply already sent, the team alerted, and a callback
clock running. Runs in the browser (desktop and phone). Sign-in is by email and password, or an emailed link.

## The offer and the setup (2026-12-22)
- Three plans, set up for the client (2026-12-30): Starter $199, Growth $299, Pro $499 a month for one location. $149 for each extra location
  on Growth and Pro. A year at once costs 10 months. Calls and texts included, no setup fee, US only.
- Limits: 75, 200 and 400 missed calls a month, and 3 people on Starter. Features follow the plan set in the operator console (/ops → business → Plan; `src/lib/plan-gates.ts`). No plan set = every feature on. Call limits are not enforced.
  All wording and numbers come from `src/lib/offer.ts`.
- Refund promise: at least 10 calls from mobiles missed in the first 30 days of texting and no caller replies = the
  first month back. The CRM page counts both (`src/lib/onboarding/guarantee.ts`). The public policy is /refunds.
- Support: 24/7, a person replies within one hour. That's a promise people keep, not software.
- The client pays, fills in one form (about 5 minutes) and turns on forwarding (about 1 minute). They keep their number.
- Nothing is bought before the operator marks the first payment as received.
- With `PHONE_ACCOUNTS=managed` ENQOR opens the phone account, gets the number and registers texting by itself. Until
  then the operator does it with the client on a call, in the client's own Twilio account. `CLIENT_HOLDS_PHONE_ACCOUNT`
  in `src/lib/offer.ts` makes every page mention that call. Don't say "you never see Twilio" while it's true.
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
- **Blocked callers (2026-12-29):** "Block this caller" on a lead (More menu) closes that number's open leads as spam. From then on its
  calls are refused without ringing and its texts make no lead, alert or answer; win-back and tune-up texts skip it. Someone with a booked
  job or a visit coming up can't be blocked from the lead. Settings → Calls → Blocked callers lists, adds and unblocks numbers, and shows calls stopped
  in the last 30 days: "Make it a lead" unblocks the number and adds the call. STOP is still recorded, and a text about gas or carbon monoxide gets through.
- **Press a key (off by default, Settings → Calls):** callers with no lead or customer record, and hidden numbers, hear "To continue, press any key
  on your phone" twice (about 15 seconds). A key lets the call go on as usual. Silence ends it and lists it under stopped calls. Hanging up counts as
  a missed call: the text and alert follow in about 5 minutes. It stops recorded calls, not people selling by phone.
- Not covered: automatic lists of known spam numbers (a paid lookup), and enquiries from the website form, booking page or email.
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
  (default 30 days, set per quote) and a status: draft, sent, accepted, declined, expired.
- Quote page (2026-12-29): the team texts or emails a private link from the lead, and the customer reads the quote (options, exact
  prices, a details text of up to 2,000 characters), picks an option, types their name and accepts, or says no with a reason. A yes books
  the lead at that price; a no leaves the lead open for the team. Either way the team gets an alert. The lead shows when it was first opened.
- Anyone with the link can answer it. Only the last quote sent on a lead can be accepted, and not after its valid-until date. Every
  option needs a price before ENQOR sends it. 60 tries an hour per visitor. "Preview" shows the team the page without counting.
- A business can still send quotes its own way and press "Mark as sent"; ENQOR then tracks it and follows up.
- Not covered: attached files, a drawn signature, deposits or payment, tax lines, picking an install date online, or quotes made in other tools.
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

- **Import (2026-12-28, Customers → Import customers; owners and admins):** past customers from a CSV file, up to 20,000 at a time,
  with a preview and editable column matching. Excel files must be saved as CSV first. Someone already in ENQOR (same phone or email)
  only gets missing details filled in; nothing is overwritten. An import can be undone, except for customers who got in touch or were
  edited since. **Importing contacts nobody.** A yes/no column for marketing texts is stored only when the person importing confirms it.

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
- On the day of a visit, "On my way" on the Schedule or the lead texts the customer who is coming and roughly when (10, 20, 30, 45
  or 60 minutes, or no time). A person sends it, so it goes straight away; tapping again sends an updated time. ENQOR doesn't
  track the technician's location. Needs texting switched on, and isn't shown for someone who opted out. For the next 3 hours the
  customer's replies also alert that technician.
- Booking a visit on a new lead marks it contacted. Losing a lead cancels its upcoming visits.
- A Schedule page lists visits by day, with past visits that still need an outcome (done / no one home /
  cancelled) at the top.

## Booking by text (2026-12-22, Settings → Booking, off by default)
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

## Online booking page (2026-12-29, Settings → Booking, off by default)
- A page with the business's open times (`/f/{key}/book`). Customers pick a day and window, then give name, mobile and address. The
  hosted form and the "Text us" button link to it. Same times and limits as booking by text, so the two can't sell one place twice.
- The visit is on the Schedule, the lead becomes Booked (Qualified for a quote visit) and the team gets one alert. No heat and no
  cooling can book too, are told to call for help today, and keep the 10-minute callback clock.
- Confirmation and reminder texts only with the box ticked. Without it, a confirmation by email when they gave one. The page always shows the time.
- Gas or carbon monoxide gets the safety advice and no visit. A number that already has a visit is passed to the team.
- At most 8 tries an hour per visitor and 20 bookings an hour per business.
- Not covered: changing or cancelling online (they call), choosing a technician, deposits, or other calendars.

## Review requests (2026-12-22, Settings → Reviews, off by default)
- When a visit is marked done, one message with the business's own review link, 3 hours later by default, outside quiet
  hours and never on a Sunday. By text with consent, otherwise by email, otherwise not at all. At most once per customer in
  180 days. Not after estimate visits, or visits that ended over 14 days ago. A booked lead also has "Ask for a review now".
- Everyone gets the same words: no "were you happy?" step and no reward (Google bars both). ENQOR doesn't read reviews.

## Text us button (2026-12-22, Settings → Enquiry sources)
- One line of code puts a "Text us" button on the business's website. It opens a short form (message, name, mobile, the
  same unticked consent box), and the lead and text reply work as for the hosted form. It sets no cookies.

## Ad tracking (2026-12-28, Integrations → Ad tracking)
- A business can give each ad its own phone number, picked from its own Twilio account (ENQOR doesn't buy numbers). Calls and texts
  to it work like the main number: they ring the office (or, for a business that forwards its own number to ENQOR, the mobile set for
  returned calls), missed ones are texted back, and texts are answered from the main number.
- Enquiry-form links can carry campaign tags (utm_source, utm_medium, utm_campaign). Clicks from Google, Microsoft and Facebook ads
  are recognised by the ID those sites add. The Text us button passes on the tags of the page a visitor landed on, kept for that tab only.
- Each lead shows the first ad known for it. Someone who rang an ad number in the last 30 days and is added by hand counts for that ad.
- Reports shows calls, leads, booked jobs and value per ad, and the ad cost per booked job when a monthly cost is entered.
  **Not covered:** reading spend from Google or Facebook, sending conversions back to them, or a different number per website visitor.

## Lead emails (2026-12-28, Integrations → Lead emails)
- Each business gets a private email address. New-lead emails from Google Local Services, Angi / HomeAdvisor, Thumbtack, Yelp and
  Facebook that are forwarded to it become leads with that site as the source. Emails from other senders become a lead only when they
  name a phone number or email for the customer.
- It reads the email, nothing else: **no direct connection to these sites**, and ENQOR can't answer inside them. When the email has the
  site's reply button, the lead page links to it. Details the site leaves out of its email (often the phone number) aren't there.
- Anything that doesn't look like a lead (invoices, reviews, tips) is set aside on the same page for 30 days, with a button to add it.
- **Texting these customers automatically is off** until an owner or admin turns it on and confirms the customers agreed to texts.
  The team is alerted either way. A customer email address in the lead gets the usual email acknowledgement.
- The sites don't publish their email layouts, so reading goes by labels. **Not yet checked against real emails from these sites.**

## Win-back texts (2026-12-28, Customers → Win-back texts)
- An owner or admin writes one text to past customers: everyone who agreed, or those not served for 6, 12 or 24 months. Nothing goes
  out until they start it, and they must confirm their Twilio registration covers marketing texts.
- **Only customers with a recorded yes to marketing texts**, from an import or written down on the customer's page with how they agreed.
  Left out: anyone who opted out, was in touch or served in the last 30 days, has a visit booked, or had a win-back text in the last
  30 days. Checked again just before each text. The consent each text relied on is kept with it.
- 25, 50, 100 or 200 a day, during opening hours, never before 9 am, after 8 pm or on a Sunday. One campaign at a time, with Pause and Stop.
- Every text names the business and ends with "Reply STOP to opt out". STOP also removes their yes to marketing texts.
- A reply becomes a lead that shows the text it answers. "No thanks" is counted and creates no lead.
- Results: sent, replied, said no, opted out, and jobs booked within 30 days of the text, with their value.
- ENQOR pauses a campaign by itself when texts stop getting through. **Not covered:** emails, a series of texts, or links to a booking page.
  **Not yet sent through a real Twilio number.**

## Maintenance plans (2026-12-29, Customers → Maintenance plans)
- Record who is on a plan: name, price per year or month, tune-ups a year, next tune-up, renewal date. One plan per customer.
- The page shows how many are on a plan, what the plans are worth a year, whose tune-up is due and not booked, and which renew within 30 days.
- **One reminder per tune-up** (off by default), 7, 14 or 30 days before, in opening hours, never before 9 am, after 8 pm or on a Sunday.
  By text only with a recorded yes to texts about the plan and no STOP; otherwise by email; otherwise the page says to call.
  Not sent when the visit is booked, the customer was in touch in the last 7 days, the plan ran out, or the date is over 60 days past.
- A reply to the text becomes a lead that shows the reminder it answers. "Not now" is noted on the plan and creates no lead.
- "Book visit" opens a lead for the team without messaging the customer. Marking a Maintenance visit done moves the plan to its next tune-up.
- "Renewed" adds a year. Customers on a plan are left out of win-back texts.
- **Not covered:** taking payments, telling customers their plan is about to renew, or importing a list of plans. **Not yet sent through a real Twilio number.**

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

## Inbox
- One list of every conversation from the last 30 days: missed calls, voicemails, texts, emails and form enquiries. "Needs a
  reply" shows people who got in touch after the last thing your team did, longest wait first. Automatic replies don't count as an answer.
- Texting back, logging a call, booking a visit, sending a quote or changing the status takes someone off it, and so does
  "No reply needed". New messages appear by themselves within about 20 seconds.
- Staff limited to their own leads only see those and unassigned ones.

## Photos by text
- Customers can text photos (or a short video) to the business number: the unit, its label, an error code. They show on the
  lead inside the conversation, next to what was written. A photo with no words still makes a lead and alerts the team.
- "Ask for a photo" on a lead writes the request for you; nothing is sent until you press Send.
- A teammate who answers an alert text with a photo adds it to that lead. Customers don't see it.
- Photos stay in the business's own Twilio account; only teammates who may see the lead can open them. Works on its own, no
  setting. Twilio charges the business for each picture message it receives. ENQOR can't send photos.

## Phone alerts and the app
- ENQOR installs on a phone or computer like an app (Add to Home Screen, or "Install the app" in Settings → Team).
- Each person can turn on alerts per device in Settings → Team and alerts. Everything the team is alerted about by text or
  email then also shows on that device's lock screen, even when ENQOR is closed; tapping it opens the lead. Free, on top
  of texts and emails, and off until someone turns it on. Works while texting is still waiting for approval.
- iPhone and iPad need iOS 16.4 or later and ENQOR added to the Home Screen first. Signing out turns alerts off on that device.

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
  already sent to a CRM, recordings and photos in the business's Twilio account, and the name in the change history.
- Setting up a business takes six steps (you, company, hours, phones, team, a preview of the missed-call text). Only a name,
  company name and time zone are required; the rest can be skipped and shows as "Finish setup" on the Leads page.
- Everyone invited has to press Join; nobody is put on a team without agreeing. They can start their own company instead.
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
