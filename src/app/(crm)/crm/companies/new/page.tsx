import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { PageHeader } from "@/components/ui";
import { createCompanyAction } from "../../actions";
import { CompanyForm } from "../../_components/company-form";

export default async function NewCompany() {
  await requireOperator();
  return (
    <>
      <PageHeader title="Add a company" crumb={<Link href="/crm/companies" className="link">Companies</Link>} finding="Only the name is required. You can fill in the rest later." />
      <div className="card max-w-[760px]">
        <CompanyForm action={createCompanyAction} />
      </div>
    </>
  );
}
