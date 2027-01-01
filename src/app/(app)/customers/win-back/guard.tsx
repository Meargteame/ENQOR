import Link from "next/link";
import { LockedPage } from "@/components/locked";
import { hasFeature } from "@/lib/plan-gates";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { campaigns } from "@/lib/workflows/winback";

/** Owners and admins only, and only once the tables exist. */
export async function winbackPage() {
  const ctx = await requireMember();
  if (!hasFeature(ctx.org, "winback")) return { ctx, list: null, denied: <div className="mx-auto max-w-[880px]"><LockedPage title="Win-back texts" feature="winback" /></div> };
  const list = ctx.membership.role === "staff" ? null : await campaigns(ctx.org.id);
  if (list) return { ctx, list, denied: null };
  const staff = ctx.membership.role === "staff";
  return {
    ctx,
    list: null,
    denied: (
      <div className="mx-auto max-w-[880px]">
        <PageHeader title="Win-back texts" crumb={<Link href="/customers" className="link">Customers</Link>} />
        <EmptyState title={staff ? "Only owners and admins can send win-back texts" : "Win-back texts aren’t switched on yet"}>{staff ? "Ask an owner or admin to do it." : "Ask ENQOR support to switch them on."}</EmptyState>
      </div>
    ),
  };
}
