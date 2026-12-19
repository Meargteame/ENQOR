/**
 * Session B — R.4 operator console: access, privacy, the business list and detail, the action log.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { FakeDb } from "./fake-db";

class OpsDb extends FakeDb {
  stats: Record<string, unknown>[] = [];
  failInsert = false;
  async rpc(name: string, args: Record<string, unknown>) {
    if (name === "ops_business_stats") return { data: this.stats, error: null };
    return super.rpc(name, args);
  }
  from(table: string) {
    if (this.failInsert && table === "ops_actions") throw new Error("db down");
    return super.from(table);
  }
}

let db: OpsDb;
let user: { id: string; email: string } | null;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!user) throw new Error("NEXT_REDIRECT /login");
    return user;
  },
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/integrations/email", () => ({ sendEmail: async () => ({}) }));

import {
  businessDetail,
  businessState,
  isOperator,
  listBusinesses,
  logOpsAction,
  redactContact,
  requireOperator,
  sortBusinesses,
  type BusinessRow,
} from "@/lib/ops";
import { reencryptStatus } from "@/lib/integrations/credentials";
import { encryptSecret } from "@/lib/integrations/crypto";
import { reencryptAction, resolveErrorAction } from "@/app/(ops)/ops/actions";

const NOW = new Date("2026-12-06T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const biz = (p: Partial<BusinessRow>): BusinessRow => ({
  org_id: ORG,
  name: "Rivera Heating & Air",
  created_at: daysAgo(90),
  automation_paused: false,
  members: 3,
  leads_30d: 10,
  last_lead_at: daysAgo(1),
  last_sign_in_at: daysAgo(2),
  open_alerts: 0,
  failed_jobs_7d: 0,
  ...p,
});

beforeEach(() => {
  db = new OpsDb();
  user = { id: "u-op", email: "Ops@Example.com" };
  process.env.OPS_ADMIN_EMAILS = " ops@example.com , second@example.com";
  process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  delete process.env.INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS;
});

describe("R.4 access", () => {
  it("matches listed emails, ignoring case and spaces", () => {
    expect(isOperator("ops@example.com")).toBe(true);
    expect(isOperator("SECOND@example.com ")).toBe(true);
    expect(isOperator("owner@example.com")).toBe(false);
    expect(isOperator(null)).toBe(false);
  });

  it("nobody is an operator when the list is empty", () => {
    process.env.OPS_ADMIN_EMAILS = "";
    expect(isOperator("ops@example.com")).toBe(false);
    expect(isOperator("")).toBe(false);
  });

  it("gives a 404 to signed-in non-operators and sends signed-out people to log in", async () => {
    await expect(requireOperator()).resolves.toEqual({ id: "u-op", email: "ops@example.com" });
    user = { id: "u-owner", email: "owner@example.com" };
    await expect(requireOperator()).rejects.toThrow("NEXT_NOT_FOUND");
    user = null;
    await expect(requireOperator()).rejects.toThrow("NEXT_REDIRECT");
  });

  it("actions refuse non-operators before doing anything", async () => {
    user = { id: "u-owner", email: "owner@example.com" };
    await expect(reencryptAction({}, new FormData())).rejects.toThrow("NEXT_NOT_FOUND");
    const fd = new FormData();
    fd.set("fingerprint", "a".repeat(32));
    await expect(resolveErrorAction(fd)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(db.rows("ops_actions")).toHaveLength(0);
  });
});

describe("R.4 privacy", () => {
  it("masks emails and phone numbers in error text", () => {
    expect(redactContact("Twilio: The 'To' number +1 (512) 555-0142 is not valid")).toBe("Twilio: The 'To' number [phone] is not valid");
    expect(redactContact("bounce from jane.doe+hvac@mail.example.com")).toBe("bounce from [email]");
    expect(redactContact("+15125550142 opted out")).toBe("[phone] opted out");
  });

  it("leaves ordinary numbers alone", () => {
    expect(redactContact("HTTP 401 after 3 attempts in 2026")).toBe("HTTP 401 after 3 attempts in 2026");
    expect(redactContact("Due 2026-12-06 12:30")).toBe("Due 2026-12-06 12:30");
    expect(redactContact("Call 555-0142 now")).toBe("Call 555-0142 now"); // 7 digits: too short to be a full number
    expect(redactContact(null)).toBe("");
  });
});

describe("R.4 business list", () => {
  it("names each business's state from what's happening", () => {
    expect(businessState(biz({ failed_jobs_7d: 2 }), NOW)).toBe("attention");
    expect(businessState(biz({ open_alerts: 1, automation_paused: true }), NOW)).toBe("attention");
    expect(businessState(biz({ automation_paused: true }), NOW)).toBe("paused");
    expect(businessState(biz({}), NOW)).toBe("active");
    expect(businessState(biz({ last_lead_at: null, last_sign_in_at: null, created_at: daysAgo(3) }), NOW)).toBe("new");
    expect(businessState(biz({ last_lead_at: daysAgo(40), last_sign_in_at: daysAgo(20) }), NOW)).toBe("quiet");
  });

  it("puts problems first, then the most recently active", () => {
    const rows = [
      biz({ org_id: "a", name: "Quiet Co", last_lead_at: daysAgo(60), last_sign_in_at: null }),
      biz({ org_id: "b", name: "Busy Co", last_lead_at: daysAgo(0.1) }),
      biz({ org_id: "c", name: "Broken Co", failed_jobs_7d: 1, last_lead_at: daysAgo(5) }),
      biz({ org_id: "d", name: "Older Co", last_lead_at: daysAgo(3), last_sign_in_at: daysAgo(3) }),
    ];
    expect(sortBusinesses(rows, NOW).map((r) => r.name)).toEqual(["Broken Co", "Busy Co", "Older Co", "Quiet Co"]);
  });

  it("searches by name without losing the overall total", async () => {
    db.stats = [biz({}), biz({ org_id: OTHER, name: "Northside Plumbing" })];
    const all = await listBusinesses();
    expect(all.total).toBe(2);
    const r = await listBusinesses("  rivera ");
    expect(r.rows.map((b) => b.name)).toEqual(["Rivera Heating & Air"]);
    expect(r.total).toBe(2);
    expect((await listBusinesses("nothing")).rows).toEqual([]);
  });
});

describe("R.4 business detail", () => {
  beforeEach(() => {
    db.rows("organizations").push(
      { id: ORG, name: "Rivera Heating & Air", created_at: daysAgo(90), timezone: "America/Chicago", automation_paused: false, sms_number: "+15125550100" },
      { id: OTHER, name: "Northside Plumbing", created_at: daysAgo(10), timezone: "America/New_York", automation_paused: false, sms_number: null },
    );
    db.rows("memberships").push(
      { org_id: ORG, user_id: "u1", role: "owner", full_name: "Test Owner", email: "owner.test@example.com", created_at: daysAgo(90) },
      { org_id: OTHER, user_id: "u9", role: "owner", full_name: "Someone Else", email: "else@example.com", created_at: daysAgo(10) },
    );
    db.rows("leads").push(
      { id: "l1", org_id: ORG, status: "booked", name: "Pat Customer", phone: "+15125550142", email: "pat@example.com", created_at: daysAgo(3) },
      { id: "l2", org_id: ORG, status: "new", name: "Lee Customer", phone: "+15125550143", created_at: daysAgo(5) },
      { id: "l3", org_id: ORG, status: "booked", created_at: daysAgo(45) },
      { id: "l4", org_id: OTHER, status: "booked", created_at: daysAgo(1) },
    );
    db.rows("jobs").push(
      { id: "j1", org_id: ORG, kind: "customer_message", status: "failed", last_error: "Invalid 'To' number +15125550142", updated_at: daysAgo(1) },
      { id: "j2", org_id: ORG, kind: "customer_message", status: "failed", last_error: "older", updated_at: daysAgo(2) },
      { id: "j3", org_id: ORG, kind: "staff_notify", status: "failed", last_error: "old", updated_at: daysAgo(9) },
      { id: "j4", org_id: OTHER, kind: "staff_notify", status: "failed", last_error: "theirs", updated_at: daysAgo(1) },
    );
    db.rows("alerts").push(
      { id: 1, org_id: ORG, kind: "sms_failed", message: "x", resolved_at: null },
      { id: 2, org_id: ORG, kind: "sms_failed", message: "x", resolved_at: null },
      { id: 3, org_id: ORG, kind: "sla", message: "x", resolved_at: daysAgo(1) },
    );
    db.rows("integration_credentials").push({ org_id: ORG, provider: "twilio", status: "failed", last_error: "Twilio rejected these details (HTTP 401)" });
    db.rows("webhook_endpoints").push({ org_id: ORG, enabled: true }, { org_id: ORG, enabled: false });
    db.rows("api_keys").push({ org_id: ORG, revoked_at: null }, { org_id: ORG, revoked_at: daysAgo(1) }, { org_id: OTHER, revoked_at: null });
    db.rows("error_groups").push(
      { fingerprint: "f".repeat(32), kind: "server", message: "Boom for ops@example.com", route: "/leads/[id]", count: 4, last_seen: daysAgo(0.5), last_org_id: ORG, resolved_at: null },
      { fingerprint: "e".repeat(32), kind: "server", message: "Fixed", route: null, count: 1, last_seen: daysAgo(1), last_org_id: ORG, resolved_at: daysAgo(0.2) },
    );
  });

  it("returns null for an unknown business", async () => {
    expect(await businessDetail("33333333-3333-4333-8333-333333333333", NOW)).toBeNull();
  });

  it("counts only this business, and only the right window", async () => {
    const d = (await businessDetail(ORG, NOW))!;
    expect(d.org).toMatchObject({ name: "Rivera Heating & Air", has_number: true, automation_paused: false });
    expect(d.leads).toEqual({ last30: 2, booked30: 1, total: 3 });
    expect(d.failedJobs).toEqual([{ kind: "customer_message", count: 2, last_error: "Invalid 'To' number [phone]", last_at: daysAgo(1) }]);
    expect(d.alerts).toEqual([{ kind: "sms_failed", count: 2 }]);
    expect(d.integrations).toMatchObject({ endpoints: 2, endpointsOn: 1, apiKeys: 1 });
    expect(d.integrations.credentials).toEqual([{ provider: "twilio", status: "failed", last_error: "Twilio rejected these details (HTTP 401)" }]);
    expect(d.team.map((m) => m.name)).toEqual(["Test Owner"]);
    expect(d.errors.map((e) => e.message)).toEqual(["Boom for [email]"]);
  });

  it("never carries a customer's name, phone or email", async () => {
    const json = JSON.stringify(await businessDetail(ORG, NOW));
    for (const s of ["Pat Customer", "Lee Customer", "5550142", "5550143", "pat@example.com", "+15125550100"]) expect(json).not.toContain(s);
  });
});

describe("R.4 actions and log", () => {
  it("writes who did what", async () => {
    await logOpsAction({ id: "u-op", email: "ops@example.com" }, { action: "error.resolved", summary: "Marked fixed", targetType: "error_group", targetId: "abc" });
    expect(db.rows("ops_actions")).toEqual([
      expect.objectContaining({ actor_user_id: "u-op", actor_email: "ops@example.com", action: "error.resolved", target_id: "abc", summary: "Marked fixed" }),
    ]);
  });

  it("a failed log write never breaks the action", async () => {
    db.failInsert = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(logOpsAction({ id: "u", email: "ops@example.com" }, { action: "error.resolved", summary: "x" })).resolves.toBeUndefined();
    spy.mockRestore();
  });

  it("marks an error group fixed and logs it; ignores a malformed fingerprint", async () => {
    db.rows("error_groups").push({ fingerprint: "a".repeat(32), resolved_at: null });
    const bad = new FormData();
    bad.set("fingerprint", "nope");
    await resolveErrorAction(bad);
    expect(db.rows("ops_actions")).toHaveLength(0);
    const fd = new FormData();
    fd.set("fingerprint", "a".repeat(32));
    await resolveErrorAction(fd);
    expect(db.rows("error_groups")[0].resolved_at).toBeTruthy();
    expect(db.rows("ops_actions")[0]).toMatchObject({ action: "error.resolved", target_id: "a".repeat(32) });
  });

  it("re-encrypts secrets under a new key and logs it once", async () => {
    const oldKey = process.env.INTEGRATIONS_ENCRYPTION_KEY!;
    db.rows("integration_credentials").push({ id: "c1", secrets_enc: encryptSecret("{}") });
    db.rows("webhook_endpoints").push({ id: "w1", secret_enc: encryptSecret("whsec") });
    expect(await reencryptStatus()).toEqual({ total: 2, stale: 0 });

    process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    process.env.INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS = oldKey;
    expect(await reencryptStatus()).toEqual({ total: 2, stale: 2 });

    const r = await reencryptAction({}, new FormData());
    expect(r).toMatchObject({ ok: true, text: "Re-encrypted 2 secrets (1 account, 1 webhook)." });
    expect(await reencryptStatus()).toEqual({ total: 2, stale: 0 });
    expect(db.rows("ops_actions")).toHaveLength(1);

    const again = await reencryptAction({}, new FormData());
    expect(again.text).toBe("Every secret was already under the current key.");
    expect(db.rows("ops_actions")).toHaveLength(1);
  });

  it("explains plainly when the old key is missing", async () => {
    db.rows("integration_credentials").push({ id: "c1", secrets_enc: encryptSecret("{}") });
    process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const r = await reencryptAction({}, new FormData());
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS/);
  });

  it("says so when no key is set at all", async () => {
    delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
    const r = await reencryptAction({}, new FormData());
    expect(r).toMatchObject({ ok: false, text: "INTEGRATIONS_ENCRYPTION_KEY isn't set on this server." });
  });
});

describe("every console page checks access itself (FIX-LIST S-2)", () => {
  // Next.js can skip re-running a layout when the client says it already has it, so a check in
  // the layout alone doesn't protect the pages under it. Each page must call requireOperator().
  it("calls requireOperator() before loading anything", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name === "page.tsx") pages.push(p);
      }
    };
    walk(join(__dirname, "..", "src", "app", "(ops)"));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const p of pages) expect(readFileSync(p, "utf8"), p).toMatch(/await requireOperator\(\)/);
  });
});
