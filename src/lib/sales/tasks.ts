/** The operator's go-live checklist (moved here from ENQOR-TODO.html). Keys never change; titles may. */
export const TASK_SECTIONS: Array<{ id: string; title: string; hint?: string }> = [
  { id: "today", title: "Quick wins" },
  { id: "pilot", title: "Find your first pilot customer", hint: "Goal: 1–3 HVAC businesses trying ENQOR free for a month. About an hour a day." },
  { id: "social", title: "Social media (optional)", hint: "Not needed for the first pilot." },
  { id: "setup", title: "Setup call with a new customer", hint: "Do these together on a shared screen. Texting approval takes 1–3 weeks, so start it on day one. Each pilot also has this checklist on its company page." },
  { id: "extras", title: "Free extras" },
  { id: "later", title: "Later" },
  { id: "mine", title: "My own tasks" },
];

export const DEFAULT_TASKS: Array<{ key: string; section: string; title: string; how?: string }> = [
  { key: "watch", section: "today", title: "Watch all 5 videos once", how: "In ENQOR-mvp/video/out. Check the voice says ENQOR right and nothing looks wrong." },
  { key: "signin", section: "today", title: "Sign in once with your usual email", how: "Ask for a sign-in link at enqor.site/login and open it. Confirms the email template works." },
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

  { key: "s-signup", section: "setup", title: "They sign up at enqor.site" },
  { key: "s-twilio", section: "setup", title: "They create a Twilio account and add billing", how: "Their account, their cost (a few dollars a month + usage)." },
  { key: "s-connect", section: "setup", title: "Connect Twilio in ENQOR", how: "Integrations → Accounts → Twilio: paste Account SID + Auth Token." },
  { key: "s-a2p", section: "setup", title: "Start texting registration (A2P 10DLC)", how: "Twilio Console → Messaging → Regulatory compliance. 1–3 weeks. Guide: docs/a2p-registration.md." },
  { key: "s-safety", section: "setup", title: "Twilio safety settings", how: "Geo permissions: US and Canada only. SMS Pumping Protection on." },
  { key: "s-calls", section: "setup", title: "Choose how calls reach ENQOR", how: "Settings → Calls. Keeping their number: pick forwarding, save, then dial the code shown." },
  { key: "s-test", section: "setup", title: "Test an enquiry, and a missed call once A2P is approved" },
  { key: "s-baseline", section: "setup", title: "Write down their numbers before ENQOR", how: "Missed calls a week and average job value. Fill them in on their company page." },

  { key: "jobber", section: "extras", title: "Switch on “Connect with Jobber”", how: "developer.getjobber.com → free app. Callback https://www.enqor.site/integrations/jobber/callback. Then JOBBER_CLIENT_ID and JOBBER_CLIENT_SECRET in Vercel, redeploy." },
  { key: "turnstile", section: "extras", title: "Spam protection on the website form", how: "Cloudflare Turnstile widget for www.enqor.site → TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in Vercel." },
  { key: "places", section: "extras", title: "Switch on Find companies", how: "Google Cloud → enable Places API (New) → create an API key → GOOGLE_PLACES_API_KEY in Vercel, redeploy. Google gives a free monthly credit; a card is required." },

  { key: "pricing", section: "later", title: "Decide pricing after the pilot", how: "Proposal on file: free pilot → $99/mo early price → $149/mo per location." },
  { key: "testimonial", section: "later", title: "Get a testimonial and numbers from the pilot", how: "“We got back X calls / $Y of jobs in a month.” This sells the next customers." },
  { key: "r5", section: "later", title: "AI replies to missed callers (R-5)", how: "Needs an Anthropic API key, about 1 cent per conversation." },
  { key: "lawyer", section: "later", title: "Lawyer check of follow-up texts (TCPA) before scaling" },
];
