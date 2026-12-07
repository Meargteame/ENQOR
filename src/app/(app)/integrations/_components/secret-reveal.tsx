"use client";
import { useState } from "react";

/** Shows a secret exactly once with Copy / "I've saved it". Parent decides when to render it. */
export function SecretReveal({ title, secret, onDone }: { title: React.ReactNode; secret: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-[14px] bg-[#fdf0f5] p-4 shadow-[inset_0_0_0_1px_rgb(161_42_94/0.2)]" role="status">
      <div className="flex items-start gap-3">
        <KeyGlyph className="mt-0.5 text-[#a12a5e]" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] text-ink" style={{ fontWeight: 500 }}>{title}</p>
          <code className="mt-2.5 block rounded-[8px] bg-white px-3 py-2 font-mono text-[13px] break-all text-ink shadow-[inset_0_0_0_1px_var(--color-line)] select-all">
            {secret}
          </code>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret);
                  setCopied(true);
                } catch {
                  /* clipboard blocked: the text is select-all */
                }
              }}
            >
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={onDone}>
              {copied ? "Done" : "I’ve saved it"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function KeyGlyph({ className = "" }: { className?: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={`flex-none ${className}`} aria-hidden>
      <circle cx="6.5" cy="13.5" r="3.8" fill="currentColor" fillOpacity="0.18" />
      <path d="m9.2 10.8 7.3-7.3M13.6 6.4l2 2M15.6 4.4l1.6 1.6" />
    </svg>
  );
}
