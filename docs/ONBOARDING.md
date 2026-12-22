# Starting a client

What the client does: pays for the first month, fills in one form (about 5 minutes) and turns on forwarding (about 1 minute). While the phone account has to be in their own name, there is also one video call with you, about 20 minutes. Everything else is ours. The price and the promises are in `src/lib/offer.ts`.

## The order, and what each step costs us

| Step | Who | Where | Cost to ENQOR |
|---|---|---|---|
| 1. See how it works, then a 15-minute call | Client and you | enqor.site, "How ENQOR works" | nothing |
| 2. Invoice for the first month | You | CRM → company → **I sent the invoice** | nothing |
| 3. First payment arrives | You check your account | CRM → **Open their setup** | nothing |
| 4. The one form | Client | `/setup`, link in the email | nothing |
| 5. Phone account, number, registration | ENQOR, or you with the client | see below | about $20 once, then about $12 to $40 a month |
| 6. Forwarding | Client | `/setup` shows the steps for their phone company | nothing |
| 7. Carriers approve texting | Carriers, usually 1 to 3 weeks | `/setup` and the CRM show it | nothing |

Step 3 is the lock. No account, number or registration is created before the company in the CRM is linked to their ENQOR account **and** has a first-payment date. Only an operator can set those, so a stranger who signs up can't spend your money.

## Who holds the phone account

**A. The client's own Twilio account (works today).** Leave `PHONE_ACCOUNTS` empty. The form is saved and you get an email. Then one call with the client, about 20 minutes, screen shared:
1. They sign up at Twilio with their own details, verify their identity and phone, and add their card. Twilio bills them directly, about $32 in the first month and then about $12 to $40. Our price includes phone costs, so take that amount off their next invoice. Say so before they pay you.
2. They buy a local number.
3. ENQOR → Integrations → Twilio: paste the Account SID and Auth token, press Connect.
4. Send the texting registration, with the answers from their form (`docs/a2p-registration.md`). They type their EIN themselves.
5. Limit texts to the US and turn on SMS Pumping Protection.
6. After approval: Settings → Calls → "Texting is approved", test it, then tick "Texting is on" on their CRM page.

The site, the emails and the setup page tell clients about this call while `CLIENT_HOLDS_PHONE_ACCOUNT` in `src/lib/offer.ts` is true. Set it to false on the day you switch to B.

**B. ENQOR holds the accounts (the form does everything).** The code is ready and tested against a pretend Twilio only. Before switching it on:
1. A company registered in a place Twilio accepts. Twilio's guide for software companies that register clients leaves out businesses headquartered outside the US, Canada, the EU, the UK and Australia (help.twilio.com, article 53502193289755, read 2026-12-22). If the company is run from another country, ask Twilio in writing whether it counts.
2. ENQOR's own Primary Business Profile in Twilio, type "ISV Reseller or Partner", approved.
3. In Vercel: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PRIMARY_PROFILE_SID` (starts with BU), then `PHONE_ACCOUNTS=managed`. Redeploy.
4. Try it with your own business as the first client before a paying one.

With B you are responsible to Twilio for what clients send (Twilio terms, sections 2.2 and 6.2). ENQOR's rules help (no marketing texts, STOP, quiet hours), but it's your account.

**How B works:** `src/lib/onboarding/provision.ts` moves one step at a time and the every-minute job carries on where it stopped. It looks for what exists before making anything, so nothing is bought twice. Passing errors are tried again. Anything a person must fix stops it and emails you. Their CRM page shows the reason with "Try again" and "Ask them to check the form". The EIN is stored encrypted and deleted once texting is approved.

## If a client leaves
They keep ENQOR until the month they paid for ends, with no part-month refund (decided 2026-12-22). Do these steps on
the last paid day, step 1 first, or their missed calls go to a number nobody handles.
1. They turn off forwarding (the code is on their Setup page). Their own number never moved.
2. Mark them Lost in the CRM. That also stops the automatic phone setup.
3. If they want the ENQOR number: with A it's already theirs. With B, transfer it to their Twilio account or let them port it out. The texting registration doesn't move with it.
4. Export or delete their data if they ask.

## The refund promise
Their CRM page counts missed calls from mobiles and callers who replied, from the day texting went live. After 30 days it says whether a refund is due. If it is, send it without being asked, with the "Refund: nobody replied" email.

## Support
We promise a reply within one hour, day and night. Aim for 15 minutes. Whoever shares support needs the client list, this page, and a way to reach you for anything they can't do.
