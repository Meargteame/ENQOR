import { Badge } from "@/components/ui";
import { exactPrice } from "@/lib/quote-page-rules";
import { QUOTE_STATUS_LABEL, type Quote, type QuoteStatus } from "@/lib/types";

const DAY = 86_400_000;

const STATUS_TONE: Record<QuoteStatus, "neutral" | "dusk" | "positive" | "quiet" | "warning"> = {
  draft: "neutral",
  sent: "dusk",
  accepted: "positive",
  declined: "quiet",
  expired: "warning",
};

export function QuoteStatusBadge({ status }: { status: QuoteStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{QUOTE_STATUS_LABEL[status]}</Badge>;
}

/** Money-green tile with a document + dollar mark. */
export function QuoteIcon({ size = 28 }: { size?: number }) {
  return (
    <span aria-hidden className="grid flex-none place-items-center rounded-[9px] bg-[#ecf3d2] text-[#557200]" style={{ width: size, height: size }}>
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 1.75h5.5L12.5 4.75v9.5H4Z" />
        <path d="M9.25 1.75v3.25h3.25" />
        <path d="M9.6 7.6c-.3-.5-.9-.75-1.5-.75-.85 0-1.45.45-1.45 1.05 0 1.4 3 .75 3 2.2 0 .65-.65 1.1-1.55 1.1-.65 0-1.25-.3-1.55-.8M8.1 6.1v.75M8.1 11.2v.75" />
      </svg>
    </span>
  );
}

export const daysLeft = (q: Pick<Quote, "expires_at">, now: Date) =>
  q.expires_at ? Math.ceil((new Date(q.expires_at).getTime() - now.getTime()) / DAY) : null;

export const ageDays = (iso: string | null, now: Date) => (iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY)) : 0);

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function fmtDay(iso: string | null, tz: string) {
  return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz }) : "";
}

/** Good / Better / Best tiles. The chosen one (accepted quotes) is ringed green; the others fade. */
export function OptionTiles({ quote, compact = false }: { quote: Pick<Quote, "options" | "chosen_option" | "status">; compact?: boolean }) {
  const decided = quote.status === "accepted" && quote.chosen_option != null;
  const cols = quote.options.length >= 3 ? "sm:grid-cols-3" : quote.options.length === 2 ? "sm:grid-cols-2" : "";
  return (
    <ul className={`grid gap-2 ${cols}`}>
      {quote.options.map((o, i) => {
        const chosen = decided && quote.chosen_option === i;
        return (
          <li
            key={i}
            className={`relative min-w-0 rounded-[14px] ${compact ? "px-3 py-2" : "px-3.5 py-3"} ${
              chosen ? "bg-positive-bg shadow-[inset_0_0_0_1.5px_var(--color-positive)]" : "bg-paper/60 shadow-[inset_0_0_0_1px_var(--color-line)]"
            } ${decided && !chosen ? "opacity-55" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] tracking-[0.02em] text-muted" style={{ fontWeight: 500 }}>
                {o.label}
              </span>
              {chosen ? (
                <span className="flex items-center gap-1 text-[11px] text-positive" style={{ fontWeight: 600 }}>
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="m3.5 8.5 3 3 6-7" />
                  </svg>
                  Chosen
                </span>
              ) : null}
            </div>
            <div className={`num text-ink ${compact ? "text-[16px]" : "text-[20px]"}`} style={{ fontWeight: 600 }}>
              {o.amount != null ? exactPrice(o.amount) : <span className="text-faint">No price</span>}
            </div>
            {o.note && !compact ? <p className="mt-0.5 line-clamp-2 text-[12px] text-faint">{o.note}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * How much of the quote's validity is used up, as a thin bar. Green early, amber in the last
 * quarter, red once it's gone.
 */
export function ExpiryBar({ quote, now }: { quote: Pick<Quote, "sent_at" | "expires_at">; now: Date }) {
  if (!quote.sent_at || !quote.expires_at) return null;
  const total = new Date(quote.expires_at).getTime() - new Date(quote.sent_at).getTime();
  const used = Math.min(1, Math.max(0, (now.getTime() - new Date(quote.sent_at).getTime()) / total));
  const tone = used >= 1 ? "bg-negative" : used >= 0.75 ? "bg-wait" : "bg-positive";
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-bar" aria-hidden>
      <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(4, used * 100)}%` }} />
    </span>
  );
}
