# ENQOR gaps: one by one

Created 2026-12-21. Work through it **top to bottom, one item at a time**. Don't start the next item until the current one has a decision written under it.

For each item: **Status** (open / deciding / decided / done / dropped), **Decision** (what we do and why), **Notes**.

Evidence so far: competitor scan in `docs/COMPETITORS.md`. **No US HVAC owner has been asked anything yet.** Item 0 comes first because every later decision depends on it.

---

## 0. Is the problem real? (talk to owners before building more)

Ask about 10–50 US HVAC owners these three questions, with no pitch:
1. "How many calls do you miss in a busy week, and what happens to those callers?"
2. "What do you use today when you can't pick up (voicemail, an answering service, your spouse, an AI)?"
3. "If every missed caller got a text from you within seconds, what would that be worth to you a month?" (no price named)

- **Status:** deciding (interviews running)
- **Decision:** Ask before building. Target: 50 emails, at least 10 answers. Then decide what to build.
- **Notes:** 2026-12-21: "Problem interview (no pitch)" template added to the CRM. It's the default for new companies. Log each answer with "They replied" and paste the answer as a note.

---

## Missing compared with competitors (most important first)

### 1. AI answering live calls and booking the job
Who has it: Rosie (from $49), Goodcall (from $79), Sameday, Smith.ai, Broadly, Jobber Receptionist.
- **Status:** built (2026-12-22), switched off for everyone, never used on a real call
- **Decision:** switch it on once clients are paying. Turns over ordinary Twilio webhooks, no new package or server.
- **Notes:** docs/AI-ANSWERING.md has the cost per call, the rules and the checklist before the first switch-on.

### 2. AI texting conversations that qualify the caller and book them
Who has it: LeadTruffle, DialBack. (Our R-5, deferred: needs an AI API key.)
- **Status:** partly built (2026-12-26), off by default
- **Decision:** ask for the problem, address and name in fixed words first (Settings → Questions by text). No AI and no running cost.
- **Notes:** still missing: free conversation, which needs an AI account.

### 3. Phone setup we run for them (no Twilio for the owner)
Every done-for-you competitor runs the phone side: the owner never sees Twilio or does the texting approval (A2P) paperwork. Today ENQOR makes the owner create their own Twilio account.
- **Status:** built (2026-12-22), switched off
- **Decision:** one form inside ENQOR opens the account, gets the number and registers texting, after the first payment.
- **Notes:** needs a company Twilio accepts and its approval first (docs/ONBOARDING.md). Until then the account is opened with the client on one call.

### 4. Online booking into their calendar or job software
- **Status:** partly built (2026-12-22)
- **Decision:** customers book by text into ENQOR's own Schedule, from times the business sets aside. Fixed words, no AI and no running cost.
- **Notes:** still missing: writing the visit into Google Calendar, Jobber or Housecall Pro.

### 5. Automatic review requests after each job
Who has it: Podium, Broadly, NoMissLeads.
- **Status:** built (2026-12-22), off by default
- **Decision:** one request to every customer after a visit is marked done, with the business's own link.
- **Notes:** the link must be in the business's texting registration (docs/a2p-registration.md).

### 6. Push alerts on the owner's phone (mobile app or installable web app)
- **Status:** open
- **Decision:**
- **Notes:**

### 7. A chat box on their website
Who has it: Podium, Broadly, Media Pillars.
- **Status:** built as a "Text us" button (2026-12-22)
- **Decision:** the visitor leaves a number and the conversation goes on by text. No live chat, so nobody has to sit and watch it.
- **Notes:**

### 8. ServiceTitan connection
The bigger HVAC shops use it. We already connect Jobber and Housecall Pro.
- **Status:** open
- **Decision:**
- **Notes:**

### 9. Win-back texts to past customers
Who has it: NoMissLeads.
- **Status:** open
- **Decision:**
- **Notes:**

### 10. Call tracking: which ad brought each call
Who has it: CallRail.
- **Status:** open
- **Decision:**
- **Notes:**

---

## What makes ENQOR hard to use today

### 11. Owners create Twilio themselves, then wait 1–3 weeks for texting approval
Linked to item 3.
- **Status:** open
- **Decision:**
- **Notes:**

### 12. Forwarding missed calls needs a carrier code dialled on their phone
- **Status:** open
- **Decision:**
- **Notes:**

### 13. The app is web-only, with no phone app
Linked to item 6.
- **Status:** open
- **Decision:**
- **Notes:**

### 14. Pricing isn't decided yet
Proposal on file: free pilot → $99/mo early price → $149/mo per location. Competitors cluster at $197–$397/mo.
- **Status:** done
- **Decision:** 2027-01-01: three plans, Starter ### 14. Pricing isn't decided yet
Proposal on file: free pilot → $99/mo early price → $149/mo per location. Competitors cluster at $197–$397/mo.
99, Growth $299, Pro $499 a month (values in `src/lib/offer.ts`).
- **Notes:** the interview email names no price. Plans are not enforced in the app yet.
