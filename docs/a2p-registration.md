# A2P 10DLC registration: what to paste into Twilio

> **Who registers:** the HVAC business, in **its own Twilio account**, under **its own legal name and EIN** (decision of 2026-12-18; see `docs/BACKLOG.md`). ENQOR is the software that sends the texts for them. Carriers approve a real local business sending texts about its own customers' requests more readily than a software company registering on behalf of others.
>
> **Before you submit**, fix the three blockers in "Is our consent flow strong enough?" below. Submitting with a weak opt-in, or with legal pages that still show `[PLACEHOLDERS]`, is the most common way to get rejected and lose the $15 vetting fee.

Fill in every `[BRACKETED]` value. Where these say **[BUSINESS]**, use the business's name **exactly** as on its EIN letter (IRS CP 575 / 147C).

---

## 1. Where it is in Twilio

Twilio Console → **Messaging → Regulatory Compliance → Onboarding** (or type "A2P" in "Jump to…"). The account must be **upgraded (paid)**: trial accounts can't register.

Three stages:
1. **Customer Profile** (about the business), free
2. **Brand**: choose **Low-Volume Standard** ($4.50 one-time). Fine up to about 2,000 texts a day, far more than one HVAC shop sends. (Standard, at $46, is for high volume.)
3. **Campaign** (what you text and why): $15 one-time vetting, then about $1.50–$10 a month

Then add the phone number to the campaign's **Messaging Service**.

---

## 2. Brand / Customer Profile fields

| Field | What to enter |
|---|---|
| Business legal name | [BUSINESS], exactly as on the EIN letter |
| Business type | Sole proprietorship / Partnership / LLC / Corporation (as registered) |
| Company type | Private |
| Business industry | Construction (closest match for HVAC; pick "Home services" if Twilio offers it) |
| Business registration ID type | USA: Employer Identification Number (EIN) |
| Business registration number | [EIN], 9 digits |
| Business regions of operation | USA and Canada (or just USA) |
| Website URL | [BUSINESS WEBSITE]. Must load, look like the same business, and link to a privacy policy (see section 6) |
| Social media profile | Optional: Google Business Profile or Facebook page link |
| Business address | [STREET, CITY, STATE, ZIP]. A physical address, no PO box, matching the EIN record |
| Authorised representative | Name, job title (e.g. Owner), **business email on the business's own domain if it has one**, mobile number |
| Business email for notifications | Where Twilio sends approval/rejection emails |

**No EIN?** A business without an EIN can only register as a **Sole Proprietor** brand: one phone number, lower limits, and a one-time code texted to the owner's mobile. That works for a one-number pilot, but a real EIN is better.

---

## 3. Campaign

### Use case
**Recommended: "Low Volume Mixed"** (sometimes shown as "Mixed"), with these sub-uses ticked:
- **Customer Care**: replies to missed calls and enquiries, follow-ups on the customer's own request
- **Account Notification**: appointment confirmations and reminders

Why mixed: ENQOR sends both conversational replies and appointment/quote updates. Registering only "Customer Care" and then sending appointment reminders can get the campaign flagged later. If the business will never use visit texts or quote follow-ups, plain **Customer Care** is fine.

### Campaign description (paste)
> [BUSINESS] is a heating and air-conditioning (HVAC) company. We text customers who contact us first: when someone calls our business line and we can't answer, we text them once to ask how we can help and when we'll call back; when someone texts our business number, we reply; and when someone submits a service request on our website and ticks the text-message consent box, we confirm the request, follow up about it, and send appointment confirmations and reminders for visits they book. Customers can reply to pick a visit time from a short list. After a finished visit we may send one message asking how it went, with a link to our own review page. All messages are about the customer's own service request. We never send marketing or promotional texts, never buy or share phone numbers, and every automated text to a customer includes "Reply STOP to opt out". We also send internal alerts to our own employees about new requests, with a link to the request in ENQOR, our lead follow-up software, which sends all of these messages.

