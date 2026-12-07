/** R.5 error monitoring: grouping, what's ignored, when to alert, never throwing, health status. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
let rpc: Rpc;
const updates: Array<Record<string, unknown>> = [];
const emails: Array<{ to: string; subject: string; text: string }> = [];
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () => ({
    rpc: (n: string, a: Record<string, unknown>) => rpc(n, a),
    from: () => ({ update: (p: Record<string, unknown>) => ({ eq: async () => (updates.push(p), { error: null }) }) }),
  }),
}));
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => (emails.push(m), { providerId: "x", status: "simulated" }),
}));

import { _resetAlertWindow, allowAlert, captureError, fingerprint, isIgnorable, normalizeMessage, normalizeRoute, shouldAlert, summarize } from "@/lib/monitoring";
import { UserError } from "@/lib/errors";

const row = (r: Partial<{ is_new: boolean; reopened: boolean; total: number; notified_at: string | null }>) => ({
  is_new: false,
  reopened: false,
  total: 2,
  notified_at: null,
  ...r,
});

beforeEach(() => {
  updates.length = 0;
  emails.length = 0;
  _resetAlertWindow();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  delete process.env.OPS_ALERT_EMAIL;
  vi.restoreAllMocks();
});

describe("grouping", () => {
  it("ignores ids and numbers so one bug is one group", () => {
    const a = "Lead 2f0c328b-59fb-451f-a041-0dec987d3d35 failed after 3 tries";
    const b = "Lead efd431db-90a2-4bbd-bd37-d4c3b262fa3b failed after 12 tries";
    expect(normalizeMessage(a)).toBe("Lead <id> failed after <n> tries");
    expect(fingerprint("server", a, "/leads/2f0c328b-59fb-451f-a041-0dec987d3d35")).toBe(fingerprint("server", b, "/leads/efd431db-90a2-4bbd-bd37-d4c3b262fa3b?x=1"));
    expect(fingerprint("server", a, "/leads")).not.toBe(fingerprint("client", a, "/leads"));
  });

  it("normalizes routes", () => {
    expect(normalizeRoute("/leads/2f0c328b-59fb-451f-a041-0dec987d3d35?tab=1")).toBe("/leads/[id]");
    expect(normalizeRoute("/alerts/42/x")).toBe("/alerts/[n]/x");
    expect(normalizeRoute(null)).toBe("");
  });
});

describe("what's ignored", () => {
  it("skips user-facing messages and Next's redirect / not-found signals", () => {
    expect(isIgnorable(new UserError("Pick a day"))).toBe(true);
    expect(isIgnorable(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" }))).toBe(true);
    expect(isIgnorable(Object.assign(new Error("x"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }))).toBe(true);
    expect(isIgnorable(new TypeError("Cannot read properties of undefined"))).toBe(false);
  });
});

describe("alerting", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  it("alerts on new, reopened and milestone counts, at most every 15 minutes per group", () => {
    expect(shouldAlert(row({ is_new: true, total: 1 }), now)).toBe(true);
    expect(shouldAlert(row({ reopened: true, total: 50 }), now)).toBe(true);
    expect(shouldAlert(row({ total: 2 }), now)).toBe(false);
    expect(shouldAlert(row({ total: 10 }), now)).toBe(true);
    expect(shouldAlert(row({ total: 100, notified_at: "2026-12-05T11:50:00Z" }), now)).toBe(false);
    expect(shouldAlert(row({ total: 100, notified_at: "2026-12-05T11:40:00Z" }), now)).toBe(true);
  });

  it("caps alerts at 20 an hour", () => {
    const t = new Date("2026-12-05T12:00:00Z");
    const allowed = Array.from({ length: 25 }, () => allowAlert(t)).filter(Boolean).length;
    expect(allowed).toBe(20);
    expect(allowAlert(new Date(t.getTime() + 3_600_000))).toBe(true);
  });
});

describe("captureError", () => {
  it("records the error and emails the ops address when it's new", async () => {
    process.env.OPS_ALERT_EMAIL = "ops@example.com";
    const calls: Array<Record<string, unknown>> = [];
    rpc = async (_n, a) => (calls.push(a), { data: [{ is_new: true, reopened: false, total: 1, notified_at: null }], error: null });
    await captureError(new TypeError("boom 42"), { kind: "server", route: "action:/leads/[id]", digest: "123" });
    expect(calls[0]).toMatchObject({ p_kind: "server", p_message: "TypeError: boom 42", p_route: "action:/leads/[id]", p_digest: "123" });
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain("New error");
    expect(emails[0].text).toContain("action:/leads/[id]");
    expect(updates[0]).toHaveProperty("notified_at");
  });

  it("doesn't alert on repeats, nor when no alert target is set", async () => {
    rpc = async () => ({ data: [{ is_new: true, reopened: false, total: 1, notified_at: null }], error: null });
    await captureError(new Error("no target"), { kind: "server" });
    expect(emails).toHaveLength(0);
    process.env.OPS_ALERT_EMAIL = "ops@example.com";
    rpc = async () => ({ data: [{ is_new: false, reopened: false, total: 3, notified_at: null }], error: null });
    await captureError(new Error("repeat"), { kind: "server" });
    expect(emails).toHaveLength(0);
  });

  it("never throws, even when the database is down", async () => {
    rpc = async () => {
      throw new Error("connection refused");
    };
    await expect(captureError(new Error("x"), { kind: "job" })).resolves.toBeUndefined();
    rpc = async () => ({ data: null, error: { message: "relation does not exist" } });
    await expect(captureError(new Error("x"), { kind: "job" })).resolves.toBeUndefined();
  });

  it("does nothing for user-facing errors", async () => {
    const spy = vi.fn();
    rpc = async (n, a) => (spy(n, a), { data: null, error: null });
    await captureError(new UserError("Only owners and admins can do this."), { kind: "server" });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("health", () => {
  it("is down without a database, degraded when anything else fails", () => {
    expect(summarize({ database: { ok: false, detail: "" }, runner: { ok: true, detail: "" } })).toBe("down");
    expect(summarize({ database: { ok: true, detail: "" }, runner: { ok: false, detail: "" } })).toBe("degraded");
    expect(summarize({ database: { ok: true, detail: "" }, runner: { ok: true, detail: "" }, queue: { ok: true, detail: "" } })).toBe("ok");
  });
});
