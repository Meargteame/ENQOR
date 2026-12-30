"use client";

export type Via = "sms" | "email" | "self";
/** Where the quote's link can go for this customer. Null while quote pages aren't set up. */
export type SendRoutes = { sms: string | null; smsWhy: string | null; email: string | null };

export const firstRoute = (r: SendRoutes | null): Via => (r?.sms ? "sms" : r?.email ? "email" : "self");

/** How the quote reaches the customer: ENQOR texts or emails its link, or the team already sent it themselves. */
export function SendBy({ routes, via, onChange, self = true }: { routes: SendRoutes; via: Via; onChange: (v: Via) => void; self?: boolean }) {
  const all: Array<{ v: Via; label: string; to?: string }> = [
    ...(routes.sms ? [{ v: "sms" as const, label: "Text", to: routes.sms }] : []),
    ...(routes.email ? [{ v: "email" as const, label: "Email", to: routes.email }] : []),
    ...(self ? [{ v: "self" as const, label: "I sent it myself" }] : []),
  ];
  return (
    <fieldset className="min-w-0">
      <legend className="label">Send it by</legend>
      <div className="flex flex-wrap gap-1.5">
        {all.map((w) => (
          <label key={w.v} className={`inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[13px] transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-data ${via === w.v ? "bg-ink text-white" : "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-paper"}`}>
            <input type="radio" name="via" value={w.v} checked={via === w.v} onChange={() => onChange(w.v)} className="sr-only" />
            {w.label}
            {w.to ? <span className="num truncate opacity-70">{w.to}</span> : null}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-[12px] text-faint">
        {via === "self" ? "Nothing is sent. ENQOR tracks it and follows up." : "They get a link where they can read it and accept."}
        {!routes.sms && routes.smsWhy ? ` ${routes.smsWhy}` : ""}
      </p>
    </fieldset>
  );
}
