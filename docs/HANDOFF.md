# Handoff brief: two sessions building ENQOR side by side

Two Claude sessions share this repo and split the remaining work in half.

- **Session A** built Modules 1–4.
- **Session B** is you.

Read this whole file before touching anything. It covers who owns what, which files each session may edit, how the owner likes to work, how to run and check the app, and the stages every task goes through.

---

## 1. What ENQOR is

A missed-call and lead-conversion system for HVAC businesses. It captures every enquiry (calls, texts, web forms, email), replies instantly, chases the team until someone calls back, follows up automatically, tracks quotes and visits, and reports what was recovered.

- **Stack:** Next.js 15.5 App Router, React 19, Tailwind v4 (custom `@utility` classes in `src/app/globals.css`), server actions, Supabase (Postgres plus row-level security), vitest.
- **Plan:** [docs/IMPLEMENTATION.md](IMPLEMENTATION.md), with 7 modules, a Reliability track (R), a Design track (D) and a Launch track (L).
- **What the product actually does:** [docs/PRODUCT_FACTS.md](PRODUCT_FACTS.md). Copy may only claim what is in that file.
- **Done (Session A, awaiting the owner's OK):**
  - 1.1 Customers, 1.2 Assignment, 1.3 Tasks, 1.4 Visits (`/schedule`)
  - 2 Missed-call recovery
  - 3 Sequence editor, urgent replies, inbound email
  - 4 Escalation ladder and on-call schedule

---

## 2. The split

The remaining work is split so each session mostly owns different files.

| Session A (the original session) | Session B (you) |
|---|---|
| **Module 5: Quotes.** 5.1 quotes table and panel on the lead page, 5.2 pipeline, 5.3 quote follow-up sequences | **Module 7: Integrations.** 7.1 outgoing webhooks (pick events, URL, signed payloads, delivery log, retries), 7.2 API keys per business (create / revoke) for the enquiries endpoint, 7.3 first CRM connector (**ask the owner which CRM**), 7.4 Integrations page |
| **Module 6: Analytics.** 6.1 funnel and trends, 6.2 per-employee table, 6.3 quote win rate and pipeline value, 6.4 ROI card, 6.5 weekly owner email | **R.3** Credential storage per business (encrypted, never sent to the browser) |
| **R.1** Audit log (settings, team, deletions) | **R.4** Operator console (for us, across businesses) |
| **R.2** Finer permissions | **D.4** Activity page redesign |
| **R.5** Error monitoring | **D.6** Dark login and sign-up |
| **D.2** Lead detail redesign | **D.7** Onboarding |
| **D.3** Reports redesign (goes with Module 6) | **D.8** Public enquiry form `/f/[key]` |
| **D.5** Settings visual pass | **D.9** Phone pass on every screen (last, after both sessions finish their screens) |
| | **L.4 / L.5 paperwork** (deploy guide, privacy policy and terms drafts) once the owner gives the inputs |

**Suggested order for you:**
1. Module 7 (7.2 → 7.1 → 7.4 → 7.3)
2. R.3
3. R.4
4. D.6
5. D.8
6. D.7
7. D.4
8. D.9

You may start with D.6 if the owner prefers a quick visual win first. L.1–L.3 (billing, live Twilio, live email) wait for the owner's accounts, so ask before starting them. The marketing site (`src/app/(marketing)/`) isn't assigned, so ask before touching it.

---

## 3. File ownership: how we avoid stepping on each other

### Session A's files (don't edit)
- `src/lib/workflows/engine.ts`, `runner.ts`, `rules.ts`
- `src/lib/settings.ts`, `src/lib/types.ts`
- `src/app/(app)/actions.ts`
- `src/app/(app)/settings/page.tsx` and `settings/_components/*`
- `src/app/(app)/leads/**`, `src/app/(app)/reports/**`
- The existing API routes `src/app/api/twilio/**`, `api/email/**`, `api/cron/**`, `api/enquiries/**`
- `tests/workflow.test.ts`, `tests/rules.test.ts`, `tests/fake-db.ts`
- `docs/IMPLEMENTATION.md`, `docs/PRODUCT_FACTS.md`

### Session B's files (you own these)
- **Integrations:**
  - New code under `src/lib/integrations/` (webhooks, api-keys, crm, credentials, its own types).
  - New routes under `src/app/api/` (new folders only).
- **New pages:**
  - `src/app/(app)/integrations/` (page, `_components`, and **its own `actions.ts`**)
  - The operator console in its own route group (e.g. `src/app/(ops)/ops/`), with its own `actions.ts`
- **Design-track screens:**
  - `src/app/(app)/activity/**`
  - `src/app/login/**`, `src/app/auth/**`
  - `src/app/onboarding/**`
  - `src/app/f/**`
- **Your own tests:** `tests/integrations.test.ts`, `tests/ops.test.ts`, and so on.
  - You may *import* `tests/fake-db.ts`. If it needs a new capability, copy what you need into your own helper or ask Session A.

### Shared files: small additive edits only
Re-read these just before editing, keep the change to a few lines, and say in your report that you touched them:
- `src/components/nav-link.tsx` and `src/app/(app)/layout.tsx` (adding your nav item)
- `src/app/globals.css` (new utilities at the end only)
- `package.json` (new dependencies: tell the owner)

### Hooks into Session A code
Webhooks need to fire when things happen (lead created, booked, lost, and so on). **Don't edit the engine.**
1. Write a single entry point, e.g. `export async function emitIntegrationEvent(orgId, event, data)` in `src/lib/integrations/events.ts`.
2. Make it safe to call (never throws, queues its own work).
3. Ask the owner to tell Session A: "wire emitIntegrationEvent into logEvent." Session A adds the call.

The same goes for **API keys on the enquiries endpoint** (7.2): write `verifyApiKey(req)` in your folder and ask Session A to call it from `api/enquiries/route.ts`. It also covers a link to the Integrations page from Settings.

**Org settings:** don't add keys to `org.settings` / `src/lib/settings.ts`. Keep integration config in your own tables.

### Database migrations
- Both sessions apply migrations to the **same local database**, so migrations must only add things: new tables and columns, never renames or drops of existing ones.
- **Session A** uses timestamps starting `2026120…`. **Session B uses timestamps starting `2026121…`** (e.g. `20261210000000_integrations.sql`) so names never collide.
- Never edit an existing migration.
- Apply with:
  ```
  wsl -d Ubuntu -- docker exec -i supabase_db_enqor-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/<file>.sql
  ```
- Every new table needs RLS (copy the pattern from `20261204030000_appointments.sql`).

### Docs
Don't edit `IMPLEMENTATION.md` or `PRODUCT_FACTS.md`. Put your notes in **`docs/SESSION_B_NOTES.md`** (what's built, how it works, what the owner must supply), and Session A will fold them in.

