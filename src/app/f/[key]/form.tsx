"use client";
import { useState } from "react";
import Script from "next/script";

declare global {
  interface Window {
    turnstile?: { reset: (widget?: string) => void };
  }
}
import type { OpenStatus } from "./hours";

const CONSENT_LINKS = "See our SMS Terms and Privacy Policy.";

type Service = { value: string; title: string; hint: string; tile: string; icon: React.ReactNode };

const I = (d: React.ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

// Values are the service_type codes the API accepts; no selection posts null.
// Tile colour carries meaning: warm = heat, cool = cooling, neutral for everything else.
export const SERVICES: Service[] = [
  { value: "no_heat", title: "No heat", hint: "Furnace or heat pump not heating", tile: "bg-[#fde6d6] text-[#b4501b]", icon: I(<path d="M10 17.5c3 0 5-2 5-4.8 0-3.2-2.6-4.4-3.4-8.2-1.9 1.3-2.6 3.3-2.4 5-1-.4-1.8-1.4-2-2.6C5.8 8.4 5 10 5 12.7c0 2.8 2 4.8 5 4.8Z" />) },
  { value: "no_cool", title: "No cooling", hint: "AC not working", tile: "bg-[#dfeafd] text-[#1d4fc4]", icon: I(<path d="M10 2.5v15M3.5 6.25l13 7.5M3.5 13.75l13-7.5M8 3.8 10 5.5l2-1.7M8 16.2l2-1.7 2 1.7" />) },
  { value: "repair", title: "Repair", hint: "Noise, leak or something not right", tile: "bg-dusk text-ink", icon: I(<path d="M12.6 3.2a3.8 3.8 0 0 0-4.7 4.9L3.4 12.6a1.6 1.6 0 0 0 2.3 2.3l4.5-4.5a3.8 3.8 0 0 0 4.9-4.7l-2.3 2.3-2-.3-.3-2 2.1-2.5Z" />) },
  { value: "replacement", title: "New system", hint: "Replacement quote", tile: "bg-dusk text-ink", icon: I(<><rect x="3" y="4" width="14" height="10" rx="1.5" /><path d="M6 17h8M6.5 8h7M6.5 10.5h7" /></>) },
  { value: "maintenance", title: "Maintenance", hint: "Tune-up or check-up", tile: "bg-dusk text-ink", icon: I(<><circle cx="10" cy="10" r="7" /><path d="m6.8 10.2 2.2 2.2 4.3-4.6" /></>) },
  { value: "other", title: "Something else", hint: "Tell us below", tile: "bg-dusk text-ink", icon: I(<path d="M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.5 3v-3H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z" />) },
];

export const big = "input h-12 text-[16px]";

export function Legend({ children }: { children: React.ReactNode }) {
  return (
    <legend className="mb-3 text-[17px] text-ink" style={{ fontWeight: 500 }}>
      {children}
    </legend>
  );
}

export function Captcha({ siteKey }: { siteKey: string | null }) {
  if (!siteKey) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
      <div className="cf-turnstile" data-sitekey={siteKey} data-size="flexible" />
    </>
  );
}

/** The opt-in box. Its wording is stored with the lead, so it must stay the text carriers approved. */
export function Consent({ text }: { text: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-5 text-muted">
      <input type="checkbox" name="sms_consent" className="mt-0.5 h-4 w-4 flex-none accent-black" />
      <span>
        {text.endsWith(CONSENT_LINKS) ? (
          <>
            {text.slice(0, -CONSENT_LINKS.length)}See our{" "}
            <a href="/sms-terms" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-ink">SMS Terms</a> and{" "}
            <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-ink">Privacy Policy</a>.
          </>
        ) : (
          text
        )}
      </span>
    </label>
  );
}

