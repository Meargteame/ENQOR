import { DECLINE_LABEL, type Quote } from "@/lib/types";
import { quoteHigh, quoteLow, quoteNeedsNudge } from "@/lib/workflows/rules";
import { ExpiryBar, OptionTiles, QuoteIcon, QuoteStatusBadge, ageDays, daysLeft, fmtDay, plural } from "../../../quotes/_components/quote-bits";
import { QuoteActions } from "./quote-actions";
import { QuoteForm } from "./quote-form";
import type { SendRoutes } from "./send-by";
import { exactPrice, quotePageState } from "@/lib/quote-page-rules";

type Act = (fd: FormData) => void | Promise<void>;

function priceRange(q: Quote) {
  const lo = quoteLow(q.options);
  const hi = quoteHigh(q.options);
  if (lo == null || hi == null) return null;
  return lo === hi ? exactPrice(lo) : `${exactPrice(lo)}–${exactPrice(hi)}`;
}

const Dot = ({ tone }: { tone: "positive" | "wait" | "negative" | "faint" }) => (
  <span
    aria-hidden
    className={`h-2 w-2 flex-none rounded-full ${tone === "positive" ? "bg-positive" : tone === "wait" ? "bg-wait" : tone === "negative" ? "bg-negative" : "bg-control"}`}
  />
);

