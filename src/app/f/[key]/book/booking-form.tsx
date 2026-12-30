"use client";
import { useEffect, useRef, useState } from "react";
import type { SlotDay } from "@/lib/workflows/booking-rules";
import { Captcha, Consent, Legend, SERVICES, big } from "../form";

type Done = { result: "booked" | "callback" | "danger"; when: string; texts: boolean; emailed: boolean; advice?: string };

export function BookingForm(p: {
  publicKey: string;
  orgName: string;
  phone: string | null;
  days: SlotDay[];
  feeNote: string | null;
  consentText: string;
  captchaSiteKey: string | null;
  enquireHref: string;
  embed: boolean;
}) {
  const [days, setDays] = useState(p.days);
  const [date, setDate] = useState(p.days[0]?.date ?? "");
  const [slot, setSlot] = useState("");
  const [service, setService] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gone, setGone] = useState("");
  const times = useRef<HTMLFieldSetElement>(null);
  const [done, setDone] = useState<Done | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const day = days.find((d) => d.date === date) ?? days[0];
  const picked = days.flatMap((d) => d.slots.map((s) => ({ ...s, day: d.long }))).find((s) => s.startsAt === slot);
  const urgent = service === "no_heat" || service === "no_cool";
  const tel = p.phone ? `tel:${p.phone.replace(/[^0-9+]/g, "")}` : null;
  // The answer replaces a long form, so it could land above what's on screen.
  useEffect(() => {
    if (done) top.current?.focus();
  }, [done]);
  // Next to the times, which are far above the button they just pressed.
  useEffect(() => {
    if (gone) times.current?.scrollIntoView({ block: "start" });
  }, [gone]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (k: string) => String(fd.get(k) ?? "").trim();
    const missing = !picked ? "Please pick a time." : !text("name") ? "Please add your name." : !text("phone") ? "Please add your phone number." : text("address").length < 5 ? "Please add the address we should come to." : "";
    if (missing) return setError(missing);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: p.publicKey,
          starts_at: picked!.startsAt,
          ends_at: picked!.endsAt,
          name: text("name"),
          phone: text("phone"),
          email: text("email"),
          address: text("address"),
          message: text("message"),
          service_type: service || null,
          sms_consent: fd.get("sms_consent") === "on",
          consent_text: p.consentText,
          page_url: window.location.href,
          website: fd.get("website"),
          captcha: fd.get("cf-turnstile-response"),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) return setDone({ ...json, when: `${picked!.day}, ${picked!.label}` });
      if (Array.isArray(json.days)) {
        setDays(json.days);
        setSlot("");
        if (!json.days.some((d: SlotDay) => d.date === date)) setDate(json.days[0]?.date ?? "");
        setGone(json.error ?? "Please pick another time.");
      } else setError(json.error ?? "Something went wrong.");
      if (p.captchaSiteKey) window.turnstile?.reset(); // a token works once
    } catch {
      setError("We couldn’t send that. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const call = tel ? <a href={tel} target={p.embed ? "_top" : undefined} className="btn-secondary h-11 px-4 text-[15px]">Call <span className="num">{p.phone}</span></a> : null;

  if (done) {
    const title = done.result === "booked" ? "You’re booked." : done.result === "danger" ? "Please get to safety first." : "Thanks, we’ve got your request.";
    return (
      <div ref={top} tabIndex={-1} role="status" className="panel mt-8 p-6 sm:p-8" style={{ outline: "none" }}>
        <h2 className="text-[28px] leading-tight tracking-[-0.025em] text-ink" style={{ fontWeight: 500 }}>{title}</h2>
        {done.result === "booked" ? (
          <>
            <p className="num mt-4 text-[19px] text-ink" style={{ fontWeight: 500 }}>{done.when}</p>
            <p className="mt-1 text-[15px] leading-6 text-muted">
              {p.orgName} will arrive in that window. {done.texts ? "We’ll text you a confirmation and a reminder." : done.emailed ? "We’ve emailed you the time." : "Please make a note of the time."}
              {urgent ? " Someone will also call you as soon as they can." : ""}
            </p>
          </>
        ) : (
          <p className="mt-3 text-[16px] leading-6 text-ink">{done.result === "danger" ? `${done.advice} We’ve told ${p.orgName}, and no visit was booked.` : `${p.orgName} will call you to agree a time.`}</p>
        )}
        {call ? <div className="mt-6 flex flex-wrap items-center gap-3">{call}<span className="text-[14px] text-muted">{done.result === "booked" ? "To change or cancel." : ""}</span></div> : null}
      </div>
    );
  }

  if (!days.length) {
    return (
      <div className="panel mt-8 p-6 sm:p-8">
        <h2 className="h2">No open times right now</h2>
        <p className="mt-1.5 text-[15px] text-muted">Send us your request instead, and we’ll find a time together.</p>
        <div className="mt-5 flex flex-wrap gap-3"><a href={p.enquireHref} className="btn-primary h-11 px-4 text-[15px]">Send a request</a>{call}</div>
      </div>
    );
  }

  const radio = "sr-only";
  const box = "flex cursor-pointer items-center justify-center rounded-[12px] border border-control bg-white text-center text-ink transition-colors hover:border-ink/50 has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-data";
  return (
    <form onSubmit={submit} className={p.embed ? "mt-5 space-y-7" : "mt-10 space-y-10"} noValidate>
      <div>
        <label htmlFor="bk-service" className="mb-3 block text-[17px] text-ink" style={{ fontWeight: 500 }}>What do you need?</label>
        <select id="bk-service" value={service} onChange={(e) => setService(e.target.value)} className={big}>
          <option value="">Choose one</option>
          {SERVICES.map((s) => <option key={s.value} value={s.value}>{s.title}</option>)}
        </select>
        {urgent && tel ? <p className="mt-3 rounded-[10px] bg-[#fde6d6] px-3.5 py-2.5 text-[15px] text-ink">Need help today? <a href={tel} target={p.embed ? "_top" : undefined} className="num whitespace-nowrap underline underline-offset-2">Call {p.phone}</a>. It’s faster than booking.</p> : null}
      </div>

      <fieldset ref={times} className="min-w-0 scroll-mt-4">
        <Legend>When should we come?</Legend>
        {gone ? <p role="alert" className="mb-3 rounded-[8px] bg-negative-bg px-3.5 py-2.5 text-[15px] text-negative">{gone}</p> : null}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {days.map((d) => (
            <label key={d.date} className={`${box} h-[60px] w-[76px] flex-none flex-col`}>
              <input type="radio" name="day" className={radio} checked={d.date === day!.date} onChange={() => { setDate(d.date); setSlot(""); }} />
              <span className="text-[13px] opacity-70">{d.weekday}</span>
              <span className="num text-[15px]" style={{ fontWeight: 500 }}>{d.short}</span>
            </label>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {day!.slots.map((s) => (
            <label key={s.startsAt} className={`${box} num h-12 text-[15px]`}>
              <input type="radio" name="slot" className={radio} checked={slot === s.startsAt} onChange={() => { setSlot(s.startsAt); setError(""); setGone(""); }} aria-label={`${day!.long}, ${s.label}`} />
              {s.label}
            </label>
          ))}
        </div>
        <p className="mt-3 text-[14px] text-muted">We arrive some time in the window you pick.{p.feeNote ? ` ${p.feeNote}${/[.!?]$/.test(p.feeNote) ? "" : "."}` : ""}</p>
      </fieldset>

      <fieldset className="min-w-0 space-y-5">
        <Legend>Where and who?</Legend>
        <div>
          <label className="label text-[14px]" htmlFor="bk-address">Address</label>
          <input id="bk-address" name="address" autoComplete="street-address" className={big} placeholder="12 Oak St, Columbus 43215" />
        </div>
        <div className={p.embed ? "space-y-5" : "grid gap-5 sm:grid-cols-2"}>
          <div>
            <label className="label text-[14px]" htmlFor="bk-name">Your name</label>
            <input id="bk-name" name="name" autoComplete="name" className={big} />
          </div>
          <div>
            <label className="label text-[14px]" htmlFor="bk-phone">Mobile number</label>
            <input id="bk-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" className={big} />
          </div>
        </div>
        <div>
          <label className="label text-[14px]" htmlFor="bk-email">Email (optional)</label>
          <input id="bk-email" name="email" type="email" autoComplete="email" className={big} />
        </div>
        <div>
          <label className="label text-[14px]" htmlFor="bk-message">Anything we should know? (optional)</label>
          <textarea id="bk-message" name="message" rows={3} className="textarea text-[16px]" placeholder="What it’s doing, gate code, pets" />
        </div>
      </fieldset>

      <Captcha siteKey={p.captchaSiteKey} />
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

      <div className="space-y-5 border-t border-line pt-6">
        <Consent text={p.consentText} />
        <button className="btn-primary h-14 w-full text-[16px]" disabled={busy}>{busy ? "Booking…" : picked ? `Book ${picked.day}, ${picked.label}` : "Book this visit"}</button>
        {error ? <p role="alert" className="rounded-[8px] bg-negative-bg px-3.5 py-2.5 text-[15px] text-negative">{error}</p> : null}
        <p className="text-center text-[14px] text-muted">No time that suits you? <a href={p.enquireHref} className="underline underline-offset-2 hover:text-ink">Send a request instead</a></p>
      </div>
    </form>
  );
}
