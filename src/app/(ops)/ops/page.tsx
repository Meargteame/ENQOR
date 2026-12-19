import Link from "next/link";
import { businessState, lastActive, listBusinesses, requireOperator } from "@/lib/ops";
import { EmptyState, PageHeader } from "@/components/ui";
import { Ago, plural, StateLabel } from "./_components/bits";

export const dynamic = "force-dynamic";

export default async function OpsBusinesses({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  // Each page checks access itself: Next.js can skip re-running the layout (FIX-LIST S-2).
  await requireOperator();
  const { q = "" } = await searchParams;
  const { rows, total } = await listBusinesses(q);
  const now = new Date();
  const states = rows.map((b) => businessState(b, now));
  const attention = states.filter((s) => s === "attention").length;

  const finding = q
    ? `${plural(rows.length, "match", "matches")} for “${q}” out of ${plural(total, "business", "businesses")}.`
    : `${plural(total, "business", "businesses")}${attention ? `, ${attention} ${attention === 1 ? "needs" : "need"} attention` : ", nothing failing"}.`;

  return (
    <>
      <PageHeader
        title="Businesses"
        finding={finding}
        actions={
          <form role="search" className="w-full sm:w-[280px]">
            <label htmlFor="ops-q" className="sr-only">Search businesses</label>
            <div className="relative">
              <svg className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                <circle cx="7" cy="7" r="5" />
                <path d="m11 11 3.5 3.5" />
              </svg>
              <input id="ops-q" name="q" type="search" defaultValue={q} placeholder="Search by name" className="input pl-8" autoComplete="off" />
            </div>
          </form>
        }
      />

      {rows.length === 0 ? (
        <EmptyState title={q ? "No business matches that name." : "No businesses yet."}>
          {q ? <Link href="/ops" className="link">Clear the search</Link> : "They appear here once someone finishes sign-up."}
        </EmptyState>
      ) : (
        <div className="panel overflow-hidden">
          {/* Column heads (desktop) */}
          <div className="hidden grid-cols-[minmax(0,1.6fr)_150px_70px_90px_120px_minmax(0,1fr)] gap-4 border-b border-line bg-paper/60 px-5 py-2.5 text-[12px] text-faint md:grid">
            <span>Business</span>
            <span>State</span>
            <span className="text-right">Team</span>
            <span className="text-right">Leads 30d</span>
            <span>Last active</span>
            <span>Problems</span>
          </div>
          <ul>
            {rows.map((b, i) => {
              const problems = [
                b.failed_jobs_7d ? plural(b.failed_jobs_7d, "failed job") : null,
                b.open_alerts ? plural(b.open_alerts, "open alert") : null,
              ].filter(Boolean);
              return (
                <li key={b.org_id} className={i ? "border-t border-line" : ""}>
                  <Link
                    href={`/ops/${b.org_id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 px-5 py-4 transition-colors hover:bg-[#faf8f3] md:grid-cols-[minmax(0,1.6fr)_150px_70px_90px_120px_minmax(0,1fr)] md:items-center"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] text-ink" style={{ fontWeight: 500 }}>{b.name}</span>
                      <span className="block text-[12px] text-faint">Joined <Ago iso={b.created_at} /></span>
                    </span>
                    <span className="justify-self-end md:justify-self-start"><StateLabel state={states[i]} /></span>
                    <span className="num text-[13px] text-muted md:text-right md:text-[14px] md:text-ink">
                      {b.members}<span className="md:hidden"> {b.members === 1 ? "person" : "people"}</span>
                    </span>
                    <span className="num justify-self-end text-[13px] text-muted md:text-right md:text-[14px] md:text-ink">
                      {b.leads_30d}<span className="md:hidden"> leads in 30 days</span>
                    </span>
                    <span className="text-[13px] text-muted"><span className="md:hidden">Active </span><Ago iso={lastActive(b)} /></span>
                    <span className={`justify-self-end text-[13px] md:justify-self-start ${problems.length ? "text-negative" : "text-faint"}`}>
                      {problems.length ? problems.join(" · ") : "None"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
