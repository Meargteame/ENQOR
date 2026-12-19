# Backlog: after the first pilot customer

Agreed with the owner, not part of pilot week. Do these only after the first pilot customer is live.

## 1. Each business connects its own Twilio account ("bring your own Twilio")

**Decision (2026-12-18):** each HVAC business owns and pays for its Twilio account and registers A2P 10DLC under its own business name and EIN. ENQOR connects to that account and never pays for or resells Twilio usage.

**Built (2026-12-19):** one-step connect. Integrations → Twilio: paste the Account SID and auth token, press Connect. ENQOR checks them, lists the account's numbers (asks which one if there are several), sets the number's voice and SMS webhooks to ENQOR, and saves it as the business's number (refused if another business has it).
- `sendSms` sends with the business's own account and Messaging Service (`src/lib/integrations/twilio-account.ts`); the env account is only a fallback.
- Webhooks are verified with the token of the account in `AccountSid`, and may only act for a business on that account (`orgForTwilio`, `twilioMayActFor`). Tested: business A's account can't post into business B.
- Tests: `tests/byo-twilio.test.ts`.

**Also built:** an hourly connection check (`src/lib/integrations/twilio-health.ts`, run from the cron). If the token is changed, the number is removed from the account, or its webhooks are edited in Twilio, the business sees it on Integrations → Twilio and in its alerts, and owners and admins get one email. The Twilio page has a 3-step guide for businesses without Twilio.

**Not covered:** whether A2P is approved. That's in the business's Twilio account; undelivered texts already raise an alert (`sms_undelivered`).
**Why:** the owner can't front Twilio costs; per-business A2P brands are approved more easily than one reseller brand; one customer's problem can't get every customer's number blocked.
