"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Sidebar icons: each page has its own colour tile, matching the colours used on that page
 * (Leads = waiting orange, Customers = blue, Reports = booked green, Activity = purple, Settings = neutral).
 * Each icon is a soft filled body under a stroke outline, on a 20px grid.
 */
const ICONS: Record<string, { tile: string; body: React.ReactNode; line: React.ReactNode }> = {
  leads: {
    tile: "bg-[#fbe5d8] text-[#b4561b]",
    body: (
      <>
        <circle cx="8" cy="6.5" r="3.2" />
        <path d="M2 17c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6Z" />
      </>
    ),
    line: (
      <>
        <circle cx="8" cy="6.5" r="3.2" />
        <path d="M2 17c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6Z" />
        <path d="M14.5 3.2a4.5 4.5 0 0 1 0 6.4M16.8 1.4a7.3 7.3 0 0 1 0 10" />
      </>
    ),
  },
  customers: {
    tile: "bg-[#dbe6fb] text-[#1246cc]",
    body: <path d="M3 9.2 10 3.5l7 5.7V16a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16Z" />,
    line: (
      <>
        <path d="M3 9.2 10 3.5l7 5.7V16a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16Z" />
        <circle cx="10" cy="10.2" r="1.9" />
        <path d="M6.6 17.4a3.4 3.4 0 0 1 6.8 0" />
      </>
    ),
  },
  schedule: {
    tile: "bg-[#d9f1ef] text-[#0f6e66]",
    body: <rect x="3" y="4" width="14" height="13" rx="2.5" />,
    line: (
      <>
        <rect x="3" y="4" width="14" height="13" rx="2.5" />
        <path d="M3 8.5h14M7 2v3.5M13 2v3.5" />
        <circle cx="10" cy="12.6" r="2.3" />
        <path d="M10 11.6v1.1l.7.5" />
      </>
    ),
  },
  quotes: {
    tile: "bg-[#ecf3d2] text-[#557200]",
    body: <path d="M4.5 2h7.5l3.5 3.5V18h-11Z" />,
    line: (
      <>
        <path d="M4.5 2h7.5l3.5 3.5V18h-11Z" />
        <path d="M12 2v3.5h3.5" />
        <path d="M12 9.3c-.4-.6-1.1-.9-1.9-.9-1.1 0-1.8.6-1.8 1.3 0 1.8 3.8 1 3.8 2.8 0 .8-.8 1.4-2 1.4-.8 0-1.6-.4-2-1M10.1 7.4v1M10.1 13.9v1" />
      </>
    ),
  },
  tasks: {
    tile: "bg-[#fbf0c9] text-[#8a6100]",
    body: <rect x="3" y="3.5" width="14" height="14" rx="2.5" />,
    line: (
      <>
        <rect x="3" y="3.5" width="14" height="14" rx="2.5" />
        <path d="M3 8h14M7 1.8v3.4M13 1.8v3.4" />
        <path d="m7.2 12.6 2 2 3.8-4.2" />
      </>
    ),
  },
  reports: {
    tile: "bg-[#e4f4ea] text-[#0b6b34]",
    body: (
      <>
        <rect x="2.5" y="11" width="4" height="6.5" rx="1" />
        <rect x="8" y="7.5" width="4" height="10" rx="1" />
        <rect x="13.5" y="4" width="4" height="13.5" rx="1" />
      </>
    ),
    line: (
      <>
        <rect x="2.5" y="11" width="4" height="6.5" rx="1" />
        <rect x="8" y="7.5" width="4" height="10" rx="1" />
        <rect x="13.5" y="4" width="4" height="13.5" rx="1" />
        <path d="M3 7.5 8.5 3.5l3 2 5-3.5" />
      </>
    ),
  },
  activity: {
    tile: "bg-[#ebe3fb] text-[#5b3fa8]",
    body: <path d="M4.5 14.2V9a5.5 5.5 0 0 1 11 0v5.2l1.3 1.3H3.2Z" />,
    line: (
      <>
        <path d="M4.5 14.2V9a5.5 5.5 0 0 1 11 0v5.2l1.3 1.3H3.2Z" />
        <path d="M8.2 17.6a2 2 0 0 0 3.6 0" />
        <path d="M1.6 6.2a8 8 0 0 1 1.9-3.4M18.4 6.2a8 8 0 0 0-1.9-3.4" />
      </>
    ),
  },
  integrations: {
    tile: "bg-[#fbe3ec] text-[#a12a5e]",
    body: (
      <>
        <rect x="2" y="2.5" width="7" height="7" rx="2" />
        <rect x="11" y="10.5" width="7" height="7" rx="2" />
      </>
    ),
    line: (
      <>
        <rect x="2" y="2.5" width="7" height="7" rx="2" />
        <rect x="11" y="10.5" width="7" height="7" rx="2" />
        <path d="M9 6h3.5a2 2 0 0 1 2 2v2.5M11 14H7.5a2 2 0 0 1-2-2V9.5" />
      </>
    ),
  },
  pipeline: {
    tile: "bg-[#fbe5d8] text-[#b4561b]",
    body: (
      <>
        <rect x="2.5" y="3" width="4.2" height="14" rx="1.4" />
        <rect x="7.9" y="3" width="4.2" height="10" rx="1.4" />
        <rect x="13.3" y="3" width="4.2" height="6.5" rx="1.4" />
      </>
    ),
    line: (
      <>
        <rect x="2.5" y="3" width="4.2" height="14" rx="1.4" />
        <rect x="7.9" y="3" width="4.2" height="10" rx="1.4" />
        <rect x="13.3" y="3" width="4.2" height="6.5" rx="1.4" />
      </>
    ),
  },
  find: {
    tile: "bg-[#d9f1ef] text-[#0f6e66]",
    body: <circle cx="8.5" cy="8.5" r="5.5" />,
    line: (
      <>
        <circle cx="8.5" cy="8.5" r="5.5" />
        <path d="m12.6 12.6 4.6 4.6M8.5 6v5M6 8.5h5" />
      </>
    ),
  },
  inbox: {
    tile: "bg-[#dbe6fb] text-[#1246cc]",
    body: <path d="M3 4.5h14a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9L5 18v-3.5H3A1.5 1.5 0 0 1 1.5 13V6A1.5 1.5 0 0 1 3 4.5Z" />,
    line: (
      <>
        <path d="M3 4.5h14a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9L5 18v-3.5H3A1.5 1.5 0 0 1 1.5 13V6A1.5 1.5 0 0 1 3 4.5Z" />
        <path d="M5.5 8.2h9M5.5 11h5.5" />
      </>
    ),
  },
  mail: {
    tile: "bg-[#dbe6fb] text-[#1246cc]",
    body: <rect x="2.5" y="4.5" width="15" height="11" rx="2.2" />,
    line: (
      <>
        <rect x="2.5" y="4.5" width="15" height="11" rx="2.2" />
        <path d="m3.2 5.6 6.8 5.2 6.8-5.2" />
      </>
    ),
  },
  settings: {
    tile: "bg-[#efebe3] text-[#4a4545]",
    body: <path d="M8.6 1.8h2.8l.5 2.3 1.6.9 2.2-.8 1.4 2.4-1.7 1.6v1.6l1.7 1.6-1.4 2.4-2.2-.8-1.6.9-.5 2.3H8.6l-.5-2.3-1.6-.9-2.2.8-1.4-2.4 1.7-1.6V8.2L2.9 6.6l1.4-2.4 2.2.8 1.6-.9Z" />,
    line: (
      <>
        <path d="M8.6 1.8h2.8l.5 2.3 1.6.9 2.2-.8 1.4 2.4-1.7 1.6v1.6l1.7 1.6-1.4 2.4-2.2-.8-1.6.9-.5 2.3H8.6l-.5-2.3-1.6-.9-2.2.8-1.4-2.4 1.7-1.6V8.2L2.9 6.6l1.4-2.4 2.2.8 1.6-.9Z" />
        <circle cx="10" cy="9" r="2.6" />
      </>
    ),
  },
};

