"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import type { QuoteOption } from "@/lib/types";
import { SendBy, firstRoute, type SendRoutes, type Via } from "./send-by";

const chip = (on: boolean) =>
  `h-8 rounded-full px-3 text-[13px] transition-colors ${on ? "bg-ink text-white" : "bg-surface text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink"}`;

type Row = { label: string; amount: string; note: string; k: number };
const toRow = (o: QuoteOption, k: number): Row => ({ label: o.label, amount: o.amount != null ? String(o.amount) : "", note: o.note ?? "", k });
const TIERS = ["Good", "Better", "Best"];

function Buttons({ routes, via }: { routes: SendRoutes | null; via: Via }) {
  const { pending, data } = useFormStatus();
  const intent = data?.get("intent");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="submit" name="intent" value="send" disabled={pending} className="btn-primary">
        {pending && intent === "send" ? (via === "self" ? "Saving…" : "Sending…") : via === "self" ? "Mark as sent" : "Send to customer"}
      </button>
      <button type="submit" name="intent" value="draft" disabled={pending} className="btn-secondary">
        {pending && intent === "draft" ? "Saving…" : "Save draft"}
      </button>
      {routes ? null : <span className="text-[12px] text-faint">Sent by you, as usual. ENQOR tracks it and follows up.</span>}
    </div>
  );
}

/**
 * New quote (or edit a draft): a title, one to three priced options, and how long it's valid.
 * "Mark as sent" starts the expiry clock and the follow-up nudges.
 */
export function QuoteForm({
  action,
  validDays,
  initial,
  idPrefix = "q",
  routes,
}: {
  action: (fd: FormData) => void | Promise<void>;
  validDays: number;
  initial?: { id: string; title: string; options: QuoteOption[]; details?: string | null };
  idPrefix?: string;
  routes: SendRoutes | null;
}) {
  const [rows, setRows] = useState<Row[]>(() => (initial?.options.length ? initial.options.map(toRow) : [{ label: "", amount: "", note: "", k: 0 }]));
  const [days, setDays] = useState(validDays);
  const [via, setVia] = useState<Via>(() => firstRoute(routes));
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const nextK = () => Math.max(-1, ...rows.map((r) => r.k)) + 1;
  const tiered = () =>
    setRows((r) => TIERS.map((label, i) => ({ ...(r[i] ?? { amount: "", note: "", k: Math.max(-1, ...r.map((x) => x.k)) + 1 + i }), label })));
  const dayChoices = Array.from(new Set([14, 30, 60, validDays])).sort((a, b) => a - b);

  return (
    <form action={action} className="space-y-4">
      {initial ? <input type="hidden" name="quote_id" value={initial.id} /> : null}
      <div>
        <label className="label" htmlFor={`${idPrefix}-title`}>
          What it&apos;s for
        </label>
        <input
          id={`${idPrefix}-title`}
          name="title"
          defaultValue={initial?.title ?? ""}
          maxLength={80}
          placeholder="e.g. Furnace replacement"
          className="input w-full sm:max-w-[420px]"
        />
      </div>

      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="label mb-0">Options</span>
          {rows.length < 3 || rows.some((r, i) => r.label !== TIERS[i]) ? (
            <button type="button" onClick={tiered} className="text-[13px] text-data hover:underline">
              Use Good / Better / Best
            </button>
          ) : null}
        </div>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 sm:grid-cols-[150px_150px_minmax(0,1fr)_auto]">
              <input
                name={`opt_label_${i}`}
                value={r.label}
                onChange={(e) => set(i, { label: e.target.value })}
                maxLength={40}
                placeholder={rows.length > 1 ? TIERS[i] : "Option name"}
                aria-label={`Option ${i + 1} name`}
                className="input"
              />
              <span className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[14px] text-faint" aria-hidden>
                  $
                </span>
                <input
                  name={`opt_amount_${i}`}
                  value={r.amount}
                  onChange={(e) => set(i, { amount: e.target.value })}
                  inputMode="decimal"
                  placeholder="0"
                  aria-label={`Option ${i + 1} price`}
                  className="input num w-full pl-6"
                />
              </span>
              <button
                type="button"
                onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
                disabled={rows.length === 1}
                aria-label={`Remove option ${i + 1}`}
                className="grid h-9 w-9 place-items-center rounded-full text-faint hover:bg-negative-bg hover:text-negative disabled:invisible sm:order-last"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              </button>
              <input
                name={`opt_note_${i}`}
                value={r.note}
                onChange={(e) => set(i, { note: e.target.value })}
                maxLength={200}
                placeholder="What's included (optional)"
                aria-label={`Option ${i + 1} details`}
                className="input col-span-2 sm:col-span-1"
              />
            </li>
          ))}
        </ul>
        {rows.length < 3 ? (
          <button
            type="button"
            onClick={() => setRows((x) => [...x, { label: "", amount: "", note: "", k: nextK() }])}
            className="mt-2 inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper"
            style={{ fontWeight: 500 }}
          >
            <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <path d="M7 2.5v9M2.5 7h9" />
            </svg>
            Add an option
          </button>
        ) : null}
      </div>

      {routes ? (
        <div>
          <label className="label" htmlFor={`${idPrefix}-details`}>Details for the customer (optional)</label>
          <textarea id={`${idPrefix}-details`} name="details" rows={3} maxLength={2000} defaultValue={initial?.details ?? ""} className="textarea text-[14px]" placeholder="What the work includes, the warranty, how to pay" />
        </div>
      ) : null}

      <div>
        <span className="label">Valid for</span>
        <input type="hidden" name="valid_days" value={days} />
        <div className="flex flex-wrap gap-1.5">
          {dayChoices.map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d} className={chip(days === d)}>
              <span className="num">{d} days</span>
            </button>
          ))}
        </div>
      </div>

      {routes ? <SendBy routes={routes} via={via} onChange={setVia} /> : null}
      <Buttons routes={routes} via={via} />
    </form>
  );
}
