# ENQOR design system

> **Current direction (2026-12-03, owner-approved): telli-led.** This section overrides anything
> below that conflicts with it. Use telli as a *design language* only: never copy its logo, name,
> illustrations, icons, screenshots or copy, and never imply a connection.

## Direction at a glance

- **Canvas:** warm off-white `#fcfaf5` (`--ground`), tone step `#f5f2ea` (`--paper`), white cards.
  Borders `#e7e3da` (`--line`). No drop shadows; depth comes from tone, 1px lines and the hero haze.
- **Ink:** `#252525`; muted `#5c5757`; faint `#7d7777` (meta only).
- **One accent: blue `#1450e6`** (hover `#0f40c0`, text `#1246cc`, tint `#eaf0fd`). Reserved for primary
  actions, links and interactive highlights. Legacy token names `--green` / `--green-text` / `data` /
  `action` now hold the blue. Status colours (urgent red, waiting orange, success green) stay semantic.
- **Type:** **Instrument Sans for everything**, headings included (owner rejected Newsreader and Bricolage). Headings weight 500, tracking about -0.025em. No serif, no monospace.
- **Visuals over words:** show the process with illustrated, animated SVG/CSS scenes, diagrams, mini UI,
  icons and charts; keep labels tiny. Static final frame under `prefers-reduced-motion`.
- **Halftone texture:** CSS dot patterns (radial-gradient + mask fades) inside hazes, feature panels,
  closing band and the footer wordmark. Never behind body text. No raster images.
- **Shapes:** buttons, badges, chips, counters, segmented controls = **pills** (999px). Inputs 8px.
  Cards, tiles, chat bubbles 8–12px.
- **Buttons (owner choice):** keep their colours (primary blue, secondary white, charcoal ink). All share one glassy edge:
  1px outline, darker 2px top edge, soft white sheen gradient (see `.sq-btn` in site.css and `btn-*` in globals.css).
- **Every visual must mean something:** no decorative blobs/orbs. Icons and drawings show a real step, source, job or state.
- **Layout language:**
  - Centred grotesque hero over a soft CSS colour haze (blurred sky-blue / peach / lilac radial
    gradients). No pictures.
  - Content framed by thin vertical guide lines at the container edges, with sections separated
    by 1px dividers.
  - Bordered grids with 1px cell dividers.
  - Split feature panels with soft gradient fills (peach, lilac, blue) holding small floating
    UI chips.
  - A small floating pill dock at the bottom of the viewport for the main CTA.
  - Kicker labels in small caps-spaced sans above section heads.
- **Auth (login, onboarding):** dark. Charcoal page `#1b1b1b` and a rounded `#1f1f1f` card panel.
  Blue pill button, dark pill inputs, a haze/ENQOR example panel on the right.
  Onboarding uses a "Step N of M" header.
- **App:** stays on the warm light canvas. Light white sidebar, pill nav items, page titles in Instrument Sans,
  white cards on `#fcfaf5`.
- **Rules kept:** no invented customers, logos, testimonials, ratings or stats; facts must match
  `docs/PRODUCT_FACTS.md`; sample data labelled as example.

---


One system for the marketing site and the app. Base language: white, black type, green accent,
soft rounded corners, 12px bordered containers, pastel technical canvas. (Owner feedback 2026-12-03:
no square corners, no monospace, a typeface with more character, a light clean sidebar.) Patterns
borrowed from the other references are listed at the end of each section.

## Tokens

| Role | Value | Use |
| --- | --- | --- |
| ground | `#ffffff` | Page background |
| paper | `#f7f8f6` | Alternate section background, raised rows, hover |
| ink | `#000000` | Headlines, body text, primary buttons |
| muted | `#4b5058` | Secondary text |
| faint | `#6b7079` | Meta text, timestamps, labels (still 4.5:1 on white) |
| line | `#e5e7eb` | Card borders, dividers, table rules |
| control | `#d1d5db` | Input borders |
| green | `#0f8641` (text `#0d7a3b`) | The one accent: active states, links in data, bullets, chart highlight |
| lime | `#19e76e` | Live/success dot only |
| soft | `#e3eae1` | Secondary button fill, selected chips |
| mint | `#eef4ec` | Info badge fill, highlighted rows |
| seafoam | `#90b8a4` | Timelines, progress tracks (from Kelp) |
| pastels | `#e3eae1` `#dcebf7` `#f4ead8` `#e6f4d7` `#f3e4dc` | Canvas tiles only |
| urgent | `#c4232f` on `#fdecee` | Urgent, failed, late |
| waiting | `#b35f12` on `#fbeedd`, dot `#ed9b54` | Waiting / held (Copy Haste orange) |
| night | `#000000` / `#111111` | One black band per marketing page (AutoRouter, Lastgap) |

