/**
 * What each plan switches on. The plan lives in organizations.settings.plan and only the people running
 * ENQOR set it (operator console). A business without a plan (made before plans, or not yet paying) keeps
 * every feature, so setting no plan never takes anything away.
 *
 * No server-only imports: pages, client components and tests all use this file.
 */
import { UserError } from "@/lib/errors";
import { planOf, type PlanId } from "@/lib/offer";

export type Feature =
  | "followups"
  | "quotePages"
  | "booking"
  | "schedule"
  | "reviews"
  | "onCallSchedule"
  | "fieldCrm"
  | "winback"
  | "maintenancePlans"
  | "adTracking"
  | "leadEmails";

const RANK: Record<PlanId, number> = { starter: 0, growth: 1, pro: 2 };

/** The cheapest plan that has each feature. Keep in step with PLANS in src/lib/offer.ts. */
export const FEATURE_PLAN: Record<Feature, PlanId> = {
  followups: "growth",
  quotePages: "growth",
  booking: "growth",
  schedule: "growth",
  reviews: "growth",
  onCallSchedule: "growth",
  fieldCrm: "growth",
  winback: "pro",
  maintenancePlans: "pro",
  adTracking: "pro",
  leadEmails: "pro",
};

/** People (members plus open invitations) each plan allows. Null = no limit. */
export const TEAM_LIMIT: Record<PlanId, number | null> = { starter: 3, growth: null, pro: null };

type WithPlan = { plan?: unknown } | null | undefined;
type OrgLike = { settings?: unknown } | null | undefined;

/** The plan set on the business, or null when none is set (every feature on). */
export function planIdOf(settings: WithPlan): PlanId | null {
  const id = settings && typeof settings === "object" ? (settings as { plan?: unknown }).plan : null;
  return planOf(id)?.id ?? null;
}

export function settingsHas(settings: WithPlan, f: Feature): boolean {
  const plan = planIdOf(settings);
  return plan === null || RANK[plan] >= RANK[FEATURE_PLAN[f]];
}

export const hasFeature = (org: OrgLike, f: Feature) => settingsHas(org?.settings as WithPlan, f);

export function teamLimitOf(org: OrgLike): number | null {
  const plan = planIdOf(org?.settings as WithPlan);
  return plan ? TEAM_LIMIT[plan] : null;
}

/** "the Growth plan" */
export const planNameFor = (f: Feature) => `the ${planOf(FEATURE_PLAN[f])!.name} plan`;

/** Shown where a feature is locked, and thrown by actions. */
export const lockedLine = (f: Feature) => `This is on ${planNameFor(f)}. Ask us to move you up.`;

/** For server actions: refuses, in words the owner can act on, when the plan doesn't include the feature. */
export function assertFeature(org: OrgLike, f: Feature) {
  if (!hasFeature(org, f)) throw new UserError(lockedLine(f));
}
