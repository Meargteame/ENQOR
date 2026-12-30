/** The operator's go-live checklist (moved here from ENQOR-TODO.html). Keys never change; titles may. */
export const TASK_SECTIONS: Array<{ id: string; title: string; hint?: string }> = [
  { id: "today", title: "Quick wins" },
  { id: "pilot", title: "Find your first client", hint: "Goal: 1 or 2 HVAC businesses that pay for their first month. About an hour a day." },
  { id: "social", title: "Social media (optional)", hint: "Not needed for the first client." },
  { id: "setup", title: "Starting a client", hint: "The client pays, fills in one form and turns on forwarding. Everything else is yours. Nothing is bought before the first payment is in your account. Repeat for each client: their company page shows where they are." },
  { id: "extras", title: "Free extras" },
  { id: "later", title: "Later" },
  { id: "mine", title: "My own tasks" },
];

export const DEFAULT_TASKS: Array<{ key: string; section: string; title: string; how?: string }> = [
  { key: "watch", section: "today", title: "Watch all 5 videos once", how: "In ENQOR-mvp/video/out. Check the voice says ENQOR right and nothing looks wrong." },
  { key: "signin", section: "today", title: "Sign in once with your usual email", how: "Ask for a sign-in link at enqor.site/login and open it (or use your password). Confirms the email template works." },
  { key: "youtube", section: "today", title: "Upload the tour video to YouTube as Unlisted", how: "enqor-tour-16x9.mp4 → YouTube → Create → Upload → Visibility: Unlisted. Paste the link in CRM Settings." },
  { key: "address", section: "today", title: "Add your mailing address in CRM Settings", how: "US email law (CAN-SPAM) needs one in every cold email. A PO box is fine." },

  { key: "find", section: "pilot", title: "Add 10 small HVAC companies", how: "Use Find companies, or Google Maps: \"HVAC Austin TX\". Pick ones with 10–80 reviews." },
  { key: "email1", section: "pilot", title: "Send the first 10 emails (day 1)", how: "Open each company → Email → Open in Gmail → send → I sent it." },
  { key: "email2", section: "pilot", title: "Send 10 more (day 2)" },
  { key: "email3", section: "pilot", title: "Send 10 more (day 3)" },
  { key: "email4", section: "pilot", title: "Send 10 more (day 4)" },
  { key: "email5", section: "pilot", title: "Send 10 more (day 5)", how: "That's 50. Expect 1–3 replies. That's normal." },
  { key: "follow", section: "pilot", title: "Follow up once, 3–4 days after each email", how: "The Today page lists who's due. Anyone who says no: mark Lost and never email again." },
  { key: "call", section: "pilot", title: "Book a 15-minute video call with anyone who says yes", how: "Google Meet or Zoom. Walk them through “How ENQOR works” on enqor.site, then send the “After the call: how to start” email." },

  { key: "fb", section: "social", title: "Join 2–3 HVAC owner groups on Facebook", how: "Read the rules first; many ban ads." },
  { key: "fbpost", section: "social", title: "Post a question-style post in a group that allows it", how: "Ask, don't sell. Add the 9:16 tour video if allowed." },
  { key: "tiktok", section: "social", title: "Create an ENQOR TikTok and post the TikTok video", how: "enqor-tiktok.mp4. Add trending music at low volume under the voice." },
  { key: "linkedin", section: "social", title: "Fill in your LinkedIn profile (Founder, ENQOR)" },

  { key: "s-pay", section: "setup", title: "Once: decide how clients pay you", how: "Start with an invoice and a bank transfer. A payment page can come later: put its link in Vercel as PAYMENT_LINK_URL and clients see a Pay button." },
  { key: "s-phone", section: "setup", title: "Once: settle who holds the phone accounts", how: "docs/ONBOARDING.md has both ways. ENQOR can hold them only with a US company and Twilio's approval. Until then each client's account is opened with them, in their name." },
  { key: "s-baseline", section: "setup", title: "On the first call: write down their numbers", how: "Ask: how many calls do you miss in a busy week? What's an average job worth? Fill both in on their company page. You'll compare after month one." },
  { key: "s-signup", section: "setup", title: "Send the invoice, then open their setup when it's paid", how: "On their company page: press “I sent the invoice”, and when the money is in your account, “Open their setup”. That opens their account and emails them the one form." },
  { key: "s-twilio", section: "setup", title: "Phone account: open it with them on one short call", how: "Skip this if ENQOR holds the accounts. They share their screen, sign up with their own details and card, and you guide every click. About 20 minutes. The phone company bills them, so take that amount off their next invoice: the price includes it." },
  { key: "s-connect", section: "setup", title: "Connect the phone account in ENQOR", how: "Integrations → Accounts → Twilio, on the same call. Texting starts off, waiting for approval. That's expected." },
  { key: "s-safety", section: "setup", title: "Limit texts to the US and turn on fraud protection", how: "In Twilio: Geo permissions, US only. SMS Pumping Protection on." },
  { key: "s-a2p", section: "setup", title: "Send the texting registration on the same call", how: "Twilio → Messaging → Regulatory compliance. The answers are in their form and in docs/a2p-registration.md. Approval usually takes 1 to 3 weeks." },
  { key: "s-calls", section: "setup", title: "Check that forwarding is on", how: "Their Setup page shows the steps for their phone company, and says “Working” once a call arrives. Not done after a day? Call them." },
  { key: "s-test", section: "setup", title: "Test: their number rings out, the lead appears", how: "Someone calls and doesn't get an answer. A lead with the voicemail appears and the team gets an email. No text yet: that's expected until approval." },
  { key: "s-wait", section: "setup", title: "While waiting: check the approval every 2 or 3 days", how: "If it's refused, press “Ask them to check the form” on their page, or fix the reason shown (docs/a2p-registration.md section 5)." },
  { key: "s-live", section: "setup", title: "Approved: switch texting on and test it", how: "Settings → Calls → “Texting is approved”. Test a missed call from a mobile: the text should arrive in seconds. Then tick “Texting is on” on their company page. That starts the first month and the refund promise." },
  { key: "s-extras", section: "setup", title: "Ask which extras they want: booking by text, review requests, website button", how: "All three start off. Booking needs the days and times they set aside, reviews need their own review link, and the button is one line for whoever runs their website. Before review requests go on, check that their texting registration shows a sample with that link." },
  { key: "s-reply", section: "setup", title: "Every day: answer clients fast, day and night", how: "We promise a reply within one hour, 24/7. Aim for 15 minutes. Agree with whoever shares support who covers which hours." },
  { key: "s-week2", section: "setup", title: "After a week: send the check-in email", how: "Template “Week 1 check-in”. Fix anything they mention the same day." },
  { key: "s-day30", section: "setup", title: "End of month one: send the results and check the refund promise", how: "Their page counts missed calls and replies, and says whether a refund is due. If it is, refund the first month without being asked. If it went well, ask if you can quote them." },
  { key: "s-leave", section: "setup", title: "If a client leaves: give them their number", how: "They can keep it. Turn off forwarding first, then move the number (docs/ONBOARDING.md). Their data can be exported or deleted." },

  { key: "jobber", section: "extras", title: "Switch on “Connect with Jobber”", how: "developer.getjobber.com → free app. Callback https://www.enqor.site/integrations/jobber/callback. Then JOBBER_CLIENT_ID and JOBBER_CLIENT_SECRET in Vercel, redeploy." },
  { key: "turnstile", section: "extras", title: "Spam protection on the website form", how: "Cloudflare Turnstile widget for www.enqor.site → TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in Vercel." },
  { key: "places", section: "extras", title: "Switch on Find companies", how: "developer.tomtom.com → free sign-up (no card) → copy your API key → add TOMTOM_API_KEY in Vercel, redeploy. 2,500 free searches a day." },

  { key: "pricing", section: "later", title: "Look at the price again after five clients", how: "Today: $299 a month, $149 for each extra location, no setup fee. The values are in src/lib/offer.ts." },
  { key: "testimonial", section: "later", title: "Get a testimonial and numbers from the first client", how: "“We got back X calls / $Y of jobs in a month.” This sells the next customers." },
  { key: "r5", section: "later", title: "AI replies to missed callers (R-5)", how: "Needs an Anthropic API key, about 1 cent per conversation." },
  { key: "lawyer", section: "later", title: "Lawyer check of follow-up texts (TCPA) before scaling" },
];
