# Backlog: after the first pilot customer

Agreed with the owner, not part of pilot week. Do these only after the first pilot customer is live.

## 1. Each business connects its own Twilio account ("bring your own Twilio")

**Decision (2026-12-18):** each HVAC business owns and pays for its Twilio account and registers A2P 10DLC under its own business name and EIN. ENQOR connects to that account and never pays for or resells Twilio usage.

**For the pilot (no code):** the pilot customer creates the Twilio account. Their SID and token go into the Vercel env vars (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`) as the single platform account.

**Already built:** Integrations → Accounts → Twilio saves a business's SID and token, encrypted (`src/lib/integrations/credentials.ts`, `getCredentials(orgId, "twilio")`).

**To build (about 1–2 days), before the second customer:**
- `sendSms` uses the business's own Twilio credentials (and its own Messaging Service SID if set). Fall back to the env account only where the business has none.
- Webhook signature checks: find the business by the called number (`To`) first, then validate with that business's auth token. Keep "always on in production" (Task 3).
- Per-business "Texting setup" status: connected / keys rejected / number not on this account / A2P not approved. Show it in Settings and `/ops`, and alert when it breaks.
- Guided setup for owners: create the account, buy a number, set the two webhook URLs, A2P (reuse `docs/a2p-registration.md`).
- Tests: two businesses on two Twilio accounts; a forged webhook signed with the other business's token is refused.

**Why:** the owner can't front Twilio costs; per-business A2P brands are approved more easily than one reseller brand; one customer's problem can't get every customer's number blocked.
