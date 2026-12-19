# ENQOR Design System

The single reference for how ENQOR looks. Every value here comes from the live code (`src/app/globals.css`, `src/components/*`, and the Leads, Reports, lead page and Settings screens).

---

## 1. Principles
- A light, calm work tool: warm off-white page, near-black ink, one blue for actions.
- Colour always means something (a category or a state). No decorative blobs.
- Show it, don't write it: icon tiles, bars, timelines and real numbers.
- Pills for buttons, badges and switches. Soft corners everywhere, never square.
- The halftone dot texture is the one signature texture.
- One font, Instrument Sans. No monospace; numbers use tabular figures.
- Never invent customers, logos, testimonials, ratings or stats. Example prices are samples only.
- Never copy another brand's assets, icons or copy.

---

## 2. Font

```ts
// app/layout.tsx
import { Instrument_Sans } from "next/font/google";
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans-face", display: "swap" });
// <html className={sans.variable}>
```

| Use | Size / line | Weight | Letter spacing | Colour |
|---|---|---|---|---|
| Page title | 32px / 1.1 | 400 | -0.02em | ink |
| Section title | 18px / tight | 500 | -0.015em | ink |
| Card title (h2) | 16px | 500 | -0.01em | ink |
| Body | 15px / 24px | 400 | -0.006em | ink |
| Hint / secondary | 13–14px | 400 | — | muted |
| Field label | 13px | 500 | — | muted |
| Small / chart axis | 11–12px | 400 | — | faint |
| Big number | 28–34px / 1 | 500 | -0.02em | ink, tabular-nums |

```css
.num { font-variant-numeric: tabular-nums; }
```

---

## 3. Colour tokens

```css
@theme inline {
  --font-sans: var(--font-sans-face), ui-sans-serif, system-ui, sans-serif;
  --radius-md: 6px;
  --radius-lg: 12px;
  --radius-xl: 16px;

  /* Surfaces */
  --color-ground:   #fcfaf5;  /* page background */
  --color-surface:  #ffffff;  /* cards */
  --color-paper:    #f5f2ea;  /* footers, tracks, hover, chips */
  --color-raised:   #f5f2ea;
  --color-line:     #e7e3da;  /* borders */
  --color-rule:     #efebe3;  /* light dividers */
  --color-control:  #d6d1c6;  /* field borders, switch off */

  /* Text */
  --color-ink:   #252525;
  --color-muted: #5c5757;
  --color-faint: #7d7777;

  /* Action */
  --color-action:       #1450e6;  /* primary buttons */
  --color-action-hover: #0f40c0;
  --color-data:         #1246cc;  /* focus ring, switch on */
  --color-lime:         #19c46a;  /* "running / live" dot only */

  /* States */
  --color-positive: #0b6b34;  --color-positive-bg: #e4f4ea;
  --color-negative: #c4232f;  --color-negative-bg: #fdecee;
  --color-warning:  #9a5b00;  --color-warning-bg:  #fbeedd;
  --color-wait:     #ed9b54;
  --color-mint:     #eaf0fd;
  --color-dusk:     #ece8df;
  --color-bar:      #e3ded3;  /* quiet chart bars */
}

html { color-scheme: light; }
body {
  background: #fcfaf5; color: #252525;
  font-size: 15px; line-height: 24px; letter-spacing: -0.006em;
  -webkit-font-smoothing: antialiased;
}
::selection { background: #19c46a; color: #000; }
:focus-visible { outline: 2px solid #1246cc; outline-offset: 2px; }
```

### Category colours
Use the same colours everywhere: the lead journey, Reports, the Settings icons and the event pills.