App tokens live in `src/app/globals.css` as Tailwind colours: `ground, surface, raised, line, rule,
control, ink, muted, faint, action, data, lime, dusk (= soft), mint, positive, negative, warning`
plus their `-bg` variants. Marketing tokens live in `src/app/(marketing)/site.css` as CSS variables
under `.lp`.

## Type

Instrument Sans for everything (`--font-sans-face`). No monospace anywhere: indices, timecodes and
numbers use the same sans with `tabular-nums`. Keep heading tracking modest (about -0.02em).

| Step | Size / leading / tracking | Weight |
| --- | --- | --- |
| display | clamp(56px, 7.4vw, 112px) / 0.98 / -0.045em | 500 |
| h-md (section) | clamp(36px, 4vw, 56px) / 1.04 / -0.035em | 500 |
| h-sm | 24px / 1.2 / -0.02em | 500 |
| h-xs | 18px / 1.3 / -0.01em | 500 |
| lead | 18px / 1.5 | 400 |
| body | 16px marketing, 15px app / 1.5 | 400 |
| small | 13px / 1.4 | 400 |
| app page title | 28px / 1.15 / -0.03em | 500 |

## Shape and depth

- Buttons, inputs, tabs, segmented controls, chips: **8px radius**. Badges: **6px**. Capsules, meters, count pills: fully round.
- Cards, panels, canvases: **12px radius**, 1px `line` border. Never `rounded-none` / `border-radius: 0`.
- Segmented control: soft grey track with 3px padding, selected item black, 7px radius.
- No drop shadows. The only lift is the white halo `0 0 0 10px rgb(255 255 255 / .7)` on cards floating over a pastel canvas.
- Separation by 1px borders and tone (`paper`), never by blur.

## Controls

- Primary button: black, white text, 8px radius, 36px tall (44px on marketing heroes and forms), `pr-3 pl-3.5`.
- Secondary: `soft` fill, black text. Danger: white with red border and text.
- Link: black text, underline on hover (marketing) / `link` utility (app).
- Segmented control (Launchese): soft track, rounded items, selected = black fill.
- Tabs: bordered row (product switcher) or underline tabs (app filters).

## Marketing patterns (classes in site.css)

`.wrap` frame · `.sq-btn .sq-btn-dark .sq-btn-soft .sq-btn-lg` · `.badge .badge-hot .badge-ok .badge-warn` ·
`.dot .dot-hot .dot-live .dot-wait` · `.h-display .h-md .h-sm .h-xs .lead .faint .mono` ·
`.sec` (section rhythm, 120px top) · `.sec-head` (h-md left, lead right) · `.card` (8px bordered) ·
`.canvas` + `.tiles` + `.t0…t4` (pastel canvas) · `.float` (halo card) · `.band-night` (black band) ·
`.band-soft` (green-grey band) · `.capsule` (announcement) · `.chips .chip` · `.strip` (numbered stats) ·
`.qa` (FAQ row) · `.frag` (cropped app fragment, mark root with `data-ui`).

Borrowed: product switcher + stats strip (Baseten); full app preview + calculator + plan cards (Tuff);
announcement capsule + black band + chip row (AutoRouter); board columns (Copy Haste); two-column proof
hero + numbered process (Lastgap); problem/evidence pairs + findings panel (Kelp); four-pillar matrix +
use-case bands with transcripts + trust band + mega footer (telli); segmented control + Recommended tag (Launchese);
link list (Vansita).

## App patterns

- Shell: light 248px white sidebar: wordmark, org row (initials tile, no box), soft search field,
  "Workspace" nav of rounded pills (active = light grey fill) with round count pills, account row with
  sign-out icon at the bottom. No boxed cards inside the sidebar.
- Page header: title (28px), one finding sentence, actions right.
- KPI strip: bordered container split by 1px lines, label 13px faint, value 32px tabular.
- Tables: 1px row rules, 13px faint column heads, hover `paper`.
- Board (Copy Haste): columns per status, cards 8px bordered, column header with count.
- Lead detail (Kelp): split board, conversation timeline left, review panel right with findings and timecode chips.
- Charts: SVG, bars square, one green highlight, others `seafoam`/`#d6dcd4`; no gridlines except a baseline.
- Empty states: dashed 1px `control` border, one sentence, one action.

## Content rules

- Never invent customers, logos, testimonials, ratings or business statistics.
- Product facts must match the code (`src/lib/settings.ts`, `src/lib/workflows/*`).
- Sample data inside interface fragments uses fictional names and 555 numbers and is labelled "example" where it shows business results.
