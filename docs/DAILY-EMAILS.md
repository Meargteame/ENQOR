# Daily sales emails (sales CRM)

**Today → Emails → Start** in `/crm`. ENQOR picks the companies and writes each email; the operator reads the one on
screen and presses Enter. That one goes, and the next is there. S skips, E edits, U takes back the last press for five
seconds.

## One press, one email
- `sendEmailAction` takes one email. There's no list, no timer and no background job that sends, and nothing else calls it.
- A held key counts once. A press only counts after the email has been on screen for 0.7 seconds.
- The company is claimed in the database before the email goes, so two presses or two tabs can't both send it.
- The day's number starts at 20 and stops at 50 (`MAX_GOAL`), follow-ups included. The page suggests 30 after a week and
  50 after two; only the operator changes it. The server refuses anything over the day's number.

## Who's picked
1. Follow-ups that are due (one each, four days after the first email unless Settings says otherwise).
2. Companies in the CRM that are still To contact and have an email.
3. Good fits from the company list: one location, its own website, named for heating and cooling. ENQOR reads the website
   first (same rules as the email writer) and passes over a company when the site is closed, asks programs to stay out or
   belongs to someone else, when it says people already answer around the clock, when there's no email, or when the
   address's domain can't receive mail. Good ones are added to Companies as they're written, never more than the day's number needs.

## Saying no
"They said no" is final (`OPTED_OUT`). The company stays in the CRM as Lost, can't be moved, deleted, emailed or added again,
and is matched by place, email, phone, and name with state. US law gives ten business days to honour a no.

Every email needs the operator's name, mailing address and the opt-out line, or it won't go.

## Connecting Gmail
Without it, Enter opens the email in Gmail, the operator sends it there, and presses Enter again to log it.

With it, ENQOR sends through Google's API (`gmail.send`) and looks for answers (`gmail.readonly`). It asks for nothing that
changes or deletes mail. The permission is kept encrypted in a cookie in the operator's browser and never in the database, so the server can't send or read without them.
It lasts until they disconnect, change their Google password, or leave it unused for six months.

Set up once, by the operator: a client in Google's **Personal mode** (for apps with one user: no review, no warning page and
no seven-day limit), with `<PUBLIC_BASE_URL>/crm/gmail/done` as the redirect address and the Gmail API switched on;
then `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` in Vercel. The steps are on the page. Only `@gmail.com` accounts connect.

Sources, read December 24, 2026:
- Personal mode: https://support.google.com/cloud/answer/15549945
- Gmail's limit of 500 emails a day: https://support.google.com/mail/answer/22839
- Starting low, and spam rates under 0.1%: https://support.google.com/mail/answer/81126
- US rules for sales emails: https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business

## Not checked
- A real send, and Google's own pages. No email was sent while building this.

## What ENQOR does with a company's record
- **Adds** good fits from the list to Companies, never one that's there already or said no.
- **Fills in** what's still empty from their website: the owner's name, an email and a short note. The timeline keeps the
  words and the page each came from. It never writes over anything.
- **Moves** it with each step: Emailed, Followed up, Lost after a no or a bounce. Call booked, Free pilot and Paying stay
  the operator's, who can drag a card anywhere. Only a no can't be undone.
- **Never deletes.** That stays the operator's own click, and a company that said no can't be deleted at all.

Each card on Pipeline shows its last step, and opens to show the ones before. The company's own page has the whole
timeline, with "by ENQOR" on what ENQOR did itself.

## Answers
**Today → Answers** lists who wrote back, with their words and an answer ready to edit. It goes out on the operator's own
press, in the same conversation, to whoever wrote.

ENQOR looks in Gmail only while the operator has Answers open, or starts emails with follow-ups due. It searches for mail
from the companies emailed, mail with our subject, and bounces, and opens nothing else. An answer moves the company to
Replied, so no follow-up goes out. A plain "no thanks", "not interested", "unsubscribe" or "stop emailing me" is taken as a
no. A bounce for good moves the company to Lost. Anything that could be read two ways is Replied and asked on screen.

Without the permission, the operator marks answers by hand on the same page.

**Permission.** Finding answers needs `gmail.readonly`: the smaller `gmail.metadata` can't search or show their words. Google
calls it restricted, which normally means a review. Personal mode needs no review, but Google's help doesn't name restricted
permissions there, so this is only known once the operator connects. If Google refuses it, sending still works.

**Ready answers** are fixed text in `answers.ts` with the terms from /pricing and /refunds: how it works, price, keeping the
number, cancelling. An AI-written one isn't built. It needs a paid Anthropic account, and would cost about 1 cent an answer
(1,500 tokens in, 300 out at Opus 5.6 prices; an estimate, never run).

Compared: marking by hand needs no permission, but it's a daily chore. Answers going to an address at enqor.site would need
that mailbox first, and moves the conversation away from the Gmail they wrote to.