| Category | Background | Icon / text |
|---|---|---|
| Enquiry, sources, urgent | `#fbeedd` | `#9a5b00` (orange) |
| Automatic reply, follow-ups, messages | `#efe9fb` | `#5b3cc4` (lilac) |
| People, status, call, team | `#dbe6fb` | `#1246cc` (blue) |
| Quote | `#ecf3d2` | `#557200` (olive) |
| Visit, hours | `#d9f1ef` | `#0f6e66` (teal) |
| Booked, won | `#e4f4ea` | `#0b6b34` (green) |
| Danger, stop | `#fdecee` | `#c4232f` (red) |
| Neutral | `#f5f2ea` | `#5c5757` |

### Conversation bubbles (lead page)
| Who | Background | Text |
|---|---|---|
| Customer | `#ffffff` + 1px `#e7e3da` | ink |
| Automatic message | `#eaf0fd` (with bolt icon) | ink |
| Team member | `#1450e6` | white |

---

## 4. Buttons
Every button is a pill and keeps its own colour. All of them share the glassy top edge.

```css
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  height: 36px; padding: 0 16px; border-radius: 9999px;
  font-size: 14px; font-weight: 500; white-space: nowrap; cursor: pointer;
  transition: background-color .15s;
}
.btn:disabled { opacity: .5; cursor: not-allowed; }
.btn:active   { transform: translateY(1px); }

/* Primary: blue pill, glass sheen, dark top edge */
.btn-primary {
  background-color: #1450e6; color: #fff;
  background-image: linear-gradient(to bottom, rgb(255 255 255 / .22), rgb(255 255 255 / 0) 65%);
  box-shadow: inset 0 0 0 1px rgb(10 44 138 / .5), inset 0 2px 0 #0a2c8a;
}
.btn-primary:hover { background-color: #0f40c0; }

/* Secondary: white pill, ink top edge */
.btn-secondary {
  background: #fff; color: #252525;
  box-shadow: inset 0 0 0 1px #e7e3da, inset 0 2px 0 #252525;
}
.btn-secondary:hover { background: #f5f2ea; }

/* Danger outline: white pill, red top edge */
.btn-danger {
  background: #fff; color: #c4232f;
  box-shadow: inset 0 0 0 1px #e7e3da, inset 0 2px 0 #c4232f;
}
.btn-danger:hover { background: #fdecee; }

/* Solid danger (Emergency stop only) */
.btn-danger-solid { background: #c4232f; color: #fff; }
.btn-danger-solid:hover { background: #a51d27; }

/* Small size */
.btn-sm { height: 32px; padding: 0 14px; font-size: 13px; }

/* Text link */
.link { color: #252525; text-decoration: underline; text-decoration-color: #d6d1c6; text-underline-offset: 4px; }
.link:hover { text-decoration-color: #252525; }
```

Rules:
- Use one primary button per area.
- A button icon is 13–14px, uses `currentColor`, and has an 8px gap to the label.
- "Add" buttons are secondary pills with a plus icon.

---

## 5. Cards and containers

```css
/* Panel: the standard white box */
.panel { background: #fff; border: 1px solid #e7e3da; border-radius: 12px; }
.card  { /* .panel + */ padding: 24px; }

/* Panel footer (save row) */
.panel-footer {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 20px; background: #f5f2ea; border-top: 1px solid #e7e3da;
  border-radius: 0 0 11px 11px; font-size: 13px; color: #7d7777;
}
/* Rows inside a panel: padding 16px 20px, divided by 1px #e7e3da */
/* Panel header: title 16px/500 left, small aside (legend, switch) right, padding 16px 20px */

/* Stat tile: tinted number card, the colour carries the meaning */
.tile {
  position: relative; overflow: hidden; border-radius: 18px;
  padding: 18px 20px 20px; min-height: 132px; display: flex; flex-direction: column;
}
.tile-new    { background: linear-gradient(135deg, #eaf0fd, #dbe6fb); } /* new, counts */
.tile-money  { background: linear-gradient(135deg, #e4f4ea, #d6eedf); } /* money, booked */
.tile-repeat { background: linear-gradient(135deg, #f1ecfc, #e6dcfa); } /* recovered, automatic */
.tile-wait   { background: linear-gradient(135deg, #fbeedd, #f9e2d2); } /* waiting, past target */
.tile-late   { background: linear-gradient(135deg, #fdecee, #f8dcdf); } /* late, urgent */
.tile-calm   { background: linear-gradient(135deg, #f5f2ea, #efebe3); } /* fine, neutral */
/* Tile content, top to bottom: 28px round icon → label 13px muted → number 34px/500 → hint 12px (+ change vs last period) */

/* Waiting-lead card */
.wait-card      { position: relative; border-radius: 18px; background: #fff; box-shadow: 0 0 0 1px #e7e3da; }
.wait-card-late { background: linear-gradient(180deg, #fff6f6, #fff 60%); }
```

