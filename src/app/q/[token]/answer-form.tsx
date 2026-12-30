"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { CUSTOMER_REASONS } from "@/lib/quote-page-rules";

type Option = { label: string; note: string | null; price: string | null };

export function QuoteAnswerForm({ token, orgName, options, name, preview }: { token: string; orgName: string; options: Option[]; name: string; preview: boolean }) {
  const router = useRouter();
  const [pick, setPick] = useState<number | null>(options.length === 1 ? 0 : null);
  const [typed, setTyped] = useState(name);
  const [no, setNo] = useState(false);
  const [why, setWhy] = useState<string>("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = sending || refreshing;
  const reported = useRef(false);

  // From the browser, so a phone fetching a link preview doesn't count as the customer opening it.
  useEffect(() => {
    if (preview || reported.current) return;
    reported.current = true;
    void fetch("/api/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "view", token }) }).catch(() => undefined);
  }, [preview, token]);

  async function send(body: Record<string, unknown>) {
    if (preview) return setError("This is a preview, so nothing was sent.");
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...body }) });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        window.scrollTo({ top: 0 });
        return startRefresh(() => router.refresh()); // the page itself shows the answer
      }
      setError(json.error ?? "Something went wrong. Please call us.");
      if (res.status === 409) startRefresh(() => router.refresh());
    } catch {
      setError("We couldn’t send that. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  function accept(e: React.FormEvent) {
    e.preventDefault();
    if (pick == null) return setError("Please pick an option.");
    if (typed.trim().length < 2) return setError("Please type your full name.");
    void send({ action: "accept", option: pick, name: typed.trim() });
  }

  const chosen = pick == null ? null : options[pick];
  const alert = error ? <p role="alert" className="rounded-[8px] bg-negative-bg px-3.5 py-2.5 text-[15px] text-negative">{error}</p> : null;
  const ring = "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-data";
  return (
    <div className="mt-8">
      <form onSubmit={accept} className="space-y-7" noValidate>
        <fieldset className="min-w-0">
          <legend className="mb-3 text-[17px] text-ink" style={{ fontWeight: 500 }}>{options.length > 1 ? "Pick an option" : "Price"}</legend>
          <div className="space-y-2.5">
            {options.map((o, i) => (
              <label key={i} className={`flex items-start gap-3.5 rounded-[16px] border px-4 py-4 transition-colors sm:px-5 ${o.price ? "cursor-pointer" : "opacity-60"} ${pick === i ? "border-ink shadow-[inset_0_0_0_1px_var(--color-ink)]" : "border-control hover:border-ink/50"} ${ring}`}>
                <input type="radio" name="option" className="sr-only" checked={pick === i} disabled={!o.price} onChange={() => { setPick(i); setError(""); }} />
                <span aria-hidden className={`mt-1 grid h-[18px] w-[18px] flex-none place-items-center rounded-full border ${pick === i ? "border-ink bg-ink" : "border-control bg-white"}`}>{pick === i ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] break-words text-ink" style={{ fontWeight: 500 }}>{o.label}</span>
                  {o.note ? <span className="mt-0.5 block text-[15px] leading-6 break-words text-muted">{o.note}</span> : null}
                </span>
                <span className="num flex-none text-[19px] text-ink" style={{ fontWeight: 500 }}>{o.price ?? "Ask us"}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="label text-[14px]" htmlFor="q-name">Your full name</label>
          <input id="q-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="name" maxLength={120} className="input h-12 text-[16px]" />
        </div>
        <div className="space-y-3">
          {no ? null : alert}
          <button className="btn-primary h-14 w-full text-[16px]" disabled={busy}>{busy && !no ? "Sending…" : chosen?.price ? `Accept for ${chosen.price}` : "Accept this quote"}</button>
          <p className="text-[14px] leading-6 text-muted">By accepting, you ask {orgName} to do this work at this price. You don’t pay anything now. They’ll call you to agree a date.</p>
        </div>
      </form>

      <div className="mt-8 border-t border-line pt-6">
        {no ? (
          <form onSubmit={(e) => { e.preventDefault(); if (!why) return setError("Please pick a reason."); void send({ action: "decline", reason: why }); }} className="space-y-4">
            <fieldset className="min-w-0">
              <legend className="mb-3 text-[17px] text-ink" style={{ fontWeight: 500 }}>What’s the reason?</legend>
              <div className="flex flex-wrap gap-2">
                {CUSTOMER_REASONS.map((r) => (
                  <label key={r.value} className={`flex h-11 cursor-pointer items-center rounded-full border px-4 text-[15px] transition-colors ${why === r.value ? "border-ink bg-ink text-white" : "border-control text-ink hover:border-ink/50"} ${ring}`}>
                    <input type="radio" name="why" className="sr-only" checked={why === r.value} onChange={() => { setWhy(r.value); setError(""); }} />
                    {r.label}
                  </label>
                ))}
              </div>
            </fieldset>
            {alert}
            <div className="flex flex-wrap gap-3">
              <button className="btn-secondary h-11 px-4 text-[15px]" disabled={busy}>{busy ? "Sending…" : "Say no to this quote"}</button>
              <button type="button" className="h-11 px-2 text-[15px] text-muted underline underline-offset-2 hover:text-ink" onClick={() => { setNo(false); setError(""); }}>Go back</button>
            </div>
          </form>
        ) : (
          <button type="button" className="text-[15px] text-muted underline underline-offset-2 hover:text-ink" onClick={() => { setNo(true); setError(""); }}>I don’t want to go ahead</button>
        )}
      </div>
    </div>
  );
}
