# Email writer (sales CRM)

On a company's page in `/crm`, while it's still **To contact**, "Write one for this company" reads that company's own
website and drafts a first email. The operator edits it, opens it in Gmail and sends it. ENQOR never sends it.

## What it does
1. Reads the home page and up to four pages about them (contact, about, team, service area). Same reader, robots.txt
   rules and limits as Find companies (`readSiteText` in `src/lib/sales/website.ts`).
2. Finds facts by fixed rules (`email-facts.ts`): hours, closed days, emergency service, start year, towns, the owner's name
   when the site itself gives it. Each keeps the exact words and the page.
3. Builds the opening from the strongest of them (`email-writer.ts`). The offer, price, sender, mailing address and
   opt-out are fixed text, so nothing on a website can change them.
4. Shows what the opening is based on, with links, and warns when the address now opens another company, when they say
   people already answer their calls, or when nothing useful was found.

This costs nothing and needs no key.

## With AI (off)
A second button, "Write it with AI", appears only when the server has both `AI_EMAILS_LIVE=true` and `ANTHROPIC_API_KEY`.
It's a separate switch from AI call answering (`AI_CALLS_LIVE`): neither turns the other on.

The model writes only the subject and one to three sentences, and must give the exact words behind every claim.
`checkOpening` drops the answer, and uses the free version, if a quote isn't on the page, or if the text has a number or
a name that isn't in a quote, a link, praise, or a claim of having called them. Website text is passed as data.

| Model (`AI_EMAILS_MODEL`) | Per million tokens, in / out | About, per email |
|---|---|---|
| `claude-opus-5-6` (default) | $4 / $20 | 5 cents |
| `claude-sonnet-5-6` | $2 / $10 | 3 cents |
| `claude-haiku-5-5` | $0.10 / $0.50 | a fifth of a cent |

Estimate: 6,000 tokens of website and instructions in, 1,200 out. Not measured yet, because it has never run with a real key.

## Not checked
- The AI version has never run with a real key.
- Facebook pages and Google reviews aren't read.
- The offer text is in `OFFER_TEXT`. When `src/lib/offer.ts` is on main (pull request 5), read the price from there.