/** Sidebar item: soft rounded pill with a colour icon tile; active = light grey fill and a pressed-in tile edge. */
export function NavLink({
  href,
  children,
  icon,
  count,
  countTone = "neutral",
  onNavigate,
  exact = false,
}: {
  href: string;
  children: React.ReactNode;
  icon?: keyof typeof ICONS | string;
  count?: number;
  countTone?: "neutral" | "wait" | "alert";
  onNavigate?: () => void;
  /** Active only on this exact path (for a section home like /crm). */
  exact?: boolean;
}) {
  const path = usePathname();
  const active = exact ? path === href : path.startsWith(href);
  const tone =
    countTone === "alert" ? "bg-negative-bg text-negative" : countTone === "wait" ? "bg-warning-bg text-warning" : "bg-raised text-muted";
  return (
    <Link
      href={href}
      // Nothing useful can be prepared ahead for these pages, and each try costs a sign-in check.
      prefetch={false}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`group flex h-10 items-center gap-3 rounded-[12px] px-1.5 text-[14px] transition-colors ${
        active ? "bg-[#efebe3] text-ink" : "text-muted hover:bg-[#f5f2ea] hover:text-ink"
      }`}
      style={{ fontWeight: active ? 500 : 400 }}
    >
      {icon && ICONS[icon] ? (
        <span
          aria-hidden
          className={`grid h-7 w-7 flex-none place-items-center rounded-[9px] ${ICONS[icon].tile} ${
            active ? "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06),inset_0_2px_0_rgb(0_0_0/0.16)]" : ""
          }`}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" strokeLinecap="round" strokeLinejoin="round">
            <g fill="currentColor" opacity="0.22" stroke="none">
              {ICONS[icon].body}
            </g>
            <g fill="none" stroke="currentColor" strokeWidth="1.7">
              {ICONS[icon].line}
            </g>
          </svg>
        </span>
      ) : null}
      <span className="flex-1">{children}</span>
      {count ? (
        <span className={`num min-w-6 rounded-full px-2 text-center text-[12px] leading-5 ${tone}`} style={{ fontWeight: 600 }}>
          {count}
        </span>
      ) : null}
    </Link>
  );
}
