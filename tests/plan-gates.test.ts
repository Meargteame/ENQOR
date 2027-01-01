import { describe, expect, it } from "vitest";
import { FEATURE_PLAN, hasFeature, lockedLine, planIdOf, teamLimitOf } from "@/lib/plan-gates";
import { mergeSettings, resolveSettings, type OrgSettings } from "@/lib/settings";

const on: Partial<OrgSettings> = {
  booking: { ...mergeSettings({}).booking, enabled: true, online: true },
  reviews: { enabled: true, url: "https://g.page/r/x", delayHours: 2 },
  onCall: { useSchedule: true, days: mergeSettings({}).onCall.days },
  plans: { remind: true, leadDays: 14 },
};

describe("plans switch features", () => {
  it("no plan keeps every feature, so existing businesses lose nothing", () => {
    expect(planIdOf({})).toBeNull();
    for (const f of Object.keys(FEATURE_PLAN)) expect(hasFeature({ settings: {} }, f as keyof typeof FEATURE_PLAN)).toBe(true);
    const s = resolveSettings(on);
    expect(s.booking.enabled && s.reviews.enabled && s.onCall.useSchedule && s.plans.remind && s.sequences.newLead.enabled).toBe(true);
    expect(teamLimitOf({ settings: {} })).toBeNull();
  });

  it("Starter turns the Growth and Pro parts off, whatever is stored", () => {
    const s = resolveSettings({ ...on, plan: "starter" });
    expect(s.sequences.newLead.enabled || s.sequences.quoteSent.enabled).toBe(false);
    expect(s.booking.enabled || s.booking.online).toBe(false);
    expect(s.reviews.enabled).toBe(false);
    expect(s.onCall.useSchedule).toBe(false);
    expect(s.plans.remind).toBe(false);
    expect(teamLimitOf({ settings: { plan: "starter" } })).toBe(3);
    // What they chose is still stored, for when they move up.
    expect(mergeSettings({ ...on, plan: "starter" }).booking.enabled).toBe(true);
  });

  it("Growth has the Growth parts but not Pro's", () => {
    const s = resolveSettings({ ...on, plan: "growth" });
    expect(s.booking.enabled && s.reviews.enabled && s.onCall.useSchedule && s.sequences.newLead.enabled).toBe(true);
    expect(s.plans.remind).toBe(false);
    const org = { settings: { plan: "growth" } };
    expect(hasFeature(org, "quotePages")).toBe(true);
    expect(hasFeature(org, "winback") || hasFeature(org, "adTracking") || hasFeature(org, "leadEmails") || hasFeature(org, "maintenancePlans")).toBe(false);
    expect(teamLimitOf(org)).toBeNull();
  });

  it("Pro has everything", () => {
    const s = resolveSettings({ ...on, plan: "pro" });
    expect(s.plans.remind && s.booking.enabled).toBe(true);
    for (const f of Object.keys(FEATURE_PLAN)) expect(hasFeature({ settings: { plan: "pro" } }, f as keyof typeof FEATURE_PLAN)).toBe(true);
  });

  it("an unknown plan value counts as no plan", () => {
    expect(planIdOf({ plan: "gold" })).toBeNull();
  });

  it("says which plan to move to", () => {
    expect(lockedLine("winback")).toMatch(/Pro plan/);
    expect(lockedLine("booking")).toMatch(/Growth plan/);
  });
});
