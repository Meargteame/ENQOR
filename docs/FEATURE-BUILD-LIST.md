# Missing features and build order

Researched 28 December 2026 from competitors' own websites, and checked against `docs/PRODUCT_FACTS.md` and the code. Prices and older notes are in `docs/COMPETITORS.md`.

**Read as:** a feature is listed for a competitor only if that company's own page mentions it. A feature that isn't listed may still exist. DialBack's page blocked our visit, Podium shows no prices, and ServiceTitan's page wasn't opened.

## What ENQOR already has

Missed-call text-back, voicemail with transcript, urgent sorting, callback clock and escalation, on-call schedule, follow-up sequences, quote tracking and nudges, booking by text, questions by text, review requests, "Text us" website button, tasks, visits, customer records, reports with recovered value, weekly email, team roles, several locations, Jobber and Housecall Pro push, webhooks and API keys.

This already covers most of what HVAC CallCapture ($199 to $597 a month plus setup) and NoMissLeads' first plan ($297 a month) list, except a mobile app.

## What's missing

### Phase 1: we can build it now, with no outside approval

| # | Feature | Who lists it | Why it matters |
|---|---|---|---|
| 1 | Phone alerts and an installable app | Rosie, Sameday, NoMissLeads | Until carriers approve texting, a team only gets email alerts |
| 2 | Photos by text | Not seen on the pages read | Customers send photos of the unit or error code. ENQOR drops them today |
| 3 | One inbox for all conversations | LeadTruffle, Podium, Broadly, NoMissLeads | Today a conversation is only visible inside its lead |
| 4 | "On my way" text | Housecall Pro, Avoca (ETA texts) | One tap for the technician |
| 5 | Lead source tracking: a number per ad, plus website campaign tags | CallRail, Housecall Pro, LeadTruffle, Avoca | Shows which ads bring booked jobs |
| 6 | Leads from Google Local Services, Angi, Thumbtack, Yelp and Facebook | Hatch, LeadTruffle, Avoca, Sameday | Start by reading the emails these sites send. Direct connections need their approval |
| 7 | Customer import from a CSV file | Needed for 8 and 9 | Past customers live in another tool |
| 8 | Win-back campaigns to past customers | Hatch, Podium, Broadly, Sameday, NoMissLeads | Brings in work without ad spend. Only to people with recorded consent |
| 9 | Maintenance plans and tune-up reminders | Avoca, NoMissLeads | Repeat income for the HVAC company |
| 10 | Online booking page | Housecall Pro, Broadly, NoMissLeads | Uses the times already set for booking by text |
| 11 | Quote page the customer can open and accept | Housecall Pro (customer portal) | ENQOR tracks quotes but doesn't send them |
| 12 | Spanish messages | Rosie | Texts are in English only today. Postponed 2026-12-29 until a customer asks: a Spanish speaker must check the wording, the gas line above all |
| 13 | Spam caller blocking | Rosie | Keeps junk calls out of the lead list |
| 14 | Calendar feed for visits | Sameday, Rosie, Avoca (calendars) | Visits appear in the phone's own calendar |

### Phase 2: needs an outside account or approval

| # | Feature | Who lists it | What we need |
|---|---|---|---|
| 15 | Phone setup done inside ENQOR, with texting registration | Not compared. See GAPS items 3 and 11 | A Twilio partner setup, and a decision on who pays the fees |
| 16 | Two-way Google Calendar | Avoca | A Google app review |
| 17 | Send booked and lost results back to Jobber and Housecall Pro | LeadTruffle, Avoca, Sameday list CRM sync | Test accounts for both |
| 18 | ServiceTitan connection | Hatch, LeadTruffle, Avoca, Sameday | ServiceTitan's approval |
| 19 | Payments and deposits by text | Podium, Housecall Pro | A payment provider that works for an Ethiopian founder and US customers |

### Phase 3: costs money for every use

| # | Feature | Who lists it | What we need |
|---|---|---|---|
| 20 | AI answers calls and books | Hatch, Rosie, Goodcall, Sameday, Avoca, Jobber, Housecall Pro, Broadly | Already built and switched off. Needs a paid AI account and real test calls |
| 21 | AI text conversations | Hatch, LeadTruffle, Podium, Jobber | A paid AI account |
| 22 | AI-drafted replies for the team | Sameday | A paid AI account |
| 23 | Recording, transcripts and scoring of answered calls | CallRail, Sameday, Avoca | A paid AI account and a legal check, because some states need everyone's consent |

### Recommended to skip

Local SEO and listings, social media posting, website building, GPS tracking, direct mail, card readers, and a full office phone system. These are separate products, and none of them helps recover a missed job.

## Build order

1, 2, 3, 4 first: the team and the customer notice them every day. Then 5 and 6 (more leads in), 7 to 9 (repeat work), and 10 to 14. Phase 2 and 3 start when a paying customer asks, except 15, which removes the hardest part of setup.

Each feature is finished only when it has tests, works on a phone, is off by default if it texts customers, and is described in `PRODUCT_FACTS.md`.

## Sources

- Hatch: https://www.usehatchapp.com
- Podium: https://www.podium.com/pricing, https://www.podium.com/ai-employee
- Rosie: https://heyrosie.com/pricing
- Goodcall: https://www.goodcall.com/pricing
- Sameday: https://sameday.ai/
- LeadTruffle: https://www.leadtruffle.co
- Jobber: https://www.getjobber.com/features/ai-receptionist/
- Broadly: https://broadly.com
- Avoca: https://www.avoca.ai
- Housecall Pro: https://www.housecallpro.com/features/
- NoMissLeads: https://nomissleads.com
- HVAC CallCapture: https://hvaccallcapture.com
- CallRail: https://www.callrail.com/pricing
- Twilio registration: https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/onboarding-isv
