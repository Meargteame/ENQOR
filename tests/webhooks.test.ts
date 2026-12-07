/**
 * Session B — Module 7.1 outgoing webhooks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { FakeDb } from "./fake-db";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** FakeDb plus the webhook claim function. */
class WebhookDb extends FakeDb {
  async rpc(name: string, args: Row) {
    if (name !== "claim_webhook_deliveries") return super.rpc(name, args);
    const now = Date.now();
    const due = this.rows("webhook_deliveries")
      .filter((d) => d.status === "pending" && Date.parse(d.next_attempt_at) <= now)
      .slice(0, args.p_limit ?? 25);
    due.forEach((d) => Object.assign(d, { status: "sending", locked_at: new Date().toISOString(), attempts: d.attempts + 1 }));
    return { data: due.map((d) => ({ ...d })), error: null };
  }
}

let db: WebhookDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
const dnsLookup = vi.fn(async (_host: string, _o?: unknown) => [{ address: "93.184.216.34", family: 4 }]);
vi.mock("node:dns/promises", () => ({ lookup: (h: string, o: unknown) => dnsLookup(h, o) }));

process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");

import { decryptSecret, encryptSecret } from "@/lib/integrations/crypto";
import {
  MAX_ATTEMPTS,
  cleanEvents,
  createEndpoint,
  deleteEndpoint,
  emitIntegrationEvent,
  isPrivateAddress,
  listDeliveries,
  listEndpoints,
  publicEventsFor,
  retryDelivery,
  runDueWebhookDeliveries,
  sendTestEvent,
  signPayload,
  updateEndpoint,
  validateWebhookUrl,
  verifyWebhookSignature,
} from "@/lib/integrations/webhooks";

const ORG = "org-rivera";
const OTHER = "org-other";
const LEAD = { id: "lead-1", org_id: ORG };
const URL1 = "https://hooks.example.com/enqor";

type Call = { url: string; headers: Record<string, string>; body: string };
let calls: Call[];
let respond: (c: Call) => Response | Promise<Response>;