export function EnquiryForm({
  publicKey,
  consentText,
  phone,
  orgName,
  status,
  captchaSiteKey = null,
  compact = false,
}: {
  /** The short version shown inside a website's "Text us" button. */
  compact?: boolean;
  publicKey: string;
  captchaSiteKey?: string | null;
  consentText: string;
  phone: string | null;
  orgName: string;
  status: OpenStatus | null;
}) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ texts: boolean; urgent: boolean }>({ texts: false, urgent: false });

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (!String(fd.get("phone") ?? "").trim() && !String(fd.get("email") ?? "").trim()) {
      setError("Please give us a phone number or an email so we can reach you.");
      setState("error");
      return;
    }
    setState("sending");
    const body = {
      key: publicKey,
      name: fd.get("name"),
      phone: fd.get("phone"),
      email: fd.get("email"),
      address: fd.get("address"),
      message: fd.get("message"),
      service_type: fd.get("service_type") || null,
      sms_consent: fd.get("sms_consent") === "on",
      consent_text: consentText,
      page_url: window.location.href,
      website: fd.get("website"),
      captcha: fd.get("cf-turnstile-response"),
    };
    try {
      const res = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setSent({
          texts: body.sms_consent && Boolean(String(body.phone ?? "").trim()),
          urgent: body.service_type === "no_heat" || body.service_type === "no_cool",
        });
        return setState("done");
      }
      setError(json.error ?? "Something went wrong.");
      if (captchaSiteKey) window.turnstile?.reset(); // a token works once
    } catch {
      setError("We couldn’t send that. Check your connection and try again.");
    }
    setState("error");
  }

  if (state === "done") {
    const steps: Array<{ dot: string; title: string; body: string }> = [
      { dot: "bg-lime", title: "Request sent", body: `${orgName} has it now.` },
      status && !status.open
        ? { dot: "bg-wait", title: "We’re closed right now", body: `We’ll get back to you ${status.when}.` }
        : { dot: "bg-action", title: "We’ll be in touch shortly", body: "Someone from the team will call or message you." },
      ...(sent.texts ? [{ dot: "bg-[#8fb0ff]", title: "Updates by text", body: "We’ll text you about this request. Reply STOP any time." }] : []),
    ];
    return (
      <div role="status" className="panel mt-10 overflow-hidden">
        <div className="p-6 sm:p-8">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-positive-bg" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="#0b6b34" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <h2 className="mt-5 text-[28px] leading-tight tracking-[-0.025em] text-ink" style={{ fontWeight: 500 }}>Thanks, we’ve got it.</h2>
          <ol className="relative mt-6">
            <span className="absolute top-2 bottom-2 left-[4.5px] w-px bg-line" aria-hidden />
            {steps.map((s) => (
              <li key={s.title} className="relative grid grid-cols-[10px_1fr] gap-4 pb-5 last:pb-0">
                <span className={`mt-[7px] h-2.5 w-2.5 rounded-full ring-4 ring-white ${s.dot}`} aria-hidden />
                <div>
                  <div className="text-[16px] text-ink" style={{ fontWeight: 500 }}>{s.title}</div>
                  <p className="text-[15px] leading-6 text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        {phone ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-6 py-4 sm:px-8">
            <span className="text-[15px] text-muted">{sent.urgent || (status && !status.open) ? "Can’t wait?" : "Prefer to talk?"}</span>
            <a href={`tel:${phone.replace(/[^0-9+]/g, "")}`} className="btn-secondary h-10 px-4 text-[15px]">
              Call <span className="num">{phone}</span>
            </a>
          </div>
        ) : null}
      </div>
    );
  }

  if (compact) {
    return (
      <form onSubmit={submit} className="mt-4 space-y-3.5" noValidate>
        <div>
          <label className="label text-[14px]" htmlFor="ef-message">What&apos;s happening?</label>
          <textarea id="ef-message" name="message" rows={3} className="textarea text-[16px]" placeholder="AC is making a loud noise" />
        </div>
        <div>
          <label className="label text-[14px]" htmlFor="ef-name">Your name</label>
          <input id="ef-name" name="name" autoComplete="name" className={big} />
        </div>
        <div>
          <label className="label text-[14px]" htmlFor="ef-phone">Mobile number</label>
          <input id="ef-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" className={big} />
        </div>
        <Captcha siteKey={captchaSiteKey} />
        <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
        <Consent text={consentText} />
        <button className="btn-primary h-12 w-full text-[16px]" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send"}
        </button>
        {state === "error" ? <p role="alert" className="rounded-[8px] bg-negative-bg px-3.5 py-2.5 text-[15px] text-negative">{error}</p> : null}
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="mt-10 space-y-10" noValidate>
      <fieldset>
        <Legend>What do you need?</Legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SERVICES.map((s) => (
            <label
              key={s.value}
              className="group relative flex min-h-[112px] cursor-pointer flex-col rounded-[14px] border border-control bg-white p-3.5 transition-colors hover:border-ink/50 has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-checked:ring-inset has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-data"
            >
              <input type="radio" name="service_type" value={s.value} className="sr-only" />
              <span className="flex items-start justify-between gap-2">
                <span className={`grid h-9 w-9 place-items-center rounded-[10px] ${s.tile}`}>{s.icon}</span>
                <span className="mt-0.5 h-4 w-4 flex-none rounded-full border border-control bg-white group-has-checked:border-[5px] group-has-checked:border-ink" aria-hidden />
              </span>
              <span className="mt-3 text-[15px] leading-5 text-ink" style={{ fontWeight: 500 }}>{s.title}</span>
              <span className="mt-0.5 text-[13px] leading-[1.35] text-muted">{s.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <Legend>How do we reach you?</Legend>
        <div>
          <label className="label text-[14px]" htmlFor="ef-name">Your name</label>
          <input id="ef-name" name="name" required autoComplete="name" className={big} />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label text-[14px]" htmlFor="ef-phone">Mobile number</label>
            <input id="ef-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" className={big} />
          </div>
          <div>
            <label className="label text-[14px]" htmlFor="ef-email">Email</label>
            <input id="ef-email" name="email" type="email" autoComplete="email" className={big} />
          </div>
        </div>
        <p className="-mt-2 text-[13px] text-faint">A phone number or an email is enough.</p>
        <div>
          <label className="label text-[14px]" htmlFor="ef-address">Address or ZIP code</label>
          <input id="ef-address" name="address" autoComplete="street-address" className={big} />
        </div>
      </fieldset>

      <fieldset>
        <Legend>What’s happening?</Legend>
        <label className="sr-only" htmlFor="ef-message">Describe the problem</label>
        <textarea id="ef-message" name="message" rows={4} className="textarea text-[16px]" placeholder="System age, what it’s doing, when it started" />
      </fieldset>

      <Captcha siteKey={captchaSiteKey} />

      {/* honeypot */}
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <div className="space-y-5 border-t border-line pt-6">
        <Consent text={consentText} />
        <button className="btn-primary h-14 w-full text-[16px]" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send request"}
        </button>
        {state === "error" ? (
          <p role="alert" className="rounded-[8px] bg-negative-bg px-3.5 py-2.5 text-[15px] text-negative">
            {error}
            {phone ? <> You can also call us on <span className="num whitespace-nowrap">{phone}</span>.</> : null}
          </p>
        ) : null}
      </div>
    </form>
  );
}
