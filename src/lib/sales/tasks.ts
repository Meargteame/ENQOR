/** The operator's go-live checklist (moved here from ENQOR-TODO.html). Keys never change; titles may. */
export const TASK_SECTIONS: Array<{ id: string; title: string; hint?: string }> = [
  { id: "today", title: "Quick wins" },
  { id: "pilot", title: "Find your first pilot customer", hint: "Goal: 1–3 HVAC businesses trying ENQOR free for a month. About an hour a day." },
  { id: "social", title: "Social media (optional)", hint: "Not needed for the first pilot." },
  { id: "setup", title: "Onboarding a pilot customer (you do the setup)", hint: "One 30-minute screen-share does everything. Missed calls and voicemails work from day one; texting starts when carriers approve it (1–3 weeks), and the free 30 days start then. Repeat for each customer: their company page has the same checklist." },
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
  { key: "call", section: "pilot", title: "Book a 15-minute video call with anyone who says yes", how: "Google Meet or Zoom. Log it with “Video call” on their page." },

  { key: "fb", section: "social", title: "Join 2–3 HVAC owner groups on Facebook", how: "Read the rules first; many ban ads." },
  { key: "fbpost", section: "social", title: "Post a question-style post in a group that allows it", how: "Ask, don't sell. Add the 9:16 tour video if allowed." },
  { key: "tiktok", section: "social", title: "Create an ENQOR TikTok and post the TikTok video", how: "enqor-tiktok.mp4. Add trending music at low volume under the voice." },
  { key: "linkedin", section: "social", title: "Fill in your LinkedIn profile (Founder, ENQOR)" },

  { key: "s-baseline", section: "setup", title: "Before setup: write down their numbers", how: "Ask: how many calls do you miss in a busy week? What's an average job worth? Fill both in on their company page (Pilot card). This is your day-30 proof." },
  { key: "s-signup", section: "setup", title: "On the call: they sign up at enqor.site", how: "Share your screen or theirs. You talk them through it; it takes 2 minutes." },
  { key: "s-twilio", section: "setup", title: "They create a Twilio account and add a card", how: "Their account, their cost (a few dollars a month + small registration fees). You guide every click." },
  { key: "s-connect", section: "setup", title: "Connect Twilio in ENQOR", how: "Integrations → Accounts → Twilio: paste Account SID + Auth Token. Texting starts OFF automatically (waiting for approval). That's expected." },
  { key: "s-safety", section: "setup", title: "Twilio safety settings", how: "Geo permissions: US and Canada only. SMS Pumping Protection on." },
  { key: "s-a2p", section: "setup", title: "Submit texting registration (A2P 10DLC) on the same call", how: "Twilio → Messaging → Regulatory compliance. Use their legal name, EIN, address, website. Paste the texts from docs/a2p-registration.md. Approval takes 1–3 weeks." },
  { key: "s-calls", section: "setup", title: "Forward their missed calls to ENQOR", how: "Settings → Calls → \"My number forwards missed calls\" → save → dial the code shown on their phone." },
  { key: "s-test", section: "setup", title: "Test now: call their number and don't answer", how: "A lead appears with the voicemail written out, and they get an email alert. No text yet: that's expected until approval." },
  { key: "s-wait", section: "setup", title: "While waiting: check A2P status every 2–3 days", how: "Twilio → Messaging → Regulatory compliance → Campaigns. If it's rejected, fix the reason shown and resubmit (see docs/a2p-registration.md section 5)." },
  { key: "s-live", section: "setup", title: "Approved: switch texting on and start the 30 days", how: "Their ENQOR → Settings → Calls → turn on \"Texting is approved\" → test a missed call again (the text should arrive). In your CRM move them to Pilot (starts the 30 days) and send the \"Texting approved\" email." },
  { key: "s-week2", section: "setup", title: "Week 2: send the check-in email", how: "Template \"Pilot check-in (week 2)\". Fix anything they mention the same day." },
  { key: "s-day30", section: "setup", title: "Day 30: send the results email and ask for a testimonial", how: "Template \"Pilot results (day 30)\". Fill in missed calls caught (ENQOR Reports) and jobs booked. Ask: can I quote you?" },

  { key: "jobber", section: "extras", title: "Switch on “Connect with Jobber”", how: "developer.getjobber.com → free app. Callback https://www.enqor.site/integrations/jobber/callback. Then JOBBER_CLIENT_ID and JOBBER_CLIENT_SECRET in Vercel, redeploy." },
  { key: "turnstile", section: "extras", title: "Spam protection on the website form", how: "Cloudflare Turnstile widget for www.enqor.site → TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in Vercel." },
  { key: "places", section: "extras", title: "Switch on Find companies", how: "developer.tomtom.com → free sign-up (no card) → copy your API key → add TOMTOM_API_KEY in Vercel, redeploy. 2,500 free searches a day." },

  { key: "pricing", section: "later", title: "Decide pricing after the pilot", how: "Proposal on file: free pilot → $99/mo early price → $149/mo per location." },
  { key: "testimonial", section: "later", title: "Get a testimonial and numbers from the pilot", how: "“We got back X calls / $Y of jobs in a month.” This sells the next customers." },
  { key: "r5", section: "later", title: "AI replies to missed callers (R-5)", how: "Needs an Anthropic API key, about 1 cent per conversation." },
  { key: "lawyer", section: "later", title: "Lawyer check of follow-up texts (TCPA) before scaling" },
];
