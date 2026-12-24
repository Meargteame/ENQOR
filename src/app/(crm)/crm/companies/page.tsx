import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/ops";
import { getSettings, listCompanies } from "@/lib/sales/data";
import { isStage, isToContact, localDate, matchesSearch } from "@/lib/sales/model";
import { EmptyState, PageHeader } from "@/components/ui";
import { CompanyLine, NextStep, Panel, fmtDay } from "../_components/bits";

export const dynamic = "force-dynamic";

const SORTS = { next: "Next step", name: "Name", updated: "Last touched", added: "Added" } as const;

/** Only the companies still to contact. Once one is emailed, or marked lost, it lives on Pipeline. */
export default async function CrmCompanies({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; sort?: string; email?: string }> }) {
  await requireOperator();
  const { q = "", stage = "", sort = "next", email = "" } = await searchParams;
  // Links from when this page had a tab for every stage.
  if (isStage(stage) && stage !== "prospect") redirect("/crm/pipeline");
  const hasEmail = email === "1";
  const s = await getSettings();
  const today = localDate(new Date(), s.timezone);
  const everyone = await listCompanies();
  const all = everyone.filter(isToContact);
  const moved = everyone.length - all.length;
  // Searching looks everywhere, so nobody seems to be missing.
  const inPipeline = q.trim() ? everyone.filter((c) => !isToContact(c) && matchesSearch(c, q)) : [];
  let rows = all.filter((c) => (!hasEmail || !!c.email) && matchesSearch(c, q));
  rows = [...rows].sort((a, b) =>
    sort === "name" ? a.name.localeCompare(b.name)
    : sort === "updated" ? b.updated_at.localeCompare(a.updated_at)
    : sort === "added" ? b.created_at.localeCompare(a.created_at)
    : (a.next_date ?? "9999").localeCompare(b.next_date ?? "9999"),
  );
  const href = (p: Record<string, string>) => {
    const u = new URLSearchParams({ ...(q ? { q } : {}), ...(sort !== "next" ? { sort } : {}), ...(hasEmail ? { email: "1" } : {}), ...p });
    for (const [k, v] of [...u.entries()]) if (!v) u.delete(k);
    return `/crm/companies${u.size ? `?${u}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Companies"
        finding={
          q.trim() ? (
            `${rows.length + inPipeline.length} match${rows.length + inPipeline.length === 1 ? "" : "es"} for “${q}”.`
          ) : (
            <>
              {all.length} compan{all.length === 1 ? "y" : "ies"} still to contact.
              {moved ? <> {moved} more in <Link href="/crm/pipeline" className="link">Pipeline</Link>.</> : null}
            </>
          )
        }
        actions={
          <>
            <a href="/crm/export?stage=prospect" className="btn-secondary">Export CSV</a>
            <Link href="/crm/settings#import" className="btn-secondary">Import</Link>
            <Link href="/crm/companies/new" className="btn-primary">Add a company</Link>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <form className="w-full sm:w-[320px]" role="search">
          {hasEmail ? <input type="hidden" name="email" value="1" /> : null}
          <label htmlFor="crm-q" className="sr-only">Search</label>
          <input id="crm-q" name="q" type="search" defaultValue={q} placeholder="Search name, owner, email, city" className="input" autoComplete="off" />
        </form>
        <Link href={href({ email: hasEmail ? "" : "1" })} aria-pressed={hasEmail} className={`rounded-full border px-3 py-1 text-[13px] ${hasEmail ? "border-ink bg-ink text-white" : "border-line text-muted hover:text-ink"}`} style={{ fontWeight: 500 }}>
          {hasEmail ? "✓ " : ""}Has email ({all.filter((c) => c.email).length})
        </Link>
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          Sort:
          {Object.entries(SORTS).map(([k, l]) => (
            <Link key={k} href={href({ sort: k })} className={`rounded-full px-2.5 py-1 ${sort === k ? "bg-paper text-ink" : "hover:text-ink"}`} style={{ fontWeight: 500 }}>{l}</Link>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        inPipeline.length ? null : q.trim() || all.length ? (
          <EmptyState title="No company matches.">{hasEmail ? "Try another search, or turn off Has email." : "Try another search."}</EmptyState>
        ) : moved ? (
          <EmptyState title="Nobody left to contact." action={<Link href="/crm/find" className="btn-primary">Find companies</Link>}>
            Everyone you added is in Pipeline now. Add more companies to email next.
          </EmptyState>
        ) : (
          <EmptyState title="No companies yet." action={<Link href="/crm/find" className="btn-primary">Find companies</Link>}>
            Add them one by one, pick them from Find companies, or import your Google Sheet.
          </EmptyState>
        )
      ) : (
        <div className="panel overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.9fr)_110px_90px] gap-4 border-b border-line bg-paper/60 px-5 py-2.5 text-[12px] text-faint md:grid">
            <span>Company</span><span>Owner</span><span>City</span><span>Next step</span><span>Touched</span>
          </div>
          <ul>
            {rows.map((c, i) => (
              <li key={c.id} className={i ? "border-t border-line" : ""}>
                <Link href={`/crm/companies/${c.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-[#faf8f3] md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.9fr)_110px_90px] md:items-center">
                  <span className="col-span-2 min-w-0 md:col-span-1">
                    <span className="block truncate text-[15px] text-ink" style={{ fontWeight: 500 }}>{c.name}</span>
                    <span className="block truncate text-[12px] text-faint">{c.email || c.website || c.phone || "No contact yet"}</span>
                  </span>
                  <span className="truncate text-[14px] text-muted">{c.owner_name || "—"}</span>
                  <span className="hidden truncate text-[14px] text-muted md:block">{[c.city, c.state].filter(Boolean).join(", ") || "—"}</span>
                  <span className="text-[13px]"><NextStep c={c} today={today} /></span>
                  <span className="hidden text-[13px] text-faint md:block">{fmtDay(c.updated_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {inPipeline.length ? (
        <Panel title="In Pipeline" aside={`${inPipeline.length}`} className={rows.length ? "mt-5" : ""}>
          <ul>{inPipeline.map((c) => <CompanyLine key={c.id} c={c} today={today} />)}</ul>
        </Panel>
      ) : null}
    </>
  );
}
