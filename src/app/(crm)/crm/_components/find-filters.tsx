import Link from "next/link";
import { Select } from "@/components/select";
import type { Counts, Has } from "@/lib/sales/browse";

const n = (x: number) => x.toLocaleString("en-US");
export type Params = Record<string, string | undefined>;

/** One menu that applies as soon as something is picked, keeping the other filters. */
export function FilterMenu({ name, label, value, options, keep, className = "", aria = label }: { name: string; label: string; /** Its name for screen readers when there's no visible label. */ aria?: string; value: string; options: Array<{ value: string; label: string }>; keep: Params; className?: string }) {
  return (
    <form className={className}>
      {label ? <span className="label">{label}</span> : null}
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <Select key={value} name={name} defaultValue={value} options={options} submitOnChange aria-label={aria} />
    </form>
  );
}

const TILES: Array<[Has, string]> = [["email", "Email listed"], ["phone", "Phone"], ["website", "Website"], ["nosite", "No website"], ["facebook", "Facebook page"]];

/** How many companies match, and how many of them have each thing. Each number is also the filter for it. */
export function CountTiles({ counts, has, href }: { counts: Counts; has: Has[]; href: (has: Has[]) => string }) {
  const toggle = (h: Has) => {
    if (has.includes(h)) return has.filter((x) => x !== h);
    const clash = h === "website" ? "nosite" : h === "nosite" ? "website" : null;
    return [...has.filter((x) => x !== clash), h];
  };
  const tile = (key: string, label: string, count: number, on: boolean, to: string, hint: string) => (
    <Link
      key={key}
      href={to}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={`tile !min-h-0 ${on ? "tile-new" : "tile-calm"} transition-colors`}
      style={on ? { boxShadow: "0 0 0 2px var(--color-action)" } : undefined}
    >
      <span className="relative text-[13px] text-ink">{label}{on && key !== "all" ? " ✓" : ""}</span>
      <span className="num relative mt-2 text-[24px] leading-none tracking-[-0.02em] text-ink" style={{ fontWeight: 500 }}>{n(count)}</span>
      <span className="relative mt-1.5 text-[12px] text-muted">{hint}</span>
    </Link>
  );
  const pct = (x: number) => (counts.all ? `${x && x * 200 < counts.all ? "under 1" : Math.round((100 * x) / counts.all)}%` : "0%");
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" role="group" aria-label="Filter by what a company has">
      {tile("all", "Companies", counts.all, !has.length, href([]), "all of them")}
      {TILES.map(([h, label]) => tile(h, label, counts[h], has.includes(h), href(toggle(h)), pct(counts[h])))}
    </div>
  );
}