beforeEach(() => {
  db = new WebhookDb();
  db.rows("organizations").push({ id: ORG, name: "Rivera Heating & Air", settings: {} }, { id: OTHER, name: "Other Co", settings: {} });
  db.rows("leads").push({ id: "lead-1", org_id: ORG, name: "Sam Ortiz", phone: "+15125550142", status: "new", source: "web_form" });
  calls = [];
  respond = () => new Response("ok", { status: 200 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const c = { url, headers: init.headers as Record<string, string>, body: String(init.body) };
    calls.push(c);
    return respond(c);
  });
  delete process.env.WEBHOOKS_ALLOW_LOCAL;
  dnsLookup.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const pending = () => db.rows("webhook_deliveries").filter((d) => d.status === "pending");
/** Make every pending delivery due now (skip the backoff wait). */
const fastForward = () => pending().forEach((d) => (d.next_attempt_at = new Date(Date.now() - 1000).toISOString()));

describe("7.1 secrets at rest", () => {
  it("encrypts and decrypts, with a fresh IV each time", () => {
    const a = encryptSecret("whsec_abc");
    const b = encryptSecret("whsec_abc");
    expect(a).not.toBe(b);
    expect(a).not.toContain("whsec_abc");
    expect(decryptSecret(a)).toBe("whsec_abc");
  });

  it("rejects tampered ciphertext", () => {
    const a = encryptSecret("whsec_abc");
    const bad = a.slice(0, -2) + (a.endsWith("A") ? "BB" : "AA");
    expect(() => decryptSecret(bad)).toThrow();
  });
});

describe("7.1 URLs", () => {
  it("accepts public https and rejects everything else", () => {
    expect(validateWebhookUrl(" https://hooks.example.com/x ")).toBe("https://hooks.example.com/x");
    for (const bad of ["", "hooks.example.com", "http://hooks.example.com", "ftp://x.com", "https://user:pw@x.com", "https://localhost/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://192.168.1.4/x", "https://[::1]/x", "https://169.254.169.254/latest"]) {
      expect(() => validateWebhookUrl(bad)).toThrow();
    }
  });

  it("allows local http only when WEBHOOKS_ALLOW_LOCAL=1", () => {
    expect(() => validateWebhookUrl("http://127.0.0.1:4199/hook")).toThrow();
    process.env.WEBHOOKS_ALLOW_LOCAL = "1";
    expect(validateWebhookUrl("http://127.0.0.1:4199/hook")).toBe("http://127.0.0.1:4199/hook");
  });

  it("knows private addresses", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "172.31.9.9", "192.168.0.1", "127.0.0.1", "169.254.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700::1111"]) expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe("7.1 signatures", () => {
  it("round-trips and rejects wrong secret, changed body and stale timestamps", () => {
    const t = Math.floor(Date.now() / 1000);
    const h = signPayload("whsec_1", '{"a":1}', t);
    expect(h).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(verifyWebhookSignature("whsec_1", '{"a":1}', h)).toBe(true);
    expect(verifyWebhookSignature("whsec_2", '{"a":1}', h)).toBe(false);
    expect(verifyWebhookSignature("whsec_1", '{"a":2}', h)).toBe(false);
    expect(verifyWebhookSignature("whsec_1", '{"a":1}', signPayload("whsec_1", '{"a":1}', t - 3600))).toBe(false);
    expect(verifyWebhookSignature("whsec_1", '{"a":1}', null)).toBe(false);
    expect(verifyWebhookSignature("whsec_1", '{"a":1}', "garbage")).toBe(false);
  });
});

describe("7.1 events", () => {
  it("maps internal events to public ones", () => {
    expect(publicEventsFor("created")).toEqual(["lead.created"]);
    expect(publicEventsFor("status_changed", { to: "booked" })).toEqual(["lead.status_changed", "lead.booked"]);
    expect(publicEventsFor("status_changed", { to: "lost" })).toEqual(["lead.status_changed", "lead.lost"]);
    expect(publicEventsFor("note")).toEqual([]);
  });

  it("requires at least one known event and keeps catalogue order", () => {
    expect(() => cleanEvents([])).toThrow(/at least one/);
    expect(() => cleanEvents(["nope"])).toThrow();
    expect(cleanEvents(["lead.lost", "lead.created", "lead.created", "nope"])).toEqual(["lead.created", "lead.lost"]);
  });
});

describe("7.1 endpoints", () => {
  it("stores the secret encrypted and returns it once", async () => {
    const { secret, row } = await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, "u1");
    expect(secret).toMatch(/^whsec_/);
    const stored = db.rows("webhook_endpoints")[0];
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(decryptSecret(stored.secret_enc)).toBe(secret);
    expect(row.secret_last4).toBe(secret.slice(-4));
    expect(row).not.toHaveProperty("secret_enc");
  });

  it("scopes list, update and delete to the org", async () => {
    const { row } = await createEndpoint(OTHER, { url: URL1, events: ["lead.created"] }, null);
    expect(await listEndpoints(ORG)).toEqual([]);
    await expect(updateEndpoint(ORG, row.id, { enabled: false })).rejects.toThrow(/not found/i);
    await expect(deleteEndpoint(ORG, row.id)).rejects.toThrow(/not found/i);
    await expect(sendTestEvent(ORG, row.id)).rejects.toThrow(/not found/i);
    expect(db.rows("webhook_endpoints")).toHaveLength(1);
  });

  it("caps endpoints per business", async () => {
    for (let i = 0; i < 10; i++) await createEndpoint(ORG, { url: URL1 + i, events: ["lead.created"] }, null);
    await expect(createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null)).rejects.toThrow(/up to 10/);
  });
});

describe("7.1 delivery", () => {
  it("queues one delivery per subscribed endpoint, nothing for others", async () => {
    await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await createEndpoint(ORG, { url: URL1 + "b", events: ["lead.lost"] }, null);
    const off = await createEndpoint(ORG, { url: URL1 + "c", events: ["lead.created"] }, null);
    await updateEndpoint(ORG, off.row.id, { enabled: false });
    await createEndpoint(OTHER, { url: URL1 + "d", events: ["lead.created"] }, null);

    expect(await emitIntegrationEvent(LEAD, "created", { source: "web_form" }, { deliverNow: false })).toBe(1);
    expect(await emitIntegrationEvent(LEAD, "note", {}, { deliverNow: false })).toBe(0);
    const d = db.rows("webhook_deliveries")[0];
    expect(d.event_type).toBe("lead.created");
    expect(d.payload.lead).toMatchObject({ id: "lead-1", name: "Sam Ortiz", status: "new" });
    expect(d.payload.business).toEqual({ id: ORG, name: "Rivera Heating & Air" });
  });

  it("sends a signed POST the receiver can verify", async () => {
    const { secret } = await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    expect(await runDueWebhookDeliveries()).toEqual({ sent: 1, failed: 0 });
    const c = calls[0];
    expect(c.url).toBe(URL1);
    expect(c.headers["enqor-event"]).toBe("lead.created");
    expect(verifyWebhookSignature(secret, c.body, c.headers["enqor-signature"])).toBe(true);
    expect(JSON.parse(c.body).type).toBe("lead.created");
    const d = db.rows("webhook_deliveries")[0];
    expect(d).toMatchObject({ status: "succeeded", attempts: 1, last_status_code: 200 });
  });

  it("retries a 500 with backoff, then succeeds", async () => {
    await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    respond = () => new Response("boom", { status: 500 });
    expect(await runDueWebhookDeliveries()).toEqual({ sent: 0, failed: 1 });
    let d = db.rows("webhook_deliveries")[0];
    expect(d).toMatchObject({ status: "pending", attempts: 1, last_status_code: 500, last_error: "HTTP 500" });
    const wait = Date.parse(d.next_attempt_at) - Date.now();
    expect(wait).toBeGreaterThan(50_000);
    expect(wait).toBeLessThan(70_000);

    expect(await runDueWebhookDeliveries()).toEqual({ sent: 0, failed: 0 }); // not due yet
    fastForward();
    respond = () => new Response(null, { status: 204 });
    expect(await runDueWebhookDeliveries()).toEqual({ sent: 1, failed: 0 });
    d = db.rows("webhook_deliveries")[0];
    expect(d).toMatchObject({ status: "succeeded", attempts: 2, last_status_code: 204, last_error: null });
  });

  it("gives up after the last attempt", async () => {
    await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    respond = () => {
      throw new Error("connect ECONNREFUSED");
    };
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      fastForward();
      await runDueWebhookDeliveries();
    }
    expect(calls).toHaveLength(MAX_ATTEMPTS);
    expect(db.rows("webhook_deliveries")[0]).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, last_error: "connect ECONNREFUSED" });
  });

  it("treats redirects as failures and doesn't follow them", async () => {
    await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    respond = () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } });
    await runDueWebhookDeliveries();
    expect(calls).toHaveLength(1);
    expect(db.rows("webhook_deliveries")[0].last_error).toMatch(/Redirect/);
  });

  it("refuses to send when the hostname resolves to a private address", async () => {
    await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    dnsLookup.mockResolvedValueOnce([{ address: "10.0.0.7", family: 4 }]);
    await runDueWebhookDeliveries();
    expect(calls).toHaveLength(0);
    expect(db.rows("webhook_deliveries")[0].last_error).toMatch(/private/);
  });

  it("stops at once if the endpoint was turned off", async () => {
    const { row } = await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    await updateEndpoint(ORG, row.id, { enabled: false });
    await runDueWebhookDeliveries();
    expect(calls).toHaveLength(0);
    expect(db.rows("webhook_deliveries")[0]).toMatchObject({ status: "failed", last_error: "Endpoint is turned off" });
  });

  it("sends a test ping right away and can retry a failed delivery", async () => {
    const { row } = await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    respond = () => new Response("no", { status: 503 });
    const t = await sendTestEvent(ORG, row.id);
    expect(t).toMatchObject({ event_type: "ping", status: "failed", last_status_code: 503 });
    respond = () => new Response("ok", { status: 200 });
    const r = await retryDelivery(ORG, t.id);
    expect(r).toMatchObject({ status: "succeeded", attempts: 2 });
    await expect(retryDelivery(OTHER, t.id)).rejects.toThrow(/not found/i);
    expect((await listDeliveries(ORG)).map((d) => d.id)).toEqual([t.id]);
  });

  it("emit never throws", async () => {
    db.from = () => {
      throw new Error("db down");
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(emitIntegrationEvent(LEAD, "created", {})).resolves.toBe(0);
    spy.mockRestore();
  });

  it("removing an endpoint removes its deliveries", async () => {
    const { row } = await createEndpoint(ORG, { url: URL1, events: ["lead.created"] }, null);
    await emitIntegrationEvent(LEAD, "created", {}, { deliverNow: false });
    await deleteEndpoint(ORG, row.id);
    expect(db.rows("webhook_deliveries")).toHaveLength(0);
    expect(db.rows("webhook_endpoints")).toHaveLength(0);
  });
});
