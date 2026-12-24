import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { activitiesOf, getSettings, listCompanies } from "@/lib/sales/data";
import { historyLine, isToContact, localDate, matchesSearch } from "@/lib/sales/model";
import { EmptyState, PageHeader } from "@/components/ui";
import { Board, onBoard, type Step } from "./board";

export const dynamic = "force-dynamic";

/** Everyone already contacted, in the stage they reached, and everyone lost. Who is still to contact is on Companies. */
export default async function CrmPipeline({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireOperator();
  const { q = "" } = await searchParams;
  const s = await getSettings();
  const everyone = await listCompanies();
  const all = everyone.filter((c) => !isToContact(c));
  const waiting = everyone.length - all.length;
  const companies = all.filter((c) => matchesSearch(c, q));
  // Only for the cards on screen: what happened with each, newest first.
  const steps: Record<string, Step[]> = {};
  for (const a of await activitiesOf(onBoard(companies).map((c) => c.id))) {
    const line = historyLine(a);
    if (line) (steps[a.company_id] ??= []).push({ line, day: localDate(new Date(a.at), s.timezone) });
  }
  const toContact = <Link href="/crm/companies" className="btn-secondary">To contact ({waiting})</Link>;
  return (
    <>
      <PageHeader
        title="Pipeline"
        finding={all.length ? "Everyone you've contacted or marked lost. Drag a card to move it, or click it to open it." : "Everyone you've contacted or marked lost."}
        actions={all.length ? toContact : undefined}
      />
      {all.length ? (
        <>
          <form className="mb-4 flex flex-wrap items-center gap-3" role="search">
            <label htmlFor="pipeline-q" className="sr-only">Search Pipeline</label>
            <input id="pipeline-q" name="q" type="search" defaultValue={q} placeholder="Search name, owner, email, city" className="input w-full sm:w-[320px]" autoComplete="off" />
            {q.trim() ? (
              <span className="text-[13px] text-muted">
                {companies.length} match{companies.length === 1 ? "" : "es"}. <Link href="/crm/pipeline" className="link">Show everyone</Link>
              </span>
            ) : null}
          </form>
          <Board
            today={localDate(new Date(), s.timezone)}
            companies={companies.map((c) => ({ id: c.id, name: c.name, owner_name: c.owner_name, city: c.city, stage: c.stage, next_date: c.next_date, price: c.price, steps: steps[c.id] ?? [] }))}
          />
        </>
      ) : (
        <EmptyState title="Nobody here yet." action={toContact}>
          When you email a company and press &ldquo;I sent it&rdquo;, or mark one as lost, it moves here from Companies.
        </EmptyState>
      )}
    </>
  );
}
