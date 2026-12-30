"use client";
import { useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";

type Action = (fd: FormData) => Promise<void>;
type Mode = "text" | "note" | "call";

const OUTCOMES = [
  ["reached", "Reached"],
  ["voicemail", "Voicemail"],
  ["no_answer", "No answer"],
] as const;

/**
 * Everything that adds to the conversation, in one place: text the customer, leave a team note,
 * or log how a call went. The header's "More" menu opens a tab by clicking it (ids log-call / add-note).
 */
export function Composer({
  firstName,
  placeholder,
  canText,
  cantTextReason,
  photoAsk,
  actions,
}: {
  firstName: string;
  placeholder: string;
  canText: boolean;
  cantTextReason: string;
  /** Ready-made text asking for a photo, put in the box to edit and send. */
  photoAsk: string;
  actions: { text: Action; note: Action; call: Action };
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const askForPhoto = () => {
    const el = box.current;
    if (!el) return;
    el.value = el.value.trim() ? `${el.value.trimEnd()} ${photoAsk.replace(/^Hi [^,]+, c/, "C")}` : photoAsk;
    el.focus();
  };
  const [mode, setMode] = useState<Mode>(canText ? "text" : "note");
  const tabs: Array<{ key: Mode; label: string; id?: string; icon: React.ReactNode }> = [
    {
      key: "text",
      label: "Text",
      icon: <path d="M2.5 4.2A1.7 1.7 0 0 1 4.2 2.5h7.6a1.7 1.7 0 0 1 1.7 1.7v5.1a1.7 1.7 0 0 1-1.7 1.7H7L4 13.5V11h.2a1.7 1.7 0 0 1-1.7-1.7Z" />,
    },
    { key: "note", label: "Note", id: "add-note", icon: <path d="M3 2.5h7l3 3V13a.5.5 0 0 1-.5.5h-9.5A.5.5 0 0 1 2.5 13V3a.5.5 0 0 1 .5-.5ZM5.5 7h5M5.5 9.8h3.5" /> },
    {
      key: "call",
      label: "Log a call",
      id: "log-call",
      icon: <path d="M3.5 1.8h2.6l1.3 3.4-1.7 1.1a7.3 7.3 0 0 0 2.9 2.9l1.1-1.7 3.4 1.3v2.6a1.3 1.3 0 0 1-1.3 1.3A10.9 10.9 0 0 1 2.2 3.1 1.3 1.3 0 0 1 3.5 1.8Z" />,
    },
  ];

  return (
    <div className="border-t border-line bg-white px-3 pt-2.5 pb-3 sm:px-4 xl:rounded-b-[18px]">
      <div role="tablist" aria-label="Add to the conversation" className="mb-2 flex gap-1">
        {tabs.map((t) => {
          const on = mode === t.key;
          return (
            <button
              key={t.key}
              id={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-activate
              onClick={() => setMode(t.key)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors ${on ? "bg-ink text-white" : "text-muted hover:bg-paper hover:text-ink"}`}
              style={{ fontWeight: on ? 500 : 400 }}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {t.icon}
              </svg>
              {t.label}
            </button>
          );
        })}
      </div>

      {mode === "text" ? (
        canText ? (
          <form action={actions.text} key="text">
            <label htmlFor="sms-body" className="sr-only">Text {firstName}</label>
            <div className="flex items-end gap-2 rounded-[16px] border border-control bg-white p-1.5 pl-3.5 transition-colors focus-within:border-ink">
              <textarea ref={box} id="sms-body" name="body" rows={2} required className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 text-ink placeholder:text-faint focus:outline-none" placeholder={placeholder} />
              <SubmitButton className="btn-primary h-9 flex-none" pending="Sending…">Send</SubmitButton>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[12px] text-faint">
              <p>From your business number. Sending stops the automatic follow-ups.</p>
              <button type="button" onClick={askForPhoto} className="text-muted underline underline-offset-2 hover:text-ink">Ask for a photo</button>
            </div>
          </form>
        ) : (
          <p className="flex items-center gap-2 rounded-[12px] bg-paper px-3.5 py-3 text-[13px] text-muted">
            <span className="h-2 w-2 flex-none rounded-full bg-negative" aria-hidden />
            {cantTextReason} Call or email them instead.
          </p>
        )
      ) : null}

      {mode === "note" ? (
        <form action={actions.note} key="note">
          <label htmlFor="note" className="sr-only">Note</label>
          <div className="flex items-end gap-2 rounded-[16px] border border-control bg-[#fffbea] p-1.5 pl-3.5 transition-colors focus-within:border-ink">
            <textarea id="note" name="note" rows={2} required autoFocus className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 text-ink placeholder:text-faint focus:outline-none" placeholder="Gate code, what they told you on the phone…" />
            <SubmitButton className="btn-secondary h-9 flex-none" pending="Saving…">Save note</SubmitButton>
          </div>
          <p className="mt-1.5 px-1 text-[12px] text-faint">Only your team sees notes.</p>
        </form>
      ) : null}

      {mode === "call" ? (
        <form action={actions.call} key="call" className="space-y-2">
          <fieldset>
            <legend className="sr-only">How did the call go?</legend>
            <div className="flex flex-wrap gap-1.5">
              {OUTCOMES.map(([v, l]) => (
                <label
                  key={v}
                  className="inline-flex h-8 cursor-pointer items-center rounded-full border border-line bg-white px-3.5 text-[13px] text-muted hover:text-ink has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-data"
                >
                  <input type="radio" name="outcome" value={v} defaultChecked={v === "reached"} className="sr-only" />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <label htmlFor="call-note" className="sr-only">Note</label>
            <input id="call-note" name="note" className="input" placeholder="What happened? (optional)" />
            <SubmitButton className="btn-secondary flex-none" pending="Saving…">Save call</SubmitButton>
          </div>
        </form>
      ) : null}
    </div>
  );
}
