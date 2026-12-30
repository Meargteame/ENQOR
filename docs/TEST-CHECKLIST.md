# Test ENQOR yourself

Tick a box only when you saw it happen. If something looks wrong, write what you did and what you saw under it.

## Part 1: on your computer (test company, nothing is really sent)

Texts and emails show up on the lead instead of being sent. "Demo tools" are at the bottom of Settings.

**Calls and texts**
- [ ] Demo tools → Simulate a missed call. A lead appears, with the text sent to the caller and a "Call back" task.
- [ ] Simulate a text from the same number. It joins the same lead, and shows in Inbox.
- [ ] Simulate a text with "With a photo" ticked. The photo shows in the conversation.
- [ ] Simulate a text saying "I smell gas". The safety answer goes out and the lead is urgent.
- [ ] Simulate a text saying "STOP". The lead says they opted out, and you can't text them.
- [ ] On another missed-call lead: More → Block this caller. The lead closes as spam. Unblock it again.

**Working a lead**
- [ ] Take a lead, add a note, log a call, change its status.
- [ ] Book a visit. It shows in Schedule. Move it, then cancel it.
- [ ] Book another visit and press "On my way". The text shows on the lead.
- [ ] Add a quote with a price like 8900.50, send it, open the link from the message, and accept it. The lead becomes booked at that exact price.
- [ ] Send a second lead a quote and say no on its page. The reason shows on the lead.

**Getting leads**
- [ ] Settings → Enquiry sources: open the form link, fill it in. A lead appears.
- [ ] Settings → Booking: turn on the booking page, open it, pick a time. The visit is on the Schedule and that time is full or fewer places are left.
- [ ] Settings → Questions by text: turn it on, simulate a missed call from a new number, then answer as the customer. ENQOR asks for the problem, address and name.

**Customers**
- [ ] Customers → Import customers: use a small CSV with 3 made-up people. Then undo it.
- [ ] Add a maintenance plan to a customer. The next tune-up date is right.
- [ ] Win-back texts: check who would get one, and that people who said no are left out.

**Everything else**
- [ ] Reports: the numbers match what you just did.
- [ ] Sign up with a new email: go through the six setup steps. It's a new, empty company.
- [ ] Leads → Finish setup: each button opens the right place.
- [ ] Company menu (top left) → Create a company. Switch between the two.
- [ ] Settings → Team: invite someone, make them staff, check what they can't see.
- [ ] Settings → Emergency stop: turn it on. No customer texts go out. Turn it off.
- [ ] Open the app on a narrow window or phone. Everything can be read and pressed.

## Part 2: with the real services, on free plans

Do these on www.enqor.site in a test company of your own, in this order. Nothing here needs a paid plan.

**1. Sign-in and email**
- [ ] Sign in at www.enqor.site. The email arrives, not in spam, and you are still signed in the next day.
- [ ] Every page in the menu opens.

**2. Leads from the website** (your own email address as the customer)
- [ ] Settings → Enquiry sources: open the form link and fill it in. The lead appears and your alert email arrives.
- [ ] Settings → Booking: turn on the booking page and book a visit on it. It shows on the Schedule.
- [ ] Reply to the customer by email from the lead. It arrives.

**3. A quote by email**
- [ ] On that lead, add a quote and send it by email. Open the link on your phone and accept it. The lead shows the exact price.

**4. A real phone call** (Twilio free trial)
- [ ] In Twilio → Verified Caller IDs, add your own phone. A trial number only works with verified phones.
- [ ] Call your US number from that phone and leave a voicemail. Within a minute the lead, the voicemail and your alert email appear. Your phone company charges you for a call to the US.
- [ ] Call again and hang up without speaking. The same lead is updated; no second lead.
- [ ] More → Block this caller, then call again. The call is refused and shows in Settings → Blocked callers. Unblock yourself.
- [ ] Twilio plays its own trial notice first. That is normal and goes away on a paid account.

**5. Phone alerts** (free; needs the two VAPID keys in Vercel, GO-LIVE step 2)
- [ ] Turn on alerts on your phone and send a test. Then fill in the website form: the alert arrives.

**6. Email coming in** (Resend free plan; needs receiving set up, GO-LIVE step 2)
- [ ] Answer an ENQOR email as the customer. The answer lands on the lead.
- [ ] Forward one real lead email (Angi, Thumbtack, Yelp, Google or Facebook) to the address in Integrations → Lead emails.

**7. Other apps**
- [ ] Jobber: make a free developer account and test account, connect it, then add a lead. It appears in Jobber as a client and a request.
- [ ] Zapier or Make, free account: a new lead arrives.

## Not possible for free yet

These stay unproven until there is money or a first customer to test with. Don't promise them as tested.

| What | Why |
|---|---|
| Texts to customers: text-back, booking by text, photos, STOP and START | US phone companies only accept texts from a registered business, and Twilio only registers paid accounts. ENQOR also only texts US and Canadian phones, so you need someone who has one. |
| Answering the office phone and pressing 1 | The trial only rings verified phones. Try it with your own phone as the office phone, called from a second verified phone. |
| Forwarding from a real business line | Needs a US phone line. The first customer's setup call is the test. |
| Housecall Pro | Needs an account on their MAX plan. The first customer who has it is the test. |

**Off on purpose:** AI call answering has never taken a real call. Leave it off. Don't start a win-back campaign until the terms and the text registration allow marketing texts (GO-LIVE).
