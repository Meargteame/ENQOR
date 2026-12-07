import { PageHeader } from "@/components/ui";
import { loadConnections, overviewFinding } from "@/lib/integrations/overview";
import { requireIntegrationsAdmin } from "./_components/guard";
import { OverviewFlow } from "./_components/overview";

export const metadata = { title: "Integrations · ENQOR" };

export default async function IntegrationsPage() {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  const items = await loadConnections(ctx.org);
  return (
    <div className="mx-auto max-w-[1080px]">
      <PageHeader title="Integrations" finding={overviewFinding(items)} />
      <OverviewFlow items={items} />
    </div>
  );
}