- No drop shadows anywhere. Depth comes from 1px borders and tints.
- Panels that hold dropdowns must not use `overflow: hidden`.

---

## 6. Halftone texture (the signature)

```css
.halftone-corner {
  position: absolute; inset: 0; pointer-events: none;
  background-image: radial-gradient(circle, rgb(37 37 37 / .13) 1px, transparent 1.4px);
  background-size: 7px 7px;
  -webkit-mask-image: radial-gradient(120% 90% at 100% 0%, #000 0%, transparent 55%);
          mask-image: radial-gradient(120% 90% at 100% 0%, #000 0%, transparent 55%);
}
```

Put `<span class="halftone-corner" aria-hidden></span>` as the first child of a tile or panel that has `position: relative; overflow: hidden`. Use it on stat tiles and on headline panels: the funnel, the journey and the week chart.

---

## 7. Form fields

```css
.input {
  display: block; width: 100%; height: 36px; padding: 0 12px;
  border: 1px solid #d6d1c6; border-radius: 8px; background: #fff;
  font-size: 15px; color: #252525; transition: border-color .15s;
}
.input::placeholder { color: #7d7777; }
.input:hover    { border-color: rgb(37 37 37 / .4); }
.input:focus    { border-color: #252525; outline: none; }
.input:disabled { background: #f5f2ea; color: #7d7777; cursor: not-allowed; }
.textarea { height: auto; padding: 8px 12px; line-height: 24px; }
.label    { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 500; color: #5c5757; }

/* Number with a unit: [ 15 | min ] */
.unit-input { display: flex; width: max-content; height: 36px; border: 1px solid #d6d1c6; border-radius: 8px; overflow: hidden; background: #fff; }
.unit-input input { width: 76px; padding: 0 12px; text-align: right; font-size: 15px; font-variant-numeric: tabular-nums; }
.unit-input span  { display: flex; align-items: center; padding: 0 12px; background: #f5f2ea; border-left: 1px solid #e7e3da; font-size: 13px; color: #5c5757; }
```

The dropdown (`Select`) is a custom component: an input-style trigger, a white menu with a 1px border and 12px corners, and an option list where each option can show a hint line and an icon or avatar.

---

## 8. Badges, chips, pills and switches

