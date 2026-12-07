export type Kpi = {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** Change against the previous equal period, already worded ("+3", "2 min faster"). */
  delta?: { text: string; dir: "up" | "down" | "flat" } | null;
};

/** Eight figures in one bordered container split by hairlines (Baseten stats strip). */
export function KpiStrip({ items, compareLabel, compact = false }: { items: Kpi[]; compareLabel?: string; compact?: boolean }) {
  return (
    <div className="panel grid grid-cols-2 overflow-hidden lg:grid-cols-4">
      {items.map((s, i) => (
        <div
          key={s.label}
          className={`flex min-w-0 flex-col ${compact ? "px-4 py-3.5 sm:px-5" : "p-4 sm:p-5 lg:p-6"} ${i % 2 ? "border-l border-line" : ""} ${i >= 2 ? "border-t border-line" : ""} ${
            i % 4 === 2 ? "lg:border-l lg:border-line" : ""
          } ${i >= 2 && i < 4 ? "lg:border-t-0" : ""}`}
        >
          <div className="text-[13px] leading-5 text-muted">{s.label}</div>
          <div
            className={`num leading-none tracking-[-0.02em] text-ink ${compact ? "mt-2 text-[22px] sm:text-[24px]" : "mt-3 text-[30px] sm:text-[34px] lg:text-[40px]"}`}
            style={{ fontWeight: 400 }}
          >
            {s.value}
          </div>
          <div className={`mt-auto text-[13px] leading-5 text-faint ${compact ? "pt-2" : "pt-3"}`}>
            {s.hint ? <div>{s.hint}</div> : null}
            {s.delta ? (
              <div className="num mt-0.5 text-muted" title={compareLabel}>
                <span aria-hidden="true" className="mr-1 text-[10px]">
                  {s.delta.dir === "up" ? "▲" : s.delta.dir === "down" ? "▼" : "■"}
                </span>
                {s.delta.text}
                {compareLabel ? <span className="text-faint"> {compareLabel}</span> : null}
              </div>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
