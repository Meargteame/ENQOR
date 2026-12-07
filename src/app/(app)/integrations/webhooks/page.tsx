import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireIntegrationsAdmin } from "../_components/guard";
import { WebhooksSection } from "../_components/sections";

export const metadata = { title: "Webhooks · Integrations · ENQOR" };

export default async function WebhooksPage() {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  return (
    <div className="mx-auto max-w-[880px]">
      <PageHeader title="Webhooks" crumb={<Link href="/integrations" className="link">Integrations</Link>} />
      <WebhooksSection org={ctx.org} />
    </div>
  );
}