```css
/* Badge */
.badge { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 9999px; font-size: 12px; font-weight: 500; white-space: nowrap; }
.badge-info     { background: #eaf0fd; color: #1246cc; }
.badge-positive { background: #e4f4ea; color: #0b6b34; }
.badge-negative { background: #fdecee; color: #c4232f; }
.badge-warning  { background: #fbeedd; color: #9a5b00; }
.badge-dusk     { background: #ece8df; color: #5c5757; }
.badge-neutral  { background: #f5f2ea; color: #5c5757; }

/* Status pill with a dot ("Open now", "Automation running") */
.status-pill { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px; border-radius: 9999px; font-size: 12px; font-weight: 500; }
.status-pill::before { content: ""; width: 6px; height: 6px; border-radius: 9999px; background: currentColor; }
.live-dot { width: 8px; height: 8px; border-radius: 9999px; background: #19c46a; }

/* Segmented switch (Per day / Per week, Messages / Everything) */
.segmented { display: flex; padding: 3px; border-radius: 9999px; background: #f5f2ea; }
.segmented > * { height: 28px; padding: 0 12px; border-radius: 9999px; font-size: 12px; color: #5c5757; cursor: pointer; }
.segmented > [aria-pressed="true"],
.segmented > :has(:checked) { background: #fff; color: #252525; box-shadow: 0 0 0 1px #e7e3da; }

/* Status chips on a lead: rounded pills in a 3-column (phone) / 6-column grid */

/* Toggle switch (over a real checkbox) */
.switch { position: relative; display: inline-flex; }
.switch input { position: absolute; opacity: 0; }
.switch-track { width: 36px; height: 20px; border-radius: 9999px; background: #d6d1c6; transition: background .15s; }
.switch input:checked + .switch-track { background: #1246cc; }
.switch-knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 9999px; background: #fff; transition: transform .15s; pointer-events: none; }
.switch input:checked ~ .switch-knob { transform: translateX(16px); }
.switch input:disabled ~ .switch-track { opacity: .5; }
```

CSS-only tabs (no JavaScript): radio inputs with a `:has()` rule on the parent, for example `.panel:has(#ot-week:checked) [data-day] { display: none; }`.

---

## 9. Navigation

```css
/* Sidebar item */
.nav-item { display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 6px; border-radius: 12px; font-size: 14px; color: #5c5757; }
.nav-item:hover { background: #f5f2ea; color: #252525; }
.nav-item[aria-current="page"] { background: #efebe3; color: #252525; font-weight: 500; }
.nav-count { min-width: 24px; padding: 0 8px; border-radius: 9999px; font-size: 12px; line-height: 20px; font-weight: 600; text-align: center; }

/* Sub-navigation (Settings): sticky list on desktop, group labels 12px faint */
.subnav-item { height: 36px; padding: 0 12px; border-radius: 8px; font-size: 14px; color: #5c5757; }
.subnav-item[aria-current] { background: #f5f2ea; color: #252525; font-weight: 500; }
/* On phones it becomes a scrolling chip row; the active chip is ink with white text */
```

---

## 10. Icons

There are two icon styles. Both are drawn in SVG by hand (no icon library) and both use round caps and round joins.

### A. Sidebar icons: duotone, 20×20
Each page has its own coloured tile. The icon is a soft 22% fill (BODY) with a 1.7px stroke on top (LINE).

```html
<span class="nav-tile" style="background:#fbe5d8;color:#b4561b" aria-hidden>
  <svg width="18" height="18" viewBox="0 0 20 20" stroke-linecap="round" stroke-linejoin="round">
    <g fill="currentColor" opacity="0.22" stroke="none"><!-- BODY --></g>
    <g fill="none" stroke="currentColor" stroke-width="1.7"><!-- LINE --></g>
  </svg>
</span>
```
```css
.nav-tile { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 9px; flex: none; }
.nav-item[aria-current="page"] .nav-tile {
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / .06), inset 0 2px 0 rgb(0 0 0 / .16); /* pressed-in edge */
}
```

| Page | Tile background | Icon colour |
|---|---|---|
| Leads | `#fbe5d8` | `#b4561b` |
| Customers | `#dbe6fb` | `#1246cc` |
| Schedule | `#d9f1ef` | `#0f6e66` |
| Quotes | `#ecf3d2` | `#557200` |
| Tasks | `#fbf0c9` | `#8a6100` |
| Reports | `#e4f4ea` | `#0b6b34` |
| Activity | `#ebe3fb` | `#5b3fa8` |
| Integrations | `#fbe3ec` | `#a12a5e` |
| Settings | `#efebe3` | `#4a4545` |

**Leads** (person with sound waves)
```html
<!-- BODY -->
<circle cx="8" cy="6.5" r="3.2"/><path d="M2 17c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6Z"/>
<!-- LINE -->
<circle cx="8" cy="6.5" r="3.2"/><path d="M2 17c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6Z"/>
<path d="M14.5 3.2a4.5 4.5 0 0 1 0 6.4M16.8 1.4a7.3 7.3 0 0 1 0 10"/>
```

