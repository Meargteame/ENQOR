import { describe, expect, it } from "vitest";
import { assertCan, canSeeLead, leadScope, permsFor, PERMISSIONS } from "@/lib/permissions";
import { DEFAULT_SETTINGS, resolveSettings } from "@/lib/settings";

describe("staff permissions", () => {
  it("defaults keep today's behaviour: staff can do everything except delete leads", () => {
    expect(resolveSettings({}).staff).toEqual({ allLeads: true, reports: true, closeLeads: true, editCustomers: true, deleteLeads: false });
    expect(permsFor("staff", {})).toEqual(DEFAULT_SETTINGS.staff);
  });

  it("owners and admins can always do everything, whatever the staff settings say", () => {
    const locked = { staff: { allLeads: false, reports: false, closeLeads: false, editCustomers: false, deleteLeads: false } };
    for (const role of ["owner", "admin"] as const) {
      const p = permsFor(role, locked);
      expect(Object.values(p).every(Boolean)).toBe(true);
    }
  });

  it("merges a partial stored setting over the defaults", () => {
    const p = permsFor("staff", { staff: { reports: false } as never });
    expect(p.reports).toBe(false);
    expect(p.allLeads).toBe(true);
    expect(p.deleteLeads).toBe(false);
  });

  it("every permission has a label and hint for Settings", () => {
    expect(PERMISSIONS.map((p) => p.key).sort()).toEqual(Object.keys(DEFAULT_SETTINGS.staff).sort());
    for (const p of PERMISSIONS) expect(p.label && p.hint).toBeTruthy();
  });

  it("assertCan throws a friendly message only when not allowed", () => {
    const p = permsFor("staff", {});
    expect(() => assertCan(p, "closeLeads")).not.toThrow();
    expect(() => assertCan(p, "deleteLeads")).toThrow(/owners and admins/);
  });

  it("limited staff see their own leads and unclaimed ones, nobody else's", () => {
    const p = permsFor("staff", { staff: { ...DEFAULT_SETTINGS.staff, allLeads: false } });
    expect(canSeeLead(p, "me", { assigned_to: "me" })).toBe(true);
    expect(canSeeLead(p, "me", { assigned_to: null })).toBe(true);
    expect(canSeeLead(p, "me", { assigned_to: "someone-else" })).toBe(false);
    expect(leadScope(p, "me")).toBe("assigned_to.is.null,assigned_to.eq.me");
  });

  it("everyone else sees every lead and needs no query filter", () => {
    const p = permsFor("staff", {});
    expect(canSeeLead(p, "me", { assigned_to: "someone-else" })).toBe(true);
    expect(leadScope(p, "me")).toBeNull();
    expect(leadScope(permsFor("admin", { staff: { ...DEFAULT_SETTINGS.staff, allLeads: false } }), "me")).toBeNull();
  });
});
