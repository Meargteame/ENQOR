> **DRAFT for review — not legal advice.** Written from how ENQOR actually works (see `docs/PRODUCT_FACTS.md`). A lawyer must review it before it's published, especially the parts marked ⚖️. Replace every `[BRACKETED]` item.

# Privacy Policy

**Last updated:** [DATE]

This policy explains what information ENQOR collects, why, who we share it with, and the choices you have. "ENQOR", "we" and "us" mean [LEGAL ENTITY NAME], [REGISTERED ADDRESS]. Questions: [PRIVACY CONTACT EMAIL].

ENQOR is software for heating and air-conditioning businesses. It answers missed calls with a text, collects service requests, and helps the business follow up. That means we handle information about two groups of people:

- **Businesses and their staff** who use ENQOR ("our customers").
- **People who contact those businesses**: callers, texters and anyone who fills in a business's enquiry form ("their customers").

## 1. Information about people who contact a business

When you call, text, email or fill in a request form for a business that uses ENQOR, we process the following **on that business's behalf**:

- **What you give us:** your name, phone number, email address, address or ZIP code, the service you need, and your message.
- **Calls:** the number you called from, the number you called, the time, how long the call lasted and whether it was answered. **We do not record calls.**
- **Texts and emails:** the messages you send and the messages sent to you about your request, with their delivery status.
- **Text-message consent:** if you tick the box on a request form, the exact consent wording, the time and the page you were on.
- **Opt-outs:** if you reply STOP (or ask in plain words not to be texted), we record it and stop automatic texts to you.

**The business decides how this information is used.** It's their customer record. They see your request, contact you about it, and may keep it in their own records. If you want a copy, a correction or deletion, contact the business first. We'll help them respond. You can also contact us at [PRIVACY CONTACT EMAIL].

⚖️ *For US state privacy laws, ENQOR acts as the business's **service provider / processor** for this information. Confirm wording per state (e.g. California CCPA/CPRA, and states with similar laws).*

### Text messages

- We send automatic texts only as the business has configured them, and only to people who texted the business, or who gave consent on a form.
- Automatic texts include "Reply STOP to opt out." Replying STOP stops them immediately. Message and data rates may apply.
- Quiet hours apply: automatic follow-ups aren't sent overnight, and the business can choose not to send them on Sundays.
- **Mobile numbers and text-message consent are never sold or shared with third parties or affiliates for their marketing.** ⚖️ *(Carrier/A2P 10DLC registration requires this statement; keep it.)*

## 2. Information about businesses and their staff

- **Account details:** name, work email, phone number, role (owner, admin, staff), and notification settings.
- **Business settings:** business name, time zone, hours, phone numbers, message wording, team and on-call rotations.
- **Connected accounts:** if a business saves its own Twilio or Resend details, the secret parts are stored **encrypted**, and only the last 4 characters are ever shown again. API keys are stored only as a one-way hash.
- **Activity:** an audit log of important changes (settings, team, deletions) and a log of automatic messages and jobs, so the business can see what happened and why.
- **Technical data:** sign-in records, and error reports when something breaks, so we can fix it.

We use this to provide and secure the service, support you, and improve ENQOR. **We don't sell personal information** and we don't use it for advertising.

## 3. Who we share information with

We use a small number of providers to run ENQOR. Each only receives what it needs to do its job:

| Provider | What for |
|---|---|
| Supabase | Database and sign-in |
| Vercel | Hosting the app and website |
| Twilio | Phone calls and text messages |
| Resend | Sending and receiving email |
| [ANY OTHER PROVIDERS] | [PURPOSE] |

A business can also connect its own tools (webhooks or API keys). When it does, ENQOR sends the information the business chose to the address it set. That's under the business's control.

We may disclose information if the law requires it, to protect people's safety, or as part of a sale or merger of ENQOR (with this policy continuing to apply).

## 4. How long we keep it

- Lead and customer records stay while the business keeps its account, unless the business deletes them.
- When a business closes its account, we delete its data within [NUMBER] days, except where we must keep something by law. Backups roll off within [NUMBER] days.
- Opt-out records are kept as long as needed to keep honouring them.

⚖️ *Confirm retention periods.*

## 5. Security

- Each business's data is kept separate in the database (row-level security), so one business can't see another's.
- Connection is encrypted (HTTPS).
- Stored secrets are encrypted (AES-256).
- Staff permissions limit who sees what.
- Unexpected errors are monitored.

No system is perfectly secure. If a breach affects your information, we'll tell the affected businesses, and you where required, without undue delay.

## 6. Your choices and rights

- **Stop texts:** reply STOP at any time.
- **Access, correction, deletion:** contact the business you dealt with, or us at [PRIVACY CONTACT EMAIL]. We'll respond within [NUMBER] days and won't treat you differently for asking.
- Depending on where you live, you may have more rights (e.g. to know, correct, delete, or appeal a decision). ⚖️ *List per applicable state law.*

## 7. Children

ENQOR is for businesses. It isn't meant for children under 13 (⚖️ *or 16 where applicable*), and we don't knowingly collect their information.

## 8. Changes

If we change this policy in a way that matters, we'll update the date above and tell business customers by email or in the app before the change takes effect.

## 9. Contact

[LEGAL ENTITY NAME] · [REGISTERED ADDRESS] · [PRIVACY CONTACT EMAIL]
