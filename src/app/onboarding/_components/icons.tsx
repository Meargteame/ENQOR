import type { StepKey } from "@/lib/setup";

type Icon = { tile: string; d: string; box?: number };

/** Taken from the app's own icons (Settings headings, the lead Journey, the home page), in the same category colours. */
const ICON = {
  you: { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M8 2.7a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2ZM2.8 13.8c.6-2.6 2.7-4.2 5.2-4.2s4.6 1.6 5.2 4.2" },
  company: { tile: "bg-[#ecf3d2] text-[#557200]", d: "M2.5 13.5h11M3.5 13.5V6l4.5-3.5L12.5 6v7.5M6.5 13.5v-4h3v4" },
  hours: { tile: "bg-[#d9f1ef] text-[#0f6e66]", d: "M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z" },
  phones: { tile: "bg-[#fbeedd] text-[#9a5b00]", d: "M3.5 1.8h2.6l1.3 3.4-1.7 1.1a7.3 7.3 0 0 0 2.9 2.9l1.1-1.7 3.4 1.3v2.6a1.3 1.3 0 0 1-1.3 1.3A10.9 10.9 0 0 1 2.2 3.1 1.3 1.3 0 0 1 3.5 1.8Z" },
  team: { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M6 2.8a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6ZM1.8 13.5c.5-2.3 2.2-3.7 4.2-3.7s3.7 1.4 4.2 3.7M10.8 3a2.2 2.2 0 0 1 0 4.3M12.2 9.9c1 .6 1.8 1.9 2 3.6" },
  try: { tile: "bg-[#efe9fb] text-[#5b3cc4]", d: "M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H6.5l-3 2.5V11H4a1.5 1.5 0 0 1-1.5-1.5Z" },
  missed: { tile: "bg-[#fbeedd] text-[#9a5b00]", d: "M3.5 1.8h2.6l1.3 3.4-1.7 1.1a7.3 7.3 0 0 0 2.9 2.9l1.1-1.7 3.4 1.3v2.6a1.3 1.3 0 0 1-1.3 1.3A10.9 10.9 0 0 1 2.2 3.1 1.3 1.3 0 0 1 3.5 1.8ZM10.5 2l3.5 3.5M14 2l-3.5 3.5" },
  ring: { tile: "bg-[#dbe6fb] text-[#1246cc]", box: 19, d: "M6 4h2.2l1 2.6-1.4 1a6.6 6.6 0 0 0 3.6 3.6l1-1.4 2.6 1V13a1.4 1.4 0 0 1-1.5 1.4A9.6 9.6 0 0 1 4.6 5.5 1.4 1.4 0 0 1 6 4ZM12.5 2.5a5 5 0 0 1 4 4M12 5a2.6 2.6 0 0 1 2 2" },
  moon: { tile: "bg-[#efe9fb] text-[#5b3cc4]", box: 19, d: "M15.5 11.6A6.5 6.5 0 0 1 7.4 3.5a6.5 6.5 0 1 0 8.1 8.1Z" },
} satisfies Record<StepKey | "missed" | "ring" | "moon", Icon>;
export type IconName = keyof typeof ICON;

export const tileOf = (name: IconName) => ICON[name].tile;

export function Glyph({ name, size = 15 }: { name: IconName; size?: number }) {
  const { d, box = 16 }: Icon = ICON[name];
  return (
    <svg width={size} height={size} viewBox={`0 0 ${box} ${box}`} fill="none" stroke="currentColor" strokeWidth={(1.7 * box) / 16} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
