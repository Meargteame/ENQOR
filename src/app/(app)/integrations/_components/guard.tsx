import { requireMember } from "@/lib/auth";
import { EmptyState, PageHeader } from "@/components/ui";

/** Owners and admins only; staff get a short explanation instead of the page. */
export async function requireIntegrationsAdmin() {
  const ctx = await requireMember();
  if (ctx.membership.role === "staff") {
    return {
      ctx,
      denied: (
        <div className="mx-auto max-w-[880px]">
          <PageHeader title="Integrations" />
          <EmptyState title="Only owners and admins can manage integrations.">Ask an owner or admin if you need a connection set up.</EmptyState>
        </div>
      ),
    };
  }
  return { ctx, denied: null };
}
