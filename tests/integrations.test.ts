/**
 * Session B — Module 7 (integrations). 7.2 API keys.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import {
  API_KEY_COLUMNS,
  cleanKeyName,
  createApiKey,
  generateApiKey,
  hashApiKey,
  isWellFormedApiKey,
  listApiKeys,
  maskApiKey,
  revokeApiKey,
  verifyApiKey,
} from "@/lib/integrations/api-keys";

const ORG = "org-rivera";
const OTHER = "org-other";

function req(auth?: string) {
  return { headers: new Headers(auth === undefined ? {} : { authorization: auth }) };
}

beforeEach(() => {
  db = new FakeDb();
  db.rows("organizations").push(
    { id: ORG, name: "Rivera Heating & Air", public_key: "pk-rivera", settings: {} },
    { id: OTHER, name: "Other Co", public_key: "pk-other", settings: {} },
  );
});

describe("7.2 API key format", () => {
  it("generates distinct, well-formed keys", () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a).not.toBe(b);
    expect(isWellFormedApiKey(a)).toBe(true);
    expect(a.startsWith("enq_live_")).toBe(true);
  });

  it("rejects malformed keys", () => {
    for (const k of ["", "enq_live_", "enq_live_short", "sk_live_" + "a".repeat(43), "enq_live_" + "a".repeat(42) + "!"]) {
      expect(isWellFormedApiKey(k)).toBe(false);
    }
  });

  it("masks to prefix + last 4", () => {
    expect(maskApiKey({ prefix: "enq_live_", last4: "a3f9" })).toBe("enq_live_…a3f9");
  });

  it("requires a name and trims it to 60 chars", () => {
    expect(() => cleanKeyName("   ")).toThrow(/name/);
    expect(cleanKeyName("  Website   backend ")).toBe("Website backend");
    expect(cleanKeyName("x".repeat(80))).toHaveLength(60);
  });

  it("never exposes the hash column to the browser", () => {
    expect(API_KEY_COLUMNS).not.toMatch(/key_hash/);
  });
});

describe("7.2 create / list / revoke", () => {
  it("stores only the hash, prefix and last 4 — never the full key", async () => {
    const { key, row } = await createApiKey(ORG, "Website backend", "user-1");
    const stored = db.rows("api_keys")[0];
    expect(stored.key_hash).toBe(hashApiKey(key));
    expect(stored.last4).toBe(key.slice(-4));
    expect(row.last4).toBe(key.slice(-4));
    expect(JSON.stringify(stored)).not.toContain(key);
    expect(JSON.stringify(stored)).not.toContain(key.slice(9));
  });

  it("lists only the org's own keys", async () => {
    await createApiKey(ORG, "A", null);
    await createApiKey(ORG, "B", null);
    await createApiKey(OTHER, "C", null);
    const keys = await listApiKeys(ORG);
    expect(keys.map((k) => k.name).sort()).toEqual(["A", "B"]);
  });

  it("can't revoke another org's key", async () => {
    const { row } = await createApiKey(OTHER, "Theirs", null);
    await expect(revokeApiKey(ORG, row.id, "user-1")).rejects.toThrow(/not found/i);
    expect(db.rows("api_keys")[0].revoked_at ?? null).toBeNull();
  });

  it("revoking twice keeps the first revocation time", async () => {
    const { row } = await createApiKey(ORG, "A", null);
    await revokeApiKey(ORG, row.id, "user-1");
    const first = db.rows("api_keys")[0].revoked_at;
    expect(first).toBeTruthy();
    await revokeApiKey(ORG, row.id, "user-2");
    expect(db.rows("api_keys")[0].revoked_at).toBe(first);
    expect(db.rows("api_keys")[0].revoked_by).toBe("user-1");
  });
});

describe("7.2 verifyApiKey", () => {
  it("accepts a valid key, returns its org and stamps last_used_at", async () => {
    const { key } = await createApiKey(ORG, "A", null);
    const r = await verifyApiKey(req(`Bearer ${key}`));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.org.id).toBe(ORG);
    expect(db.rows("api_keys")[0].last_used_at).toBeTruthy();
  });

  it("is case-insensitive about the Bearer word", async () => {
    const { key } = await createApiKey(ORG, "A", null);
    expect((await verifyApiKey(req(`bearer ${key}`))).ok).toBe(true);
  });

  it("returns the key's own org, not another", async () => {
    await createApiKey(ORG, "Mine", null);
    const { key } = await createApiKey(OTHER, "Theirs", null);
    const r = await verifyApiKey(req(`Bearer ${key}`));
    expect(r.ok && r.org.id).toBe(OTHER);
  });

  it("rejects a missing header", async () => {
    expect(await verifyApiKey(req())).toMatchObject({ ok: false, status: 401, reason: "missing" });
  });

  it("rejects malformed headers", async () => {
    for (const h of ["Basic abc", `Bearer`, "Bearer not-a-key", `Token ${generateApiKey()}`]) {
      expect(await verifyApiKey(req(h))).toMatchObject({ ok: false, reason: "malformed" });
    }
  });

  it("rejects a well-formed key that was never issued", async () => {
    expect(await verifyApiKey(req(`Bearer ${generateApiKey()}`))).toMatchObject({ ok: false, reason: "unknown" });
  });

  it("rejects a revoked key", async () => {
    const { key, row } = await createApiKey(ORG, "A", null);
    await revokeApiKey(ORG, row.id, null);
    expect(await verifyApiKey(req(`Bearer ${key}`))).toMatchObject({ ok: false, reason: "revoked" });
  });

  it("never throws, even if the database does", async () => {
    const { key } = await createApiKey(ORG, "A", null);
    db.from = () => {
      throw new Error("db down");
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await verifyApiKey(req(`Bearer ${key}`))).toMatchObject({ ok: false, status: 401 });
    spy.mockRestore();
  });
});

describe("7.4 overview", async () => {
  const { loadConnections, overviewFinding } = await import("@/lib/integrations/overview");
  const org = { id: ORG, name: "Rivera Heating & Air", public_key: "pk-rivera-123456", sms_number: null, timezone: "America/Chicago", settings: {} } as never;
  const recent = new Date().toISOString();
  const old = new Date(Date.now() - 40 * 864e5).toISOString();
  const get = async () => Object.fromEntries((await loadConnections(org)).map((c) => [c.id, c]));

  beforeEach(() => {
    process.env.SMS_PROVIDER = "simulated";
    process.env.EMAIL_PROVIDER = "simulated";
    delete process.env.INBOUND_EMAIL_SECRET;
  });

  it("counts only this org's last 30 days, with singular and plural labels", async () => {
    db.rows("leads").push(
      { id: "l1", org_id: ORG, source: "web_form", created_at: recent },
      { id: "l2", org_id: ORG, source: "web_form", created_at: old },
      { id: "l3", org_id: OTHER, source: "web_form", created_at: recent },
      { id: "l4", org_id: ORG, source: "missed_call", created_at: recent },
      { id: "l5", org_id: ORG, source: "sms", created_at: recent },
    );
    const c = await get();
    expect(c.form.figure).toEqual({ value: 1, label: "enquiry · 30 days" });
    expect(c.calls.figure).toEqual({ value: 2, label: "leads · 30 days" });
  });

  it("shows demo mode, then live, from the providers", async () => {
    let c = await get();
    expect(c.texts_out.state).toBe("demo");
    expect(c.calls.state).toBe("demo");
    process.env.SMS_PROVIDER = "twilio";
    process.env.EMAIL_PROVIDER = "resend";
    c = await get();
    expect(c.texts_out.state).toBe("on");
    expect(c.calls).toMatchObject({ state: "off", status: "No business number yet" });
  });

  it("flags failed webhook deliveries in the last day and leads the finding with them", async () => {
    await createApiKey(ORG, "A", null);
    db.rows("webhook_endpoints").push({ id: "e1", org_id: ORG, url: "https://x.example", events: ["lead.created"], enabled: true, secret_last4: "abcd", created_at: recent });
    db.rows("webhook_deliveries").push(
      { id: "d1", org_id: ORG, status: "failed", created_at: recent },
      { id: "d2", org_id: ORG, status: "failed", created_at: old },
      { id: "d3", org_id: OTHER, status: "failed", created_at: recent },
    );
    const items = await loadConnections(org);
    const c = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(c.webhooks).toMatchObject({ state: "attention", status: "1 delivery failed in 24 h" });
    expect(c.api).toMatchObject({ state: "on", status: "Not used yet", figure: { value: 1, label: "active key" } });
    expect(overviewFinding(items)).toBe("Webhooks: 1 delivery failed in 24 h.");
  });

  it("shows a saved provider account, and flags one that failed its check", async () => {
    process.env.INTEGRATIONS_ENCRYPTION_KEY = (await import("node:crypto")).randomBytes(32).toString("base64");
    const { saveCredentials } = await import("@/lib/integrations/credentials");
    await saveCredentials(ORG, "twilio", { account_sid: "AC" + "a1".repeat(16), auth_token: "0123456789abcdef0123456789ab41f2" }, null);
    let c = await get();
    expect(c.texts_out).toMatchObject({ state: "demo", status: "Demo mode · your Twilio account is saved", href: "/integrations/accounts/twilio", action: "Manage" });
    expect(c.email_out).toMatchObject({ href: "/integrations/accounts/resend", action: "Add your account" });
    db.rows("integration_credentials")[0].status = "failed";
    c = await get();
    expect(c.calls).toMatchObject({ state: "attention", status: "Twilio check failed" });
  });

  it("is honest when nothing is set up", async () => {
    process.env.SMS_PROVIDER = "twilio";
    process.env.EMAIL_PROVIDER = "resend";
    const items = await loadConnections(org);
    const c = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(c.webhooks).toMatchObject({ state: "off", status: "No endpoints yet", action: "Add endpoint" });
    expect(c.api).toMatchObject({ state: "off", status: "No keys yet" });
    expect(c.email_in).toMatchObject({ state: "off", status: "Needs an inbound email provider" });
    expect(c.crm).toMatchObject({ state: "off", status: "Connect through Zapier or Make", action: "Set up", href: "/integrations/crm" });
    expect(overviewFinding(items)).toBe("3 of 8 connections are on.");
  });
});

describe("7.3 CRM through automation services", async () => {
  const { automationService, loadConnections } = await import("@/lib/integrations/overview");

  it("recognises Zapier, Make, Pipedream and n8n by address, and nothing else", () => {
    expect(automationService("https://hooks.zapier.com/hooks/catch/123/abc/")).toBe("Zapier");
    expect(automationService("https://hook.us1.make.com/xyz")).toBe("Make");
    expect(automationService("https://hook.integromat.com/xyz")).toBe("Make");
    expect(automationService("https://eo1a2b.m.pipedream.net")).toBe("Pipedream");
    expect(automationService("https://acme.app.n8n.cloud/webhook/1")).toBe("n8n");
    expect(automationService("https://notzapier.com/hook")).toBeNull();
    expect(automationService("https://zapier.com.evil.example/hook")).toBeNull();
    expect(automationService("not a url")).toBeNull();
  });

  it("shows the CRM as connected only through an endpoint that's on", async () => {
    process.env.SMS_PROVIDER = "twilio";
    process.env.EMAIL_PROVIDER = "resend";
    const org = { id: ORG, name: "Rivera Heating & Air", public_key: "pk_test_0001", sms_number: null } as never;
    db.rows("webhook_endpoints").push({ id: "z1", org_id: ORG, url: "https://hooks.zapier.com/hooks/catch/1/a/", events: ["lead.created"], enabled: false, secret_last4: "abcd", created_at: new Date().toISOString() });
    let crm = (await loadConnections(org)).find((c) => c.id === "crm")!;
    expect(crm.state).toBe("off");
    db.rows("webhook_endpoints")[0].enabled = true;
    crm = (await loadConnections(org)).find((c) => c.id === "crm")!;
    expect(crm).toMatchObject({ state: "on", status: "Connected through Zapier", action: "Manage", figure: { value: 1, label: "connection" } });
  });
});