**Customers** (house with person)
```html
<!-- BODY -->
<path d="M3 9.2 10 3.5l7 5.7V16a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16Z"/>
<!-- LINE -->
<path d="M3 9.2 10 3.5l7 5.7V16a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16Z"/>
<circle cx="10" cy="10.2" r="1.9"/><path d="M6.6 17.4a3.4 3.4 0 0 1 6.8 0"/>
```

**Schedule** (calendar with clock)
```html
<!-- BODY -->
<rect x="3" y="4" width="14" height="13" rx="2.5"/>
<!-- LINE -->
<rect x="3" y="4" width="14" height="13" rx="2.5"/><path d="M3 8.5h14M7 2v3.5M13 2v3.5"/>
<circle cx="10" cy="12.6" r="2.3"/><path d="M10 11.6v1.1l.7.5"/>
```

**Quotes** (document with $)
```html
<!-- BODY -->
<path d="M4.5 2h7.5l3.5 3.5V18h-11Z"/>
<!-- LINE -->
<path d="M4.5 2h7.5l3.5 3.5V18h-11Z"/><path d="M12 2v3.5h3.5"/>
<path d="M12 9.3c-.4-.6-1.1-.9-1.9-.9-1.1 0-1.8.6-1.8 1.3 0 1.8 3.8 1 3.8 2.8 0 .8-.8 1.4-2 1.4-.8 0-1.6-.4-2-1M10.1 7.4v1M10.1 13.9v1"/>
```

**Tasks** (calendar with tick)
```html
<!-- BODY -->
<rect x="3" y="3.5" width="14" height="14" rx="2.5"/>
<!-- LINE -->
<rect x="3" y="3.5" width="14" height="14" rx="2.5"/><path d="M3 8h14M7 1.8v3.4M13 1.8v3.4"/>
<path d="m7.2 12.6 2 2 3.8-4.2"/>
```

**Reports** (bars with trend line)
```html
<!-- BODY -->
<rect x="2.5" y="11" width="4" height="6.5" rx="1"/><rect x="8" y="7.5" width="4" height="10" rx="1"/><rect x="13.5" y="4" width="4" height="13.5" rx="1"/>
<!-- LINE -->
<rect x="2.5" y="11" width="4" height="6.5" rx="1"/><rect x="8" y="7.5" width="4" height="10" rx="1"/><rect x="13.5" y="4" width="4" height="13.5" rx="1"/>
<path d="M3 7.5 8.5 3.5l3 2 5-3.5"/>
```

**Activity** (bell ringing)
```html
<!-- BODY -->
<path d="M4.5 14.2V9a5.5 5.5 0 0 1 11 0v5.2l1.3 1.3H3.2Z"/>
<!-- LINE -->
<path d="M4.5 14.2V9a5.5 5.5 0 0 1 11 0v5.2l1.3 1.3H3.2Z"/><path d="M8.2 17.6a2 2 0 0 0 3.6 0"/>
<path d="M1.6 6.2a8 8 0 0 1 1.9-3.4M18.4 6.2a8 8 0 0 0-1.9-3.4"/>
```

**Integrations** (two linked blocks)
```html
<!-- BODY -->
<rect x="2" y="2.5" width="7" height="7" rx="2"/><rect x="11" y="10.5" width="7" height="7" rx="2"/>
<!-- LINE -->
<rect x="2" y="2.5" width="7" height="7" rx="2"/><rect x="11" y="10.5" width="7" height="7" rx="2"/>
<path d="M9 6h3.5a2 2 0 0 1 2 2v2.5M11 14H7.5a2 2 0 0 1-2-2V9.5"/>
```

