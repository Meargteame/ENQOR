"use client";
import { useState } from "react";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";
import { exactPrice } from "@/lib/quote-page-rules";
import { CopyButton } from "../../../settings/_components/copy-button";
import { SendBy, firstRoute, type SendRoutes, type Via } from "./send-by";
import { DECLINE_LABEL, DECLINE_REASONS, type QuoteOption, type QuoteStatus } from "@/lib/types";

type Act = (fd: FormData) => void | Promise<void>;
type Mode = null | "yes" | "no" | "send" | "edit";
const PLAIN = "inline-flex h-8 items-center rounded-full bg-surface px-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper";

const pill = (on: boolean, tone: "yes" | "no" | "plain") =>
  `inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors ${
    on
      ? tone === "yes"
        ? "bg-positive text-white"
        : "bg-ink text-white"
      : "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper"
  }`;

/** Outcome buttons under a quote: they said yes (pick the option) / they said no (why) / draft tools. */
export function QuoteActions({
  status,
  options,
  onlyOpen,
  validDays,
  actions,
  editForm,
  routes,
  url,
}: {
  status: QuoteStatus;
  options: QuoteOption[];
  /** No other open quote on this lead, so a "no" can close the lead too. */
  onlyOpen: boolean;
  validDays: number;
  /** accept / decline are left out when this person can't close leads. */
  actions: { accept?: Act; decline?: Act; send?: Act; remove?: Act };
  editForm?: React.ReactNode;
  routes: SendRoutes | null;
  /** The customer's page. Left out when they can't accept this quote any more. */
  url?: string;
}) {
  const [mode, setMode] = useState<Mode>(null);
  const [pick, setPick] = useState<number | null>(options.length === 1 ? 0 : null);
  const [via, setVia] = useState<Via>(() => firstRoute(routes));
  const canSendLink = Boolean(url && routes && (routes.sms || routes.email));
  const toggle = (m: Mode) => setMode((x) => (x === m ? null : m));
  const draft = status === "draft";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {draft ? (
          <>
            <button type="button" onClick={() => toggle("send")} aria-expanded={mode === "send"} className={pill(mode === "send", "plain")} style={{ fontWeight: 500 }}>
              {routes ? "Send" : "Mark as sent"}
            </button>
            <button type="button" onClick={() => toggle("edit")} aria-expanded={mode === "edit"} className={pill(mode === "edit", "plain")}>
              Edit
            </button>
          </>
        ) : null}
        {actions.accept && actions.decline ? (
        <>
        <button type="button" onClick={() => toggle("yes")} aria-expanded={mode === "yes"} className={pill(mode === "yes", "yes")} style={{ fontWeight: 500 }}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
          They said yes
        </button>
        <button type="button" onClick={() => toggle("no")} aria-expanded={mode === "no"} className={pill(mode === "no", "no")}>
          They said no
        </button>
        </>
        ) : (
          <span className="text-[12px] text-faint">An owner or admin records the customer’s answer.</span>
        )}
        {!draft && canSendLink && actions.send ? (
          <button type="button" onClick={() => toggle("send")} aria-expanded={mode === "send"} className={pill(mode === "send", "plain")}>
            Send the link
          </button>
        ) : null}
        {url ? (
          <>
            {draft ? null : <CopyButton text={url} label="Copy link" className={PLAIN} />}
            <a href={`${url}?preview=1`} target="_blank" rel="noreferrer" className={PLAIN}>
              Preview
            </a>
          </>
        ) : null}
        {draft && actions.remove ? (
          <form action={actions.remove} className="ml-auto">
            <SubmitButton className="h-8 rounded-full px-3 text-[13px] text-faint hover:bg-negative-bg hover:text-negative" pending="Deleting…" confirm="Delete this draft?">
              Delete draft
            </SubmitButton>
          </form>
        ) : null}
      </div>

      {mode === "yes" && actions.accept ? (
        <form action={actions.accept} className="mt-3 space-y-3 rounded-[14px] bg-positive-bg/50 p-3.5">
          {options.length > 1 ? (
            <fieldset>
              <legend className="label">Which option did they choose?</legend>
              <div className="flex flex-wrap gap-1.5">
                {options.map((o, i) => (
                  <label
                    key={i}
                    className={`flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-[13px] transition-colors ${
                      pick === i ? "bg-positive text-white" : "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper"
                    }`}
                  >
                    <input type="radio" name="option" value={i} checked={pick === i} onChange={() => setPick(i)} className="sr-only" />
                    <span style={{ fontWeight: 500 }}>{o.label}</span>
                    {o.amount != null ? <span className="num opacity-80">{exactPrice(o.amount)}</span> : null}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <input type="hidden" name="option" value="0" />
          )}
          <div className="flex flex-wrap items-center gap-3">
            {pick != null ? (
              <SubmitButton className="btn-primary" pending="Booking…">
                Book it{options[pick]?.amount != null ? ` at ${exactPrice(options[pick]!.amount)}` : ""}
              </SubmitButton>
            ) : (
              <button type="button" disabled className="btn-primary opacity-50">
                Pick an option
              </button>
            )}
            <span className="text-[12px] text-muted">The lead moves to Booked and the follow-up texts stop.</span>
          </div>
        </form>
      ) : null}

      {mode === "no" && actions.decline ? (
        <form action={actions.decline} className="mt-3 space-y-3 rounded-[14px] bg-paper p-3.5">
          <div className="w-full sm:w-[260px]">
            <label className="label" htmlFor="decline-reason">
              Why not?
            </label>
            <Select id="decline-reason" name="reason" defaultValue="price" options={DECLINE_REASONS.map((r) => ({ value: r, label: DECLINE_LABEL[r] }))} />
          </div>
          {onlyOpen ? (
            <label className="flex items-center gap-2 text-[14px] text-ink">
              <input type="checkbox" name="mark_lost" defaultChecked className="h-4 w-4 accent-[var(--color-ink)]" />
              Also close the lead as lost
            </label>
          ) : null}
          <SubmitButton className="btn-secondary" pending="Saving…">
            Record the no
          </SubmitButton>
        </form>
      ) : null}

      {mode === "send" && actions.send ? (
        <form action={actions.send} className="mt-3 space-y-3 rounded-[14px] bg-paper p-3.5">
          {routes ? <SendBy routes={routes} via={via} onChange={setVia} self={draft} /> : null}
          <div className="flex flex-wrap items-end gap-3">
          {draft ? (
          <div>
            <label className="label" htmlFor="send-days">
              Valid for
            </label>
            <span className="flex items-center gap-2 text-[14px] text-muted">
              <input id="send-days" name="valid_days" type="number" min={1} max={365} defaultValue={validDays} className="input num h-9 w-[80px] text-right" />
              days
            </span>
          </div>
          ) : null}
          <SubmitButton className="btn-primary" pending={via === "self" ? "Saving…" : "Sending…"}>
            {via === "self" ? "It's been sent" : draft ? "Send to customer" : "Send the link"}
          </SubmitButton>
          </div>
        </form>
      ) : null}

      {mode === "edit" && editForm ? <div className="mt-3 rounded-[14px] bg-paper p-3.5">{editForm}</div> : null}
    </div>
  );
}