### Sample messages (paste 3–5)
These are ENQOR's real templates, with example values filled in. Each names the business and includes opt-out wording.

1. Missed call:
   > Hi, this is [BUSINESS]. Sorry we missed your call! How can we help? Reply here or we'll call you back shortly. Reply STOP to opt out.
2. Web request confirmation:
   > Hi Maria, thanks for contacting [BUSINESS]. We've got your request and someone will call you shortly. Reply STOP to opt out.
3. Urgent request:
   > Hi Maria, [BUSINESS] here. We've flagged your request as urgent and our on-call team has been alerted. If you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility. Reply STOP to opt out.
4. Follow-up:
   > Hi Maria, [BUSINESS] here following up on your request. Still need help? Reply here and we'll get you booked in. Reply STOP to opt out.
5. Appointment confirmation:
   > Hi Maria, you're booked with [BUSINESS]: repair visit, Tue Dec 22, 10 AM–12 PM. Reply here if anything changes. Reply STOP to opt out.

If the business turns on **Booking by text** (Settings → Booking by text), swap sample 4 for:
   > [BUSINESS]: pick a visit time. 1) Tue, Dec 22, 8-10 AM 2) Tue, Dec 22, 10 AM-12 PM 3) Wed, Dec 23, 8-10 AM. Reply 1, 2 or 3 to book, or MORE for other times. We'll text you about the visit. Reply STOP to opt out.

If it turns on **Questions by text** (Settings → Questions by text), add this one. It only answers someone who has just texted, so the consent wording below already covers it:
   > [BUSINESS]: thanks, we've got that. What address is this for? Reply STOP to opt out.

If it turns on **Reviews**, add this one with its real link. A link a reviewer never saw is a common reason for filtering:
   > Hi Maria, thanks for choosing [BUSINESS]. How did we do? You can leave a review here: https://g.page/r/…/review Reply STOP to opt out.

**Win-back texts** (Customers → Win-back texts) are marketing. A registration for Customer Care and Account Notification doesn't cover them. Before the first campaign, register the **Marketing** use as well (as a sub-use of a Mixed campaign, or its own campaign), add this sample, and describe how customers agreed to *marketing* texts, because the consent wording below only covers their own request:
   > Hi Maria, [BUSINESS] here. It's time for your yearly tune-up. Reply YES and we'll call to book it. Reply STOP to opt out.

