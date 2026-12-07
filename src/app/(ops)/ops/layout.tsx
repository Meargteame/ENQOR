import type { Metadata } from "next";
import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { Mark } from "@/components/ui";
import { OpsNav } from "./_components/ops-nav";

export const metadata: Metadata = { title: "Operator console · ENQOR", robots: { index: false, follow: false } };

/** A dark bar marks this as our internal console, so it's never mistaken for a business's app. */
export default async function OpsLayout({ children }: { children: React.ReactNode }) {
  const op = await requireOperator();
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-20 bg-ink text-white">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4 sm:gap-5 sm:px-6 lg:px-10">
          <Link href="/ops" className="flex items-center gap-2.5" aria-label="Operator console home">
            <Mark size={24} />
            <span className="hidden text-[13px] tracking-[0.18em] sm:inline" style={{ fontWeight: 600 }}>ENQOR</span>
            <span className="rounded-full bg-[#ed9b54] px-2 py-0.5 text-[11px] text-ink" style={{ fontWeight: 600 }}>Ops</span>
          </Link>
          <OpsNav />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-[220px] truncate text-[12px] text-white/60 md:inline" title={op.email}>{op.email}</span>
            <form action="/auth/signout" method="post">
              <button
                className="grid h-8 w-8 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Sign out"
                title="Sign out"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11 13.5 8l-3-3M13.5 8H6" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1240px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</main>
    </div>
  );
}
