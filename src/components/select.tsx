"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export type SelectOption = {
  value: string;
  label: string;
  /** Optional small visual shown before the label (e.g. a job-type icon). */
  icon?: React.ReactNode;
  /** Optional second line in the menu, e.g. "Can change settings". */
  hint?: string;
};

type Props = {
  id?: string;
  name: string;
  options: SelectOption[];
  defaultValue?: string;
  disabled?: boolean;
  /** "md" matches `.input` (36px); "lg" matches the 48px onboarding fields; "bare" is the borderless sidebar style. */
  size?: "md" | "lg" | "bare";
  /** Submit the surrounding form as soon as a new value is picked (org switcher). */
  submitOnChange?: boolean;
  onChange?: (value: string) => void;
  className?: string;
  "aria-label"?: string;
};

const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="flex-none text-faint">
    <path d="m3 4.5 3 3 3-3" />
  </svg>
);
const Check = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="flex-none text-action">
    <path d="m3.5 8.5 3 3 6-7" />
  </svg>
);

/**
 * ENQOR dropdown. Replaces the browser's native <select> so the open menu matches the design system.
 * Posts its value through a hidden input, so it works inside plain server-action forms.
 * Keyboard: ↑/↓, Home/End, Enter/Space to pick, Esc to close, type a letter to jump.
 */
export function Select({ id, name, options, defaultValue, disabled, size = "md", submitOnChange, onChange, className = "", ...rest }: Props) {
  const autoId = useId();
  const triggerId = id ?? `sel-${autoId}`;
  const listId = `${triggerId}-list`;
  const [value, setValue] = useState(defaultValue ?? options[0]?.value ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIndex];

  const openMenu = useCallback(() => {
    if (disabled) return;
    setActive(selectedIndex);
    setOpen(true);
  }, [disabled, selectedIndex]);

  const pick = useCallback(
    (i: number) => {
      const o = options[i];
      if (!o) return;
      setOpen(false);
      triggerRef.current?.focus();
      if (o.value === value) return;
      setValue(o.value);
      onChange?.(o.value);
      if (submitOnChange) {
        // Let the hidden input pick up the new value before submitting.
        requestAnimationFrame(() => inputRef.current?.form?.requestSubmit());
      }
    },
    [options, value, onChange, submitOnChange],
  );

  // Open upwards when there isn't room below (e.g. near the bottom of a side panel).
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    const need = Math.min(options.length * 40 + 12, 340);
    setUp(window.innerHeight - r.bottom < need && r.top > need);
  }, [open, options.length]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    const last = options.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) openMenu();
        else setActive((a) => Math.min(a + 1, last));
        return;
      case "ArrowUp":
        e.preventDefault();
        if (!open) openMenu();
        else setActive((a) => Math.max(a - 1, 0));
        return;
      case "Home":
        if (open) {
          e.preventDefault();
          setActive(0);
        }
        return;
      case "End":
        if (open) {
          e.preventDefault();
          setActive(last);
        }
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) pick(active);
        else openMenu();
        return;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        return;
      case "Tab":
        setOpen(false);
        return;
    }
    // Type-to-jump: match the start of a label.
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = Date.now();
      typed.current.text = now - typed.current.at > 700 ? e.key.toLowerCase() : typed.current.text + e.key.toLowerCase();
      typed.current.at = now;
      const from = open ? active : selectedIndex;
      const order = [...options.keys()].map((k) => (k + from + (typed.current.text.length === 1 ? 1 : 0)) % options.length);
      const hit = order.find((k) => options[k]!.label.toLowerCase().startsWith(typed.current.text));
      if (hit !== undefined) {
        if (open) setActive(hit);
        else {
          setValue(options[hit]!.value);
          onChange?.(options[hit]!.value);
        }
      }
    }
  }

  const sizes = {
    md: "input flex items-center gap-2 text-left",
    lg: "input flex h-12 items-center gap-2 text-left text-[16px]",
    bare: "flex h-7 w-full items-center gap-2 rounded-md bg-transparent text-left text-[14px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
  } as const;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <input ref={inputRef} type="hidden" name={name} value={value} disabled={disabled} />
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={rest["aria-label"]}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={`${sizes[size]} ${open && size !== "bare" ? "border-ink" : ""} cursor-pointer disabled:cursor-not-allowed`}
        style={size === "bare" ? { fontWeight: 500 } : undefined}
      >
        {selected?.icon ? <span className="flex-none text-muted">{selected.icon}</span> : null}
        <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
        <span className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}>
          <Chevron />
        </span>
      </button>

      {open ? (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-labelledby={triggerId}
          tabIndex={-1}
          className={`absolute right-0 z-50 max-h-[340px] w-max min-w-full max-w-[340px] overflow-auto rounded-[12px] bg-white p-1.5 shadow-[0_0_0_1px_var(--color-line),0_12px_32px_-12px_rgb(37_37_37/0.28)] ${
            up ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {options.map((o, i) => {
            const isSel = o.value === value;
            const isActive = i === active;
            return (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                data-i={i}
                role="option"
                aria-selected={isSel}
                onPointerEnter={() => setActive(i)}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
                className={`flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[14px] ${isActive ? "bg-[#f3f0e8]" : ""} ${
                  isSel ? "text-ink" : "text-muted"
                }`}
                style={isSel ? { fontWeight: 500 } : undefined}
              >
                {o.icon ? <span className={`flex-none ${isSel ? "text-ink" : "text-faint"}`}>{o.icon}</span> : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{o.label}</span>
                  {o.hint ? <span className="block text-[12px] text-faint" style={{ fontWeight: 400 }}>{o.hint}</span> : null}
                </span>
                {isSel ? <Check /> : <span className="w-[14px] flex-none" />}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
