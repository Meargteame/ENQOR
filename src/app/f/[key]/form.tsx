"use client";
import { useState } from "react";

// Values are the service_type codes the API accepts; no selection posts null.
const SERVICES: Array<{ value: string; title: string; hint: string; urgent?: boolean }> = [
  { value: "no_heat", title: "No heat", hint: "Furnace or heat pump not heating", urgent: true },
  { value: "no_cool", title: "No cooling", hint: "AC not working", urgent: true },
  { value: "repair", title: "Repair", hint: "Noise, leak or something not right" },
  { value: "replacement", title: "New system", hint: "Replacement quote" },
  { value: "maintenance", title: "Maintenance", hint: "Tune-up or check-up" },
  { value: "other", title: "Something else", hint: "Tell us below" },
];

const big = "input h-12 text-[16px]";

export function EnquiryForm({ publicKey, consentText, phone }: { publicKey: string; consentText: string; phone: string | null }) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");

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
    };
    try {
      const res = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) return setState("done");
      setError(json.error ?? "Something went wrong.");
    } catch {
      setError("We couldn't send that — check your connection.");
    }
    setState("error");
  }

  if (state === "done") {
    return (
      <div role="status" className="panel mt-10 overflow-hidden">
        <div className="p-6 sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-positive-bg" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M4 10.5l4 4 8-9" stroke="#0b6b34" strokeWidth="2" />
            </svg>
          </span>
          <h2 className="mt-5 text-[28px] leading-tight tracking-[-0.025em] text-ink" style={{ fontWeight: 500 }}>Thanks — we&apos;ve got it.</h2>
          <p className="mt-2 text-[17px] leading-[1.55] text-muted">Someone will be in touch shortly.{phone ? ` If it's urgent, call ${phone}.` : ""}</p>
        </div>
        {phone ? (
          <div className="border-t border-line bg-paper px-6 py-4 sm:px-8">
            <a href={`tel:${phone.replace(/[^0-9+]/g, "")}`} className="link num text-[15px]">Call {phone}</a>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-10 space-y-10" noValidate>
      <fieldset>
        <legend className="mb-3 text-[17px] text-ink" style={{ fontWeight: 500 }}>What do you need?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SERVICES.map((s) => (
            <label
              key={s.value}
              className="group relative flex min-h-[84px] cursor-pointer flex-col justify-between rounded-lg border border-control bg-white p-3.5 transition-colors hover:border-ink/50 has-checked:border-ink has-checked:bg-mint has-checked:ring-1 has-checked:ring-ink has-checked:ring-inset has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-data"
            >
              <input type="radio" name="service_type" value={s.value} className="sr-only" />
              <span className="flex items-start justify-between gap-2">
                <span className="text-[15px] leading-5 text-ink" style={{ fontWeight: 500 }}>{s.title}</span>
                <span className="mt-0.5 h-4 w-4 flex-none rounded-full border border-control bg-white group-has-checked:border-[5px] group-has-checked:border-ink" aria-hidden />
              </span>
              <span className="mt-2 text-[13px] leading-[1.35] text-muted">{s.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="mb-3 text-[17px] text-ink" style={{ fontWeight: 500 }}>How do we reach you?</legend>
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

      <div>
        <label className="mb-3 block text-[17px] text-ink" style={{ fontWeight: 500 }} htmlFor="ef-message">What&apos;s happening?</label>
        <textarea id="ef-message" name="message" rows={4} className="textarea text-[16px]" placeholder="System age, what it's doing, when it started" />
      </div>

      {/* honeypot */}
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <div className="space-y-5 border-t border-line pt-6">
        <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-5 text-muted">
          <input type="checkbox" name="sms_consent" className="mt-0.5 h-4 w-4 flex-none accent-black" />
          <span>{consentText}</span>
        </label>
        <button className="btn-primary h-14 w-full text-[16px]" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send request"}
        </button>
        {state === "error" ? (
          <p role="alert" className="rounded-[8px] bg-negative-bg px-3.5 py-2.5 text-[15px] text-negative">
            {error}
            {phone ? ` You can also call us on ${phone}.` : ""}
          </p>
        ) : null}
      </div>
    </form>
  );
}