### Git
- The repo is on GitHub (`Leons-Lab/ENQOR`, branch `main`).
- Commit **only when the owner asks**, and only your own files (`git add <paths>`, never `git add -A`).
- Never revert, reformat or stash files you didn't change.

---

## 4. How the owner works (follow exactly)

- **Step by step, with approval:**
  - Propose each task (what you'll build, and for visual work 2–3 screenshot options with a recommendation), then wait for **"go"**.
  - After building, report with screenshots and wait again.
- **One agent at a time.** Never spawn parallel subagents.
- **Docker only through WSL:** `wsl -d Ubuntu -- docker ...`. **Never** start or use Docker Desktop.
- **Never invent** customers, logos, testimonials, ratings or stats. Prices are clearly samples.
- **Never reproduce** telli's (or any brand's) assets or copy. The owner uses telli as a taste reference only.
- **Privacy:**
  - Never put the owner's name, email or business details into external requests.
  - The local database contains the owner's own real organisation ("River Heating and Air"). Don't use it, show it or expose it.
  - Test with **"Rivera Heating & Air"**.
- **Reports** are short and plain: what changed, what you checked, what's left, the next step, and the files you touched.

### Design rules
- **Font:** Instrument Sans only.
- **Buttons:** coloured pill buttons with a glassy top edge (`.btn-primary`, `.btn-secondary`, `.btn-sm` in `globals.css`).
- **Texture:** halftone dots (`.halftone-corner`), used where it means something.
- **Visuals over words:** icons, rings, trails and tiles instead of paragraphs. No meaningless decoration.
- **Our own components, never browser defaults:**
  - Dropdowns: `src/components/select.tsx` (`Select`, which posts through a hidden input and supports `submitOnChange` and `onChange`).
  - Tiles and badges: `StatTiles` and `Badge` in `src/components/ui.tsx`.
  - Avatars: `AssigneeAvatar` / `LeadAvatar` in `src/app/(app)/leads/_components/shared.tsx` (import them; don't edit).
- **Sidebar icons:** colour-tile icons in `src/components/nav-link.tsx` (Leads orange, Tasks yellow, Schedule teal, Customers blue, Reports green, Activity purple, Settings grey). Pick a new colour for Integrations.
- **Panels:** `rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]`. Tile tones are `.tile-wait/-late/-new/-money/-calm/-repeat`.
- **Settings-style forms:** look at `src/app/(app)/settings/page.tsx` (Section / Panel / Footer / RuleRow) and copy the pattern into your page rather than importing from it.
- Use the `design-taste-frontend` skill for screens (it has an app-screen run and a screenshot inspector). Use `dataviz` for any chart.
- **Secrets in the UI** (API keys, webhook secrets, credentials): show them once when they're created, store only a hash or the encrypted value, and display the last 4 characters afterwards.

---

## 5. Running and checking the app

The **dev server is too slow** here (2–3 minute compiles), so use a **production build**. Each session has its **own build folder and port**:

| | Build folder | Server | Signed-in proxy |
|---|---|---|---|
| Session A | `.next` | `:4000` | `:4100` |
| Session B | `.next-b` | `:4001` | `:4101` |

**Session B build and start:**
```
NEXT_DIST_DIR=.next-b npx next build
NEXT_DIST_DIR=.next-b npx next start -p 4001     # run in the background
```
`next.config.ts` reads `NEXT_DIST_DIR`, and `.next-*` is ignored by git and tsc. **Never run a plain `npx next build`**, which would overwrite Session A's `.next`. Never kill anything on :4000 or :4100.

**Local Supabase** (already running in WSL; don't restart it):
- Container: `supabase_db_enqor-local`
- API: `http://127.0.0.1:54321`
- Mail inbox (Mailpit): `http://127.0.0.1:54324`
- SQL: `wsl -d Ubuntu -- docker exec supabase_db_enqor-local psql -U postgres -d postgres -Atc "select ..."`

**Test logins** (local only): `owner.test@example.com`, `admin.test@example.com`, `staff.test@example.com`, password `local-dev-only-pw`, all on Rivera Heating & Air.

**Browser helpers** are in `C:/Users/hp/AppData/Local/Temp/enqor-tools/`. **Copy them into `C:/Users/hp/AppData/Local/Temp/enqor-tools-b/` and edit the copies.**
- `proxy.mjs .env.local` logs in the owner and forwards `:4100 → :4000`, rewriting the Origin header (otherwise server actions fail with "Invalid Server Actions request"). In your copy, change it to `:4101 → :4001` with Origin `http://localhost:4001`.
- `proxy-role.mjs` does the same for the admin and staff roles.
- `shot-open.mjs <url> <selector|-> <out.jpg> [w] [h]` takes a headless-Chrome screenshot. If a selector is given, it scrolls to that element and clicks it first.
- `click-test.mjs <url> <selector> <out.jpg>`
- All of them use `C:/Users/hp/.claude/skills/design-taste-frontend/scripts/lib/cdp.mjs`.

**Demo mode:** SMS and email are simulated and logged on each lead. Settings → Demo tools can simulate a missed call, an inbound text and an inbound email for realistic data. For webhooks, test against a local receiver you start yourself (e.g. a tiny Node server on `:4199`), never a public service.

### Checks before every report
```
npx tsc --noEmit -p .              # clean
npx eslint src                     # clean, no warnings
npx vitest run                     # green (93 tests when this was written, plus yours)
NEXT_DIST_DIR=.next-b npx next build
```
If something fails in a Session A file, don't fix it. Tell the owner (Session A may be mid-change).

Then look at every screen you changed in the real built app at 1440 and 390 widths, and read the screenshots yourself before showing them.

---

## 6. The stages every task goes through

1. **Read.** Read the task here and in `docs/IMPLEMENTATION.md`, the files involved, and `PRODUCT_FACTS.md` for any copy.
2. **Propose.** Say what you'll build and which files and tables you'll add. For visual work, include 2–3 options as screenshots and recommend one. **Wait for "go".**
3. **Migration**, if needed: new tables only (`2026121…` timestamps), with RLS. Apply it and check with a `select`.
4. **Logic** in `src/lib/integrations/` (or your own folder), with server-side checks (the member's role, org scoping on every query).
5. **Tests** in your own `tests/*.test.ts`, covering the logic, including failures (bad key, revoked key, webhook 500 → retry, signature check).
6. **UI** with our own components and the design rules.
7. **Check:** tsc, eslint, vitest and build, then real-app screenshots at both widths, checking empty states, long names, plurals ("1 key" / "2 keys") and error states.
8. **Notes:** update `docs/SESSION_B_NOTES.md`.
9. **Report** with screenshots and the files touched (flag any shared or Session A files), propose the next task, and wait for "go".

### Gotchas we've hit
- **Bash heredocs** with quotes, backticks or `${…}` often fail in this shell. Write a script file with the Write tool (Python or Node) and run it.
- **Git Bash path mangling:** it turns arguments starting with `/` (e.g. `/leads/123`) into Windows paths. Pass IDs without the leading slash and build the URL inside the script.
- **Browser scripts:** wrap long node runs in `timeout 180 node …`. Inside `p.eval(...)`, pass values with `JSON.stringify`, not `process.argv`.
- **Screenshot timing:** after submitting a form, wait until the action finishes before navigating, or you'll capture the old page.
- **Panels holding a `Select`** must not use `overflow-hidden`, or the dropdown menu gets clipped.
- **Every server action** must start with `requireMember(...)`-style checks. Copy how `src/app/(app)/actions.ts` does it (read only).
