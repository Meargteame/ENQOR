# Adding company lists (sales CRM)

**Find companies → Add a list**: pick a type of business and all of the US or one state, see what was found, then keep it or throw it away. Kept lists get their own filters and counts. The heating and cooling list comes with the app and isn't touched.

## Set up once
1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Repository access: **Only select repositories → ENQOR**. Permissions: **Actions: Read and write**, nothing else.
2. Vercel → ENQOR → **Settings → Environment Variables**: add it as `GITHUB_LISTS_TOKEN` for Production, then redeploy.

When the key runs out, the page says so. Make a new one and replace the value. Lists you already have keep working without it.

## How it runs
1. "Find them" starts `.github/workflows/company-list.yml`. It runs `scripts/build-company-list.py` on Overture's newest release (open data, see `data/hvac/README.md`), about half a minute for the whole US.
2. The page asks GitHub every few seconds, fetches the finished file and saves it in a private Supabase Storage bucket, `company-lists`, which the app makes the first time. No database change.
3. The job has no keys and can't write anywhere. Its file is deleted from GitHub after a day.

| Limit | |
|---|---|
| Jobs | one at a time, 10 in 24 hours, 15 minutes each |
| Lists | 20, up to 100,000 companies each. Bigger ones ask for a state |
| Cost | none. GitHub's jobs are free for a public repository, and 2,000 minutes a month for a private one (about a minute a list). Supabase's free plan has 1 GB of storage, and 50,000 companies take about 3 MB |

**While the repository is public,** anyone can see which lists were made, and a signed-in GitHub user can download a finished file for that day. It holds only public business details.

## What's in a list
Same rules as the first one: open businesses with a phone or website. National chains (20 or more with the same name or website across the US), street addresses and personal-looking emails are left out. Types are in `src/lib/sales/kinds.json`. For anything else, every word typed has to be in the company's name or in Overture's category for it, so check "What they are" before keeping it.

## Emails to other kinds of companies
Companies added from these lists carry the list's name as their source and tag. The email writer then leaves out furnaces and ACs, and says to check the email, because the page it links to is written for heating and cooling companies. The saved templates still talk about HVAC, so change those by hand.

## Why not from the app itself
Reading Overture directly from Vercel would need a large new database package inside the app, for the same result. The GitHub job already existed and was proven on the first list.
