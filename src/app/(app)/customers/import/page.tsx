import Link from "next/link";
import { EmptyState, PageHeader, fmtDateTime } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { requireMember } from "@/lib/auth";
import { customerImports } from "@/lib/customer-import";
import { undoImportAction } from "./actions";
import { Importer } from "./importer";

export const metadata = { title: "Import customers" };

const n = (x: number) => x.toLocaleString("en-US");

export default async function ImportCustomersPage() {
  const { org, perms } = await requireMember();
  const crumb = <Link href="/customers" className="link">Customers</Link>;
  const past = perms.editCustomers ? await customerImports(org.id) : null;
  if (!past) {
    return (
      <div className="mx-auto max-w-[880px]">
        <PageHeader title="Import customers" crumb={crumb} />
        {perms.editCustomers ? (
          <EmptyState title="Importing isn’t switched on yet">Ask ENQOR support to switch it on.</EmptyState>
        ) : (
          <EmptyState title="Only owners and admins can import customers">Ask an owner or admin to do it.</EmptyState>
        )}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[880px] space-y-6">
      <PageHeader title="Import customers" crumb={crumb} finding="Bring in past customers from Housecall Pro, Jobber, QuickBooks or a spreadsheet. Nobody is contacted by importing." />
      <Importer />
      {past.length ? (
        <section className="panel" aria-labelledby="past-h">
          <h2 id="past-h" className="h2 border-b border-line px-5 py-4">Earlier imports</h2>
          <ul className="divide-y divide-rule">
            {past.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                <span className="min-w-0 flex-1 basis-[260px]">
                  <span className="block truncate text-[15px] text-ink">{p.file_name}</span>
                  <span className="num block text-[13px] text-muted">
                    {fmtDateTime(p.created_at, org.timezone)} · {n(p.added)} added · {n(p.updated)} updated{p.undone_at ? " · undone" : p.done_at ? "" : " · stopped early"}
                  </span>
                </span>
                {!p.undone_at && p.added ? (
                  <form action={undoImportAction.bind(null, p.id)}>
                    <SubmitButton className="btn-secondary btn-sm" pending="Undoing…" confirm={`Remove the customers added from ${p.file_name}? Anyone who has been in touch or was edited since is kept, and so are details added to customers you already had.`}>Undo</SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