If it turns on **tune-up reminders** (Customers → Maintenance plans), add this one. It goes only to customers on a plan who agreed to texts about it, so describe that agreement too (for example a line on the plan's sign-up form):
   > Hi Maria, [BUSINESS] here. The tune-up on your maintenance plan is due. Reply YES and we'll call to book it. Reply STOP to opt out.

A business that is already approved and turns either on later should first check that its approved samples and description cover it. Twilio doesn't say which category review requests belong to, so ask Twilio support if unsure.

If the business will **text its quotes** (the "Text" choice when sending a quote), add:
   > Hi Maria, [BUSINESS] here. Your quote is ready. You can read it and accept it here: https://www.enqor.site/q/4f0c… Reply with any questions. Reply STOP to opt out.

If the form allows a sixth, add a team alert, so the link isn't a surprise:
   > New enquiry: Maria Lopez (No heat) via Website form. (512) 555-0142 https://www.enqor.site/leads/8f3c…

### Message contents (checkboxes)
- Embedded links: **Yes.** Automatic customer texts contain no links by default (a review request, if switched on, has the link to the business's own review page). A quote the team texts has the link to that customer's quote (`https://www.enqor.site/q/…`), and the alerts to the business's own team link to the request in ENQOR (`https://www.enqor.site/leads/…`) and go out from the same number. Declaring "No" and then sending links is a common reason for filtering.
- Embedded phone numbers: **No** (unless the business adds its number to a template)
- Age-gated content: **No**. Direct lending / loans: **No**

### How do end users consent? (opt-in description, paste)
> Customers always contact [BUSINESS] first; we never text anyone who hasn't.
> (1) Phone calls: when a customer calls our business number and we can't answer, the call ends with a recorded message: "[BUSINESS] will text you right away and call you back as soon as possible." We then send ONE text to the number that called, replying to their call. We send no further automated texts to callers unless they reply or opt in on our website form.
> (2) Texts: when a customer texts our business number, we reply to their message.
> (3) Website and online request form: the form at [FORM URL, e.g. https://www.enqor.site/f/xxxx or the business website's form] has an unticked, optional checkbox next to this statement: "I agree to receive text messages from [BUSINESS] about my request, including replies, appointment updates and follow-ups. Message frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out. Consent is not required to receive service. See our SMS Terms and Privacy Policy." We only send automated follow-ups and appointment texts to customers who ticked it. We store the exact consent wording, the time, and the page it was given on.
> (4) In person or on the phone: if a customer asks us to text them about their job, our staff record that request in ENQOR, which stores it as verbal consent with the time and the staff member who recorded it.
> (5) Booking by text: when a customer replies BOOK, the list of times we send says "We'll text you about the visit" (and "how it went" when review requests are on). Replying with a number books the visit, and we then text about that visit only. We store the wording and the time.
> Privacy Policy: https://www.enqor.site/privacy. SMS Terms: https://www.enqor.site/sms-terms

(The checkbox wording above is what the hosted form shows since fix A, 2026-12-18.)

### Keywords and messages
| Field | Paste |
|---|---|
| Opt-in keywords | START |
| Opt-in message | [BUSINESS]: you're subscribed to texts about your service request. Message frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out. |
| Opt-out keywords | STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT |
| Opt-out message | [BUSINESS]: you're unsubscribed and won't receive more texts. Reply START to resubscribe. |
| Help keywords | HELP, INFO |
| Help message | [BUSINESS]: for help with your service request call [BUSINESS PHONE] or email [BUSINESS EMAIL]. Msg & data rates may apply. Reply STOP to opt out. |

Also paste the opt-out and help messages into the Messaging Service → **Opt-Out Management** (Advanced Opt-Out), so Twilio answers STOP and HELP with exactly this text.

### Policy links (if the form asks)
- Privacy Policy URL: https://www.enqor.site/privacy
- Terms & Conditions URL: https://www.enqor.site/sms-terms

---

## 4. Is our consent flow strong enough? (honest answer)

**What's already good** (checked in the code):
- Missed callers get **one** text only. Every follow-up and appointment text is checked again at send time and **skipped unless the customer ticked the consent box** (`src/lib/workflows/runner.ts`, "no SMS consent on record").
- People who text in get replies, but no automated follow-ups without consent.
- The form checkbox is **unticked by default and optional**, and says consent isn't required for service. ENQOR stores the exact wording, the time and the page URL with each lead.
- Every automated customer text names the business and says "Reply STOP to opt out". STOP (and plain "stop texting me") opts the customer out at once; START resubscribes.
- Quiet hours, no Sundays (optional) and at most one automated follow-up per day.

**Weak spots that could get the campaign rejected, and the smallest fix for each:**

| # | Problem | Smallest fix | Who |
|---|---|---|---|
| A | ~~The form's consent text said "Up to 5 messages per request" and had no HELP line or policy links.~~ | **Done 2026-12-18:** the hosted form uses the section 3 wording, with links to `/sms-terms` and `/privacy`. | Done |
| B | ~~HELP wasn't handled: "HELP" became a junk lead.~~ | **Done 2026-12-18:** HELP / INFO no longer create leads. Twilio sends the help reply itself (by default, or with your wording once Advanced Opt-Out is on), so ENQOR doesn't reply on top of it. **Paste the help message into Advanced Opt-Out** so it names the business. | Done; paste the message |
| C | ~~Appointment texts didn't carry "Reply STOP to opt out".~~ | **Done 2026-12-18** in the default templates. A business that already edited its visit texts must add the line in **Settings → Messages**. | Done |
| D | The live **/privacy and /sms-terms pages still show `[COMPANY LEGAL NAME]`** and the other placeholders. Reviewers open these links. Placeholder text is an automatic rejection. | Send me the values (listed at the end of this file) and I'll fill them in. | You → me |
| E | **The business's own website.** Reviewers check that the brand's website exists, matches the business name, and has a privacy policy saying phone numbers and opt-in data aren't shared for marketing. | Add a "Privacy" link on the business website footer pointing to https://www.enqor.site/privacy, or paste the "Text messages: no selling, no sharing" section into its own privacy page. If the business has **no website**, use the hosted form page plus a Google Business Profile, and expect more questions. | Business |
| F | **If the business uses its own website form** (sending enquiries to ENQOR's API instead of the hosted form), its form must show the same unticked checkbox and wording, and send `sms_consent` and `consent_text`. ENQOR can't see their page. | Give their web person the wording in section 3. | Business |

**About missed-call texts:** texting someone back after they call you is widely accepted as customer-initiated conversation, and the call ends with a recorded notice that a text is coming. The risk is a reviewer reading "we text callers" as "we text people without consent". The description above heads that off by saying it's **one** reply text, with nothing more unless the customer replies or opts in. Don't describe missed-call texts as "marketing", "follow-up campaigns" or "lead nurturing" anywhere.

---

## 5. Common rejection reasons and how we avoid each

| Rejection reason | How we avoid it |
|---|---|
| Brand details don't match IRS records (name, EIN, address) | Copy name and address exactly from the EIN letter (CP 575 / 147C). No abbreviations, no "dba" unless registered that way. |
| Website missing, not working, or doesn't match the brand | Use the business's own live website (or Google Business Profile). Same name as the brand. Privacy link in the footer (blocker E). |
| No privacy policy, or it doesn't say numbers/opt-in data aren't shared | https://www.enqor.site/privacy says it in so many words ("Mobile numbers and text-message opt-in data and consent are not shared with, sold to, or rented to third parties…"). Fill the placeholders first (blocker D). |
| Opt-in description vague or missing ("customers opt in") | Section 3 describes all three paths exactly, with the checkbox wording and the form URL. |
| Consent checkbox pre-ticked or required | Ours is unticked and optional, and the text says consent isn't required for service. |
| Sample messages don't include the brand name or opt-out wording | All 5 samples start with the business name and end with "Reply STOP to opt out." |
| Samples don't match the use case / description | Samples are the real templates, the use case covers replies plus appointments, and the description mentions every type. |
| Consent text and SMS Terms disagree (frequency, rates, HELP) | Fix A makes the form say "Message frequency varies… Msg & data rates may apply. Reply HELP for help, STOP to opt out", the same as the SMS Terms. |
| HELP keyword doesn't return a help message | Fix B, plus the HELP message in Advanced Opt-Out. |
| Marketing content in a non-marketing campaign | No promotions, discounts or links. Quote follow-ups only refer to the customer's own quote. Don't add sales texts to templates later without re-registering. |
| Description of "lead generation" / buying or sharing leads | Never use those words. ENQOR only texts people who contacted this business. |
| Sole proprietor registered as a Standard brand (or vice versa) | Register with an EIN as Low-Volume Standard. Without an EIN, as Sole Proprietor. |

If rejected, Twilio shows a reason code. Fix exactly that and resubmit; resubmitting a campaign is cheaper than starting over.

---

## 6. Links

- Privacy Policy: https://www.enqor.site/privacy
- SMS Terms: https://www.enqor.site/sms-terms
- Terms of Service: https://www.enqor.site/terms
- Hosted request form: `https://www.enqor.site/f/<business form key>` (shown in ENQOR **Settings**)

**Placeholders still to fill on the legal pages** (send these to me): company legal name, support email, business address, effective date, governing-law state, and how many days data is kept after an account closes.
