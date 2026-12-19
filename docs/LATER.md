# To do later

Everything still open after the P0, P1, P2 and website fixes of 2026-12-18. The details for each item (where the problem is and how to fix it) are in `docs/FIX-LIST.md` under the same ID. Tick an item there when it's done.

Line numbers in FIX-LIST.md are from the analysis. The P0 and P1 work moved code around, so search for the function name if a line doesn't match.

---

## 1. Before the pilot customer goes live (your steps)

These aren't code. Follow `docs/GO-LIVE.md` in order.

- [x] **A-2. Legal pages.** Done 2026-12-19. Send Claude the details below to fill in `src/app/(marketing)/legal/content.ts`. This is needed before the A2P registration:
  - company legal name
  - support email
  - business address
  - effective date
  - governing-law state
  - how many days data is kept after an account closes
- [x] **Run the 7 new migrations** (done 2026-12-19) on production (`20261218000000` to `20261218000600`): `supabase db push`, or paste `enqor-all-migrations.sql`.
- [ ] **Start the A2P 10DLC registration** in the customer's Twilio account (GO-LIVE step 6). It takes 1–3 weeks, and no text is delivered until it's approved.
- [ ] **G-1.** Set every Vercel env var in GO-LIVE step 3, then redeploy.
- [ ] **G-2.** Use `https://www.enqor.site` everywhere, and add both Supabase redirect URLs.
- [x] ~~**Turn off public sign-up**~~ Kept ON by owner decision 2026-12-19. in Supabase once your account and the customer's exist (GO-LIVE step 7).
- [ ] **A-6.** After approval, set the Messaging Service to "Defer to sender's webhook" and paste the opt-out and help messages.
- [ ] **Twilio safety settings:** Geo permissions set to US and Canada only, and SMS Pumping Protection on.
- [ ] **Run the go-live tests:** a test enquiry, then a test missed call once A2P is approved.

## 2. During the pilot (P1)

All P1 code is done (see the P1 progress note in `docs/FIX-LIST.md`). One thing stays with you:

- [ ] **M-3.** Keep demo or test businesses off the production deployment until bring-your-own Twilio (R-1). Only an ENQOR operator can set a business phone number now.

## 3. Later (P2)

L-1 to L-9 are done, plus invite acceptance, a Content-Security-Policy and an optional captcha (see the P2 notes in `docs/FIX-LIST.md`). Still open:

- [ ] **L-10.** Hosting plans: Vercel Pro (Hobby doesn't allow commercial use), and Supabase Pro for backups. Do this before the customer pays.
- [ ] **Captcha (optional).** Built and off. To turn it on, create a free Cloudflare Turnstile widget and set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in Vercel (GO-LIVE step 3). Rate limits cover spam until then.
- [ ] **Old invite links:** anyone invited before 2026-12-18 got Supabase's invite link, which most likely fails. Tell them to sign in at `/login`.
- [ ] **Old cross-business rows (L-6).** When you run the migration, if the SQL editor shows an "L-6" notice, send it to Claude: some old rows need fixing before that check covers them.

## 4. Marketing site

W-1 to W-8 are done. Before showing the site to prospects, read it once yourself, and check that the A2P registration matches the wording (US businesses, texts to US and Canadian numbers).

## 5. Business decisions still open

- [ ] **Pricing.** Proposal: a free pilot, then $99/mo locked for 12 months. At launch, $149/mo per location, +$99 for each extra location, and $249 for an optional setup session. See FIX-LIST "Business decisions".
- [ ] **Pilot plan.** Get a baseline of the customer's call logs first. Agree on what to measure and what counts as success. List the questions to ask the customer.
- [ ] **TCPA.** Have a lawyer review the quote follow-ups before scaling. Florida and Oklahoma have stricter rules.

## 6. Product roadmap after the pilot (in order)

- [x] **R-1.** Bring-your-own Twilio: built (one-step connect, health check, setup guide). Tested on the live site 2026-12-19 (call → lead → text → staff email).
- [x] **R-2.** Let the business keep its existing number. Built 2026-12-19: Settings → Calls, with the carrier forwarding codes and a porting note.
- [x] **R-3.** Voicemail recording and transcription. Built 2026-12-19 (Settings → Calls, on by default).
- [x] **R-4.** Push leads into Jobber and Housecall Pro. Done 2026-12-19: webhooks/Zapier fire, and direct Housecall Pro (API key) + Jobber (Connect button). **Still to do by you:** register a free Jobber Developer Center app and set `JOBBER_CLIENT_ID` / `JOBBER_CLIENT_SECRET` in Vercel (GO-LIVE step 3), or Jobber stays on the Zapier fallback.
- [ ] **R-5.** *(Deferred 2026-12-19: no AI API key or budget yet. Needs an Anthropic key, about 1 cent per conversation.)* AI text qualification of missed callers. Add review requests later.