**Settings** (gear)
```html
<!-- BODY -->
<path d="M8.6 1.8h2.8l.5 2.3 1.6.9 2.2-.8 1.4 2.4-1.7 1.6v1.6l1.7 1.6-1.4 2.4-2.2-.8-1.6.9-.5 2.3H8.6l-.5-2.3-1.6-.9-2.2.8-1.4-2.4 1.7-1.6V8.2L2.9 6.6l1.4-2.4 2.2.8 1.6-.9Z"/>
<!-- LINE -->
<path d="M8.6 1.8h2.8l.5 2.3 1.6.9 2.2-.8 1.4 2.4-1.7 1.6v1.6l1.7 1.6-1.4 2.4-2.2-.8-1.6.9-.5 2.3H8.6l-.5-2.3-1.6-.9-2.2.8-1.4-2.4 1.7-1.6V8.2L2.9 6.6l1.4-2.4 2.2.8 1.6-.9Z"/>
<circle cx="10" cy="9" r="2.6"/>
```

### B. In-app line icons: 16×16
Used for section headings, journey stops, stat tiles, event pills, funnel stages and buttons. They are line only, with no fill.

```html
<span class="icon-tile sm cat-enquiry" aria-hidden>
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
       stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="…"/></svg>
</span>
```
```css
.icon-tile    { display: grid; place-items: center; border-radius: 9999px; flex: none; }
.icon-tile.sm { width: 28px; height: 28px; }  /* tiles, funnel, journey: icon 13–14px */
.icon-tile.md { width: 32px; height: 32px; }  /* section headings: icon 15px */
.cat-enquiry { background: #fbeedd; color: #9a5b00; }
.cat-auto    { background: #efe9fb; color: #5b3cc4; }
.cat-people  { background: #dbe6fb; color: #1246cc; }
.cat-quote   { background: #ecf3d2; color: #557200; }
.cat-visit   { background: #d9f1ef; color: #0f6e66; }
.cat-booked  { background: #e4f4ea; color: #0b6b34; }
.cat-danger  { background: #fdecee; color: #c4232f; }
.cat-neutral { background: #f5f2ea; color: #5c5757; }
```

| Meaning | Category | Path `d` |
|---|---|---|
| Enquiry, inbox, sources | enquiry | `M2 9.5h3.2l1 1.8h3.6l1-1.8H14M2.6 9.5 4.3 3.6c.1-.4.5-.6.9-.6h5.6c.4 0 .8.2.9.6l1.7 5.9V12a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z` |
| Automatic, follow-ups (bolt) | auto | `M9 1.8 3.5 9h4L7 14.2 12.5 7h-4Z` |
| Message bubble | auto | `M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H6.5l-3 2.5V11H4a1.5 1.5 0 0 1-1.5-1.5Z` |
| Rules (list with arrow) | auto | `M3 4.5h10M3 8h6M3 11.5h8M12 8.5v5M9.5 11l2.5 2.5 2.5-2.5` |
| Person, reached | people | `M8 2.7a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2ZM2.8 13.8c.6-2.6 2.7-4.2 5.2-4.2s4.6 1.6 5.2 4.2` |
| Team (two people) | people | `M6 2.8a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6ZM1.8 13.5c.5-2.3 2.2-3.7 4.2-3.7s3.7 1.4 4.2 3.7M10.8 3a2.2 2.2 0 0 1 0 4.3M12.2 9.9c1 .6 1.8 1.9 2 3.6` |
| Bell, escalation | people | `M4 7a4 4 0 0 1 8 0c0 3 1.5 4.5 1.5 4.5h-11S4 10 4 7Zm2.5 6.5a1.6 1.6 0 0 0 3 0` |
| Lock, permissions | people | `M4 7.5h8a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1Zm1.5 0V5a2.5 2.5 0 0 1 5 0v2.5` |
| Business (shop) | people | `M2.5 13.5h11M3.5 13.5V6l4.5-3.5L12.5 6v7.5M6.5 13.5v-4h3v4` |
| Quote (document) | quote | `M4 1.8h5.5L12.5 5v8.2a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1ZM9.3 1.8V5h3.2` |
| Clock, hours, time to reach | visit | `M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z` |
| Booked (tick) | booked | `m3.5 8.5 3 3 6-7` |
| Urgent (warning) | enquiry | `M8 2.5 14 13H2Zm0 4v3m0 1.8v.2` |
| Emergency stop | danger | `M5.5 2h5L14 5.5v5L10.5 14h-5L2 10.5v-5ZM6.2 6.2h3.6v3.6H6.2Z` |
| Play, demo | neutral | `M5 3v10l8-5Z` |
| Plus, add | neutral | `M8 3v10M3 8h10` |
| Change history (button) | — | `M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.4h2.4M8 5v3.2l2 1.3` (stroke 1.6, 13px) |
| Sign out (button) | — | `M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11 13.5 8l-3-3M13.5 8H6` (stroke 1.6) |
| Search (field) | — | `<circle cx="7" cy="7" r="5"/>` + `m11 11 3.5 3.5` (stroke 1.6, 14px, colour faint) |

