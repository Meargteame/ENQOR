"use client";
import { useEffect, useRef } from "react";

/**
 * "More" overflow menu for the lead header. Items jump to a section in the review panel
 * (opening it if it is a <details>) and focus its first field. Extra server forms can be
 * passed as children.
 */
export function LeadMenu({ items, children }: { items: Array<{ label: string; target: string; danger?: boolean }>; children?: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  const go = (id: string) => {
    if (ref.current) ref.current.open = false;
    const el = document.getElementById(id);
    if (!el) return;
    if (el instanceof HTMLDetailsElement) el.open = true;
    // Composer tabs (Note, Log a call) open by being clicked.
    if (el.dataset.activate !== undefined) el.click();
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    const field = el.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button");
    field?.focus({ preventScroll: true });
  };

  return (
    <details ref={ref} className="group relative flex-1 sm:flex-none">
      <summary className="btn-secondary w-full list-none [&::-webkit-details-marker]:hidden" aria-label="More actions">
        More
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="transition-transform group-open:rotate-180">
          <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-line bg-white p-1" role="menu">
        {items.map((it) => (
          <button
            key={it.target}
            type="button"
            role="menuitem"
            onClick={() => go(it.target)}
            className={`flex h-9 w-full items-center rounded-md px-3 text-left text-[14px] hover:bg-paper ${it.danger ? "text-negative" : "text-ink"}`}
          >
            {it.label}
          </button>
        ))}
        {children ? <div className="mt-1 border-t border-rule pt-1" onSubmit={() => ref.current && (ref.current.open = false)}>{children}</div> : null}
      </div>
    </details>
  );
}
