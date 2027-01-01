import { EmptyState, PageHeader } from "@/components/ui";
import { FEATURE_PLAN, lockedLine, type Feature } from "@/lib/plan-gates";
import { planOf } from "@/lib/offer";

/** A whole page the business's plan doesn't include. */
export function LockedPage({ title, feature }: { title: string; feature: Feature }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title={`${title} is on the ${planOf(FEATURE_PLAN[feature])!.name} plan`}>{lockedLine(feature)}</EmptyState>
    </>
  );
}

/** One line in place of a settings section the plan doesn't include. */
export function LockedNote({ feature }: { feature: Feature }) {
  return <p className="rounded-[10px] bg-paper px-4 py-3 text-[14px] text-muted">{lockedLine(feature)}</p>;
}
