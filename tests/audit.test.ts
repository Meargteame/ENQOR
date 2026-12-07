/** R.1 audit log: field-level diffs and the never-throws write. */
import { describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import { actorOf, diff, logAudit } from "@/lib/audit";

describe("audit diff", () => {
  it("walks nested settings and reports only what changed", () => {
    const before = { name: "Rivera", settings: { slaMinutes: 15, quietHours: { start: "20:00", end: "08:00" }, emergencyKeywords: ["no heat"] } };
    const after = { name: "Rivera", settings: { slaMinutes: 10, quietHours: { start: "21:00", end: "08:00" }, emergencyKeywords: ["no heat", "gas smell"] } };
    expect(diff(before, after)).toEqual({
      "settings.slaMinutes": [15, 10],
      "settings.quietHours.start": ["20:00", "21:00"],
      "settings.emergencyKeywords": [["no heat"], ["no heat", "gas smell"]],
    });
  });

  it("treats missing and null alike, and clips long text", () => {
    expect(diff({ a: null }, {})).toEqual({});
    const long = "x".repeat(1000);
    const [, after] = diff({ t: "short" }, { t: long }).t!;
    expect(String(after).length).toBeLessThan(410);
  });

  it("labels the actor by name, then email", () => {
    expect(actorOf({ id: "u1", email: "a@b.c" }, { full_name: "Dana Rivera" })).toEqual({ id: "u1", label: "Dana Rivera" });
    expect(actorOf({ id: "u1", email: "a@b.c" }, { full_name: " " })).toEqual({ id: "u1", label: "a@b.c" });
  });
});

describe("audit write", () => {
  it("stores the entry", async () => {
    db = new FakeDb();
    await logAudit({ orgId: "o1", actor: { id: "u1", label: "Dana" }, action: "team.removed", summary: "Removed Luis Gomez (staff) from the team" });
    expect(db.rows("audit_log")).toHaveLength(1);
    expect(db.rows("audit_log")[0]).toMatchObject({ org_id: "o1", actor_label: "Dana", action: "team.removed", changes: {} });
  });

  it("never throws, even when the database does", async () => {
    db = { from: () => { throw new Error("db down"); } } as unknown as FakeDb;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(logAudit({ orgId: "o1", actor: null, action: "lead.deleted", summary: "x" })).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
