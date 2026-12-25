# Email writer (sales CRM)

On a company's page in `/crm`, while it's still **To contact**, "Write one for this company" reads that company's own
website and drafts a first email. The operator edits it, opens it in Gmail and sends it. For sending a day's worth, one
after another, see `DAILY-EMAILS.md`.

## What it does
1. Reads the home page and up to four pages about them (contact, about, team, service area). Same reader, robots.txt
   rules and limits as Find companies (`readSiteText` in `src/lib/sales/website.ts`).
2. Finds facts by fixed rules (`email-facts.ts`): hours, closed days, emergency service, start year, towns, the owner's name
   (`owner-name.ts`). Each keeps the exact words and the page.
3. Builds the opening from the strongest of them (`email-writer.ts`). The offer, price, sender, mailing address and
   opt-out are fixed text, so nothing on a website can change them.
4. Shows what the opening is based on, with links, and warns when the address now opens another company, when they say
   people already answer their calls, or when nothing useful was found.

This costs nothing and needs no key.

## The owner's name
The greeting uses a name only when the company's own words tie it to the role: beside a title ("Dan Hale, Owner"), in a
sentence ("started in 2002 by Dan Hale", "owned and operated by brothers Dan and Mike Hale", "our owner, Dan"), or under
a letter from the company. Someone called the owner today beats a buyer, and a buyer beats a founder.

It stays with "Hi there" when there's doubt: names in reviews, staff, a former or retired owner, a founder from more than
30 years ago, any sign of a handover (a son took over, second generation, new ownership), two different founders, another
business's owner, or a web address that now opens another company. Inside a sentence the first name must also be on a list
of common US first names, so an uncommon one is missed on purpose. The name, its exact words and the page are always
shown, so the operator can check it.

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

The offer text is in `src/lib/sales/first-email.ts`, shared with the "First email" template, and its price comes from `src/lib/offer.ts`.
