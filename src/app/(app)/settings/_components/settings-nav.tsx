"use client";
import { useEffect, useState } from "react";

export type NavItem = { id: string; label: string; tone?: "danger"; group?: string };

/**
 * Settings sub-navigation: sticky anchor list on desktop, a scrolling chip row on phones.
 * Highlights the section currently in view (scroll-spy).
 */
export function SettingsNav({ items }: { items: NavItem[] }) {
  const [active, setActive] = useState(items[0]?.id ?? "");

  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const first = items.find((i) => seen.get(i.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  return (
    <nav aria-label="Settings sections" className="sticky top-14 z-10 -mx-4 border-b border-line bg-white px-4 sm:-mx-6 sm:px-6 lg:top-8 lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0">
      <ul className="flex gap-1 overflow-x-auto py-2 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:py-0">
        {items.map((it, i) => {
          const on = it.id === active;
          const heading = it.group && it.group !== items[i - 1]?.group ? it.group : null;
          return (
            <li key={it.id} className="flex-none">
              {heading ? (
                <div className={`hidden px-3 pb-1 text-[12px] text-faint lg:block ${i ? "pt-4" : ""}`}>{heading}</div>
              ) : null}
              <a
                href={`#${it.id}`}
                onClick={() => setActive(it.id)}
                aria-current={on ? "location" : undefined}
                className={`flex h-8 items-center rounded-[8px] px-3 text-[13px] whitespace-nowrap transition-colors lg:h-9 lg:text-[14px] ${
                  on
                    ? "bg-ink text-white lg:bg-paper lg:text-ink"
                    : `text-muted hover:bg-paper hover:text-ink ${it.tone === "danger" ? "lg:text-negative" : ""}`
                }`}
                style={{ fontWeight: on ? 500 : 400 }}
              >
                {it.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
