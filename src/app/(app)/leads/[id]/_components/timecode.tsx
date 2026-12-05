/** Offset from the enquiry, written like a timecode: +04:12, +1:05:30, +2d 03h. */
export function timecode(ms: number | null | undefined) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return null;
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d) return `+${d}d ${pad(h)}h`;
  if (h) return `+${h}:${pad(m)}:${pad(sec)}`;
  return `+${pad(m)}:${pad(sec)}`;
}

/** Small tabular chip for timecodes (Kelp findings). */
export function TimeChip({ ms, title, tone = "plain" }: { ms: number | null | undefined; title?: string; tone?: "plain" | "late" | "wait" }) {
  const t = timecode(ms);
  if (!t) return null;
  const toneCls =
    tone === "late" ? "border-negative/30 bg-negative-bg text-negative" : tone === "wait" ? "border-wait/50 bg-warning-bg text-warning" : "border-line bg-paper text-muted";
  return (
    <span title={title} className={`inline-flex h-5 flex-none items-center rounded-md border px-1.5 text-[11px] leading-none tabular-nums ${toneCls}`}>
      {t}
    </span>
  );
}
