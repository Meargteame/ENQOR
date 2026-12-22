# AI call answering

Built 2026-12-22. **Switched off for every business, and it costs nothing while it's off.** No real call has been
made with it yet, so nothing public may say ENQOR has it (see PRODUCT_FACTS, "Not facts").

## What it does
When nobody at the business picks up, the caller talks to an AI assistant instead of hearing "sorry we missed your call":

1. It says it's an AI, that the call is transcribed, and that saying "person" leaves a message instead.
2. It asks what they need, their name and the address, one question at a time.
3. If Booking by text is on, it offers the same open times. ENQOR (not the AI) reads the chosen time back, and books it only on a clear yes.
4. It asks whether it may text about the visit, and texts only on a yes.
5. The team gets one summary, and the caller a text that fits what happened. The whole conversation is on the lead.

It works in both call modes (Settings > Calls) and doesn't need texting approval.

## What the AI doesn't decide
Fixed words in `ai-answering-rules.ts`, checked before or after the AI:
- Gas or carbon monoxide: "leave the home, call 911 or your gas utility", team alerted, call ends. The AI isn't asked.
- No heat, no cooling and the business's urgent words: flagged urgent, the team is told during the call, no visit offered.
- "Are you a robot?", "I want a person" (also key 0), "don't record me" (what was said is removed).
- A price that isn't in the business's own notes, a promise ("you're booked", "on the way", "for free") or a claim to be human is never spoken.
- It never replaces a name or address the business already had; the summary says what the caller gave instead.

If the AI fails, is slow (9 s) or refuses, the caller gets voicemail and the usual text, the team is told, and the operators see an error.

## Switches (all three are needed)
1. `ANTHROPIC_API_KEY` on the server.
2. `AI_CALLS_LIVE=true` on the server. Remove it to stop the assistant everywhere at once.
3. Per business: operator console > the business > AI call answering. With a monthly limit (default 100 calls) and notes it may use.
   Businesses can't switch it on themselves, because every call costs money.

Also: at most 3 assistant calls a day from one number, 14 answers or 6 minutes a call, two silences end it, and the emergency stop turns it off.

## Cost per call, once on (US prices read 2026-12-22)
A call of about 4 minutes, 8 answers from the caller, 6 of them needing the AI:

| | Price | Per call |
|---|---|---|
| Twilio, call coming in | $0.0085 a minute | 3 cents |
| Twilio, turning speech into words | $0.02 each time it listens | 16 cents |
| Twilio, the voice (Joanna, neural) | $0.0032 per 100 letters | 4 cents |
| Anthropic, Claude Opus 5.6 | $4 in, $20 out per million tokens | about 7 cents |
| **Total** | | **about 30 cents** |

With Claude Haiku 5.5 (`AI_CALLS_MODEL=claude-haiku-5-5`, $0.10 in, $0.50 out) the AI part is under 1 cent, so about 23 cents.
40 calls a month is about $12, and the default limit of 100 is about $30. These are estimates from prompt sizes: nobody has been billed yet.
Sources: twilio.com/en-us/voice/pricing/us, platform.claude.com/docs/en/about-claude/pricing (at least $5 up front, no free credit).

Twilio's ConversationRelay ($0.07 a minute) sounds smoother and lets callers interrupt, but needs an always-on server that Vercel doesn't give. It would cost about the same.

## Before the first switch-on
- [ ] An Anthropic API account with at least $5 and a monthly spending limit. Anthropic's supported regions policy (in force 2026-11-12) lists Ethiopia; its developer page doesn't, so check at sign-up. A Claude account needs a phone that gets texts. OpenAI and Google's Gemini also list Ethiopia if that fails (only `src/lib/ai/claude.ts` would change).
- [ ] The privacy page must say that calls can be answered by an AI, that what callers say is transcribed and kept, and name Anthropic (it now says "we do not record calls" and doesn't list Anthropic). Claude Opus 5.6 keeps what it's sent for 30 days.
- [ ] The business agrees in writing, and gives the notes the assistant may use.
- [ ] A lawyer looks at the opening line for the states the business serves (below).
- [ ] A real call from a US phone: is the pause before each answer short enough, are names and addresses heard right, does the voice sound right. Compare both models.
- [ ] Watch the first week's calls on the leads.

## US rules, as read on 2026-12-22 (not legal advice)
- **AI voices (TCPA):** the FCC's 2024 ruling covers AI voices on calls a business *makes*. In FCC 24-84, para. 11, it says the law's requirements "do not extend to technologies used to answer inbound calls". ENQOR's assistant never calls anyone. Its proposed AI-call rules cover outbound calls only and aren't final.
- **Saying it's an AI:** Maine (10 MRS 1500-DD) requires clear notice when a consumer could think it's a person. Utah requires an answer when asked. ENQOR does both on every call, everywhere.
- **Recording and transcription:** ENQOR keeps words, not sound (voicemail aside, which is recorded after a beep). About a dozen states need everyone's consent to record, and courts are split on whether AI transcription by an outside company counts. So the opening says it before the caller speaks, and "don't record me" is honoured. A business in California, Florida, Illinois, Pennsylvania or Washington should ask a lawyer first.
- **Texts after the call:** the visit confirmation needs the spoken yes. The question is stored word for word.

## Not proved until it's paid for
How long the pause before each answer is, how well Twilio hears noisy lines and street names, how the voice sounds, what the AI really says (tests use a stand-in), and the real cost.
