import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireIntegrationsAdmin } from "../_components/guard";
import { ApiKeysSection } from "../_components/sections";

export const metadata = { title: "API keys · Integrations · ENQOR" };

export default async function ApiKeysPage() {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  return (
    <div className="mx-auto max-w-[880px]">
      <PageHeader title="API keys" crumb={<Link href="/integrations" className="link">Integrations</Link>} />
      <ApiKeysSection org={ctx.org} />
    </div>
  );
}
