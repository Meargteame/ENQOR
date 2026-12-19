import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { getSettings, listCompanies } from "@/lib/sales/data";
import { localDate } from "@/lib/sales/model";
import { PageHeader } from "@/components/ui";
import { Board } from "./board";

export const dynamic = "force-dynamic";

export default async function CrmPipeline() {
  await requireOperator();
  const s = await getSettings();
  const companies = await listCompanies();
  return (
    <>
      <PageHeader
        title="Pipeline"
        finding="Drag a card to move it to the next stage. Click a card to open it."
        actions={<Link href="/crm/companies/new" className="btn-primary">Add a company</Link>}
      />
      <Board
        today={localDate(new Date(), s.timezone)}
        companies={companies.map((c) => ({ id: c.id, name: c.name, owner_name: c.owner_name, city: c.city, stage: c.stage, next_date: c.next_date, price: c.price }))}
      />
    </>
  );
}
