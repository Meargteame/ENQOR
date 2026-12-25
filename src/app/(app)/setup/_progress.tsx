import { CopyButton } from "../settings/_components/copy-button";
import { fmtPhone } from "@/components/ui";
import { forwardingFor } from "@/lib/onboarding/forwarding";
import type { SetupView } from "@/lib/onboarding/view";

type Progress = Extract<SetupView, { screen: "progress" }>;
const LABEL = { done: "Done", now: "Now", later: "Next" } as const;

/** Where the client's setup stands, and the one thing left for them: forwarding. */
export function SetupProgress({ view }: { view: Progress }) {
  return (
    <div className="grid max-w-[860px] gap-5">
      <ol className="panel divide-y divide-line">
        {view.lines.map((l) => (
          <li key={l.title} className="flex gap-4 px-5 py-4 sm:px-7">
            <span
              className={`mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-full text-[13px] ${l.mark === "done" ? "bg-positive text-white" : l.mark === "now" ? "bg-action text-white" : "border border-control text-faint"}`}
              aria-hidden
            >
              {l.mark === "done" ? "✓" : l.mark === "now" ? "•" : ""}
            </span>
            <div>
              <p className="text-[16px] text-ink" style={{ fontWeight: 500 }}>
                {l.title}
                <span className="sr-only">: {LABEL[l.mark]}</span>
              </p>
              <p className="mt-0.5 text-[15px] text-muted">{l.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      {view.showForwarding && view.number ? <ForwardingCard number={view.number} carrier={view.carrier} /> : null}
    </div>
  );
}

function ForwardingCard({ number, carrier }: { number: string; carrier: Progress["carrier"] }) {
  const g = forwardingFor(carrier, number);
  return (
    <section className="panel px-5 py-6 sm:px-7" aria-labelledby="fw-h">
      <h2 id="fw-h" className="text-[18px] text-ink" style={{ fontWeight: 500 }}>Turn on forwarding for {g.label.replace(/ \(.*/, "")}</h2>
      <p className="mt-1 text-[14px] text-muted">
        Calls you don&rsquo;t answer will go to {fmtPhone(number)}. Your phone still rings first, and customers keep calling the same number.
      </p>
      <ol className="mt-5 grid list-decimal gap-2 pl-5 text-[15px] text-ink">
        {g.steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      {g.dial.length ? (
        <ul className="mt-4 grid gap-2">
          {g.dial.map((d) => (
            <li key={d} className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-paper px-4 py-3">
              <span className="num text-[20px] text-ink select-all" style={{ fontWeight: 500 }}>{d}</span>
              <CopyButton text={d} label="Copy" />
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-paper px-4 py-3">
          <span className="num text-[20px] text-ink select-all" style={{ fontWeight: 500 }}>{fmtPhone(number)}</span>
          <CopyButton text={number.replace(/^\+1/, "")} label="Copy" />
        </div>
      )}
      <p className="mt-5 text-[15px] text-ink">
        <b style={{ fontWeight: 500 }}>Then test it.</b> Call your business number from another phone and let it ring. This page changes to &ldquo;Working&rdquo; when the call reaches us.
      </p>
      <p className="mt-2 text-[14px] text-muted">{g.off}</p>
    </section>
  );
}