### Icon rules
- The same meaning always uses the same icon and the same colour.
- Icons are decorative (`aria-hidden`); the text label carries the meaning.
- Never show state with a coloured icon alone. Always pair it with a word or a badge.
- No emoji, no icon fonts, and no other brand's icons.

---

## 11. Charts and visuals
- **Bars:** 12px rounded ends. Quiet bars are `#d9d4c8`; highlight only the key one (booked = green `#0b6b34`, action = `#1450e6`, waiting = `#ed9b54`).
- **Tracks:** `#f5f2ea`, fully rounded. Fills use the category colour (for example, open hours are `#4fb3a7`, with a 2px white ring between segments).
- **Hatch for paused or waiting time** (quiet hours): `repeating-linear-gradient(135deg, rgb(91 60 196 / .28) 0 2px, transparent 2px 6px)` on `#efe9fb`.
- **"Now" marker:** a 2px ink line, rounded, slightly taller than the track.
- **Step pills between stages (funnel):** white pill, 1px line ring, 11–12px muted text.
- **Journey (lead page):** a row of category icon tiles joined by a line (vertical on phones), each with its time and detail. Badge: "Booked in X", "Lost after", "Missed call recovered" or "Open X".
- Values use text colours, never the series colour. Add a legend when there are 2 or more series. No gridlines, no dual axes.
- Every visual must show real data. Never show a placeholder chart.

---

## 12. Layout
- Page padding: 16px on phones, 24px on tablets, 32px on desktop.
- Gaps: 56px between stacked sections, 24px between cards in a grid.
- Section heading: a 32px icon tile and an 18px title in one row, with the note under it (indented 44px from `sm` up, full width on phones).
- Settings: a sticky 188px sub-nav plus the content, with a 48px gap.
- Lead page: `7fr / 5fr` on xl, with the conversation sticky on the right. Phones show the journey, then the chat, then the rest.
- Reports: stat tiles, then a slim strip of the other figures, then 2/3 + 1/3 panel rows.

---

## 13. Radius scale

| Element | Radius |
|---|---|
| Buttons, badges, chips, switches, bars, tracks | 9999px (pill) |
| Fields, sub-nav items | 8px |
| Sidebar icon tile | 9px |
| Panels, cards, sidebar items | 12px |
| Stat tiles, wait cards | 18px |
| Never | 0 (no square corners) |

---

## 14. Motion
- Use `transition: colors .15s` (background, border, text).
- Buttons press down 1px when active. Switch knobs slide 16px.
- No bouncy or decorative animation.

---

## 15. Writing in the UI
- Plain words, short sentences. Say what happens: "Saves business, hours and response rules together."
- Lead each figure with the number, then the label: "49 h open a week".
- Only claim what `docs/PRODUCT_FACTS.md` says the product does.