/** Quotes on a lead: each with its options, where it stands, and the yes / no buttons. */
export function QuotesPanel({
  quotes,
  now,
  tz,
  validDays,
  nudgeDays,
  lastContactAt,
  nextNudge,
  closed,
  routes,
  baseUrl,
  actions,
}: {
  quotes: Quote[];
  now: Date;
  tz: string;
  validDays: number;
  nudgeDays: number;
  /** Latest call or text from the team, for the "needs a nudge" flag. */
  lastContactAt: string | null;
  /** Next automated follow-up per quote id. */
  nextNudge: Record<string, { at: string; channel: string }>;
  closed: boolean;
  /** Null until quote pages are set up: then quotes are only marked as sent. */
  routes: SendRoutes | null;
  baseUrl: string;
  actions: {
    save: Act;
    send: (quoteId: string) => Act;
    /** Left out when this person can't close leads. */
    accept?: (quoteId: string) => Act;
    decline?: (quoteId: string) => Act;
    remove: (quoteId: string) => Act;
  };
}) {
  const open = quotes.filter((q) => q.status === "sent");
  const ordered = [...quotes].sort((a, b) => (b.sent_at ?? b.created_at).localeCompare(a.sent_at ?? a.created_at));
  return (
    <section aria-labelledby="quotes-h" className="rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 id="quotes-h" className="h2 flex items-center gap-2">
          Quotes
          {quotes.length ? (
            <span className="num text-faint" style={{ fontWeight: 400 }}>
              {quotes.length}
            </span>
          ) : null}
        </h2>
        {!quotes.length ? <span className="text-[13px] text-faint">No quote yet.</span> : null}
      </div>

      {ordered.length ? (
        <ul className="divide-y divide-rule border-t border-line">
          {ordered.map((q) => {
            const left = daysLeft(q, now);
            const nudge = quoteNeedsNudge(q, lastContactAt, now, nudgeDays);
            const quiet = ageDays(lastContactAt && q.sent_at && lastContactAt > q.sent_at ? lastContactAt : q.sent_at, now);
            const next = nextNudge[q.id];
            const range = priceRange(q);
            const chosen = q.chosen_option != null ? q.options[q.chosen_option] : null;
            const live = q.status === "draft" || quotePageState(q, quotes.filter((o) => o.id !== q.id), now) === "open";
            const url = routes && q.link_token && live ? `${baseUrl}/q/${q.link_token}` : undefined;
            const actionable = q.status === "draft" || q.status === "sent" || q.status === "expired";
            return (
              <li key={q.id} className="space-y-3 px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <QuoteIcon size={30} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[15px] text-ink" style={{ fontWeight: 600 }}>
                          {q.title}
                        </span>
                        <QuoteStatusBadge status={q.status} />
                      </div>
                      <p className="text-[13px] text-muted">
                        {q.status === "draft"
                          ? `Draft, started ${fmtDay(q.created_at, tz)}`
                          : q.status === "accepted"
                            ? `Accepted ${fmtDay(q.decided_at, tz)}${chosen ? ` · ${chosen.label}${chosen.amount != null ? ` at ${exactPrice(chosen.amount)}` : ""}` : ""}${q.accepted_name ? ` · Online, by ${q.accepted_name}` : ""}`
                            : q.status === "declined"
                              ? `Declined ${fmtDay(q.decided_at, tz)} · ${q.decline_reason ? DECLINE_LABEL[q.decline_reason] : "No reason given"}`
                              : `Sent ${fmtDay(q.sent_at, tz)}`}
                      </p>
                    </div>
                  </div>
                  {range ? (
                    <div className="flex-none text-right">
                      <div className="num text-[15px] text-ink" style={{ fontWeight: 600 }}>
                        {range}
                      </div>
                      <div className="text-[12px] text-faint">{plural(q.options.length, "option")}</div>
                    </div>
                  ) : null}
                </div>

                {q.options.length > 1 || q.options[0]?.note || q.status === "accepted" ? <OptionTiles quote={q} /> : null}

                {q.status === "sent" || q.status === "expired" ? (
                  <dl className="grid gap-x-6 gap-y-3 rounded-[14px] bg-paper/60 px-3.5 py-3 text-[13px] sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-[12px] text-faint">Valid until</dt>
                      <dd className="mb-1.5 flex items-center gap-2 text-ink">
                        <span className="num">{fmtDay(q.expires_at, tz)}</span>
                        <span className={`num ${q.status === "expired" ? "text-negative" : left != null && left <= 3 ? "text-warning" : "text-muted"}`}>
                          {q.status === "expired" ? "expired" : left != null ? (left <= 0 ? "today" : `${plural(left, "day")} left`) : ""}
                        </span>
                      </dd>
                      <ExpiryBar quote={q} now={now} />
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[12px] text-faint">Customer</dt>
                      <dd className="flex items-center gap-2 text-ink">
                        {q.responded_at ? (
                          <>
                            <Dot tone="positive" />
                            Replied {fmtDay(q.responded_at, tz)}
                          </>
                        ) : nudge ? (
                          <>
                            <Dot tone="wait" />
                            <span>
                              Quiet <span className="num">{plural(quiet, "day")}</span>.{" "}
                              <b className="text-warning" style={{ fontWeight: 600 }}>
                                Give them a call
                              </b>
                              {q.viewed_at ? ` Opened ${fmtDay(q.viewed_at, tz)}.` : ""}
                            </span>
                          </>
                        ) : (
                          <>
                            <Dot tone="faint" />
                            {q.viewed_at ? `Opened ${fmtDay(q.viewed_at, tz)}, no reply yet` : "No reply yet"}
                          </>
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[12px] text-faint">Automatic follow-up</dt>
                      <dd className="text-ink">
                        {next ? (
                          <>
                            {next.channel === "email" ? "Email" : "Text"} on <span className="num">{fmtDay(next.at, tz)}</span>
                          </>
                        ) : (
                          <span className="text-muted">{q.responded_at ? "Stopped: they replied" : q.status === "expired" ? "Stopped" : "None scheduled"}</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                ) : null}

                {actionable ? (
                  <QuoteActions
                    status={q.status}
                    options={q.options}
                    onlyOpen={open.filter((o) => o.id !== q.id).length === 0}
                    validDays={validDays}
                    routes={routes}
                    url={url}
                    actions={{
                      accept: actions.accept?.(q.id),
                      decline: actions.decline?.(q.id),
                      send: q.status === "draft" || url ? actions.send(q.id) : undefined,
                      remove: q.status === "draft" ? actions.remove(q.id) : undefined,
                    }}
                    editForm={
                      q.status === "draft" ? (
                        <QuoteForm action={actions.save} validDays={validDays} routes={routes} idPrefix={`e${q.id.slice(0, 6)}`} initial={{ id: q.id, title: q.title, options: q.options, details: q.details }} />
                      ) : undefined
                    }
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {!closed ? (
        <details key={`nq-${quotes.length}`} className="group border-t border-line">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-[14px] text-ink hover:bg-paper [&::-webkit-details-marker]:hidden" style={{ fontWeight: 500 }}>
            <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full bg-[#ecf3d2] text-[#557200]">
              <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M7 2.5v9M2.5 7h9" />
              </svg>
            </span>
            {quotes.some((q) => q.status === "sent") ? "Send a revised quote" : "Add a quote"}
          </summary>
          <div className="border-t border-line px-5 py-4">
            <QuoteForm action={actions.save} validDays={validDays} routes={routes} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
