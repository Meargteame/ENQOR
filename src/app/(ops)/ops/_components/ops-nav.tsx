"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/ops", label: "Businesses", match: (p: string) => p === "/ops" || (p.startsWith("/ops/") && !p.startsWith("/ops/system")) },
  { href: "/ops/system", label: "System", match: (p: string) => p.startsWith("/ops/system") },
  { href: "/crm", label: "Sales CRM", match: () => false },
];

export function OpsNav() {
  const path = usePathname();
  return (
    <nav aria-label="Operator console" className="flex gap-1">
      {ITEMS.map((it) => {
        const active = it.match(path);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={`flex h-8 items-center rounded-full px-3.5 text-[13px] transition-colors ${
              active ? "bg-white/12 text-white" : "text-white/60 hover:text-white"
            }`}
            style={{ fontWeight: 500 }}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
