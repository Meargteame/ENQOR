/**
 * Session B — R.3 credential storage, and key rotation for every encrypted secret.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import { decryptSecret, encryptSecret, needsReencrypt } from "@/lib/integrations/crypto";
import {
  deleteCredentials,
  getCredentials,
  getSummary,
  listSummaries,
  mergeFields,
  PROVIDERS,
  reencryptAll,
  saveCredentials,
  testCredentials,
} from "@/lib/integrations/credentials";

const ORG = "org-rivera";
const OTHER = "org-other";
const SID = "AC" + "a1".repeat(16);
const TOKEN = "0123456789abcdef0123456789ab41f2";
const newKey = () => randomBytes(32).toString("base64");

let calls: Array<{ url: string; auth: string }>;
let respond: () => Response;

beforeEach(() => {
  db = new FakeDb();
  process.env.INTEGRATIONS_ENCRYPTION_KEY = newKey();
  delete process.env.INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS;
  calls = [];
  respond = () => new Response("{}", { status: 200 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, auth: String((init.headers as Record<string, string>).authorization) });
    return respond();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("R.3 encryption keys", () => {
  it("tags values with the key that encrypted them", () => {
    const v = encryptSecret("hello");
    expect(v).toMatch(/^v2:[0-9a-f]{8}:/);
    expect(needsReencrypt(v)).toBe(false);
    expect(decryptSecret(v)).toBe("hello");
  });

  it("still reads values under the previous key, and flags them for re-encryption", () => {
    const old = process.env.INTEGRATIONS_ENCRYPTION_KEY!;
    const v = encryptSecret("hello");
    process.env.INTEGRATIONS_ENCRYPTION_KEY = newKey();
    expect(() => decryptSecret(v)).toThrow(/key this server doesn't have/);
    process.env.INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS = old;
    expect(decryptSecret(v)).toBe("hello");
    expect(needsReencrypt(v)).toBe(true);
  });

  it("reads old v1 values (no key id)", async () => {
    // A v1 value is the v2 payload without the key id.
    const v2 = encryptSecret("legacy");
    const v1 = "v1:" + v2.split(":")[2];
    expect(decryptSecret(v1)).toBe("legacy");
    expect(needsReencrypt(v1)).toBe(true);
  });

  it("rejects tampering and unknown formats", () => {
    const v = encryptSecret("hello");
    expect(() => decryptSecret(v.slice(0, -3) + "AAA")).toThrow();
    expect(() => decryptSecret("plain")).toThrow(/Unknown/);
  });
});

describe("R.3 saving credentials", () => {
  it("stores nothing in plain text and shows only hints", async () => {
    const s = await saveCredentials(ORG, "twilio", { account_sid: SID, auth_token: TOKEN }, "u1");
    const row = db.rows("integration_credentials")[0];
    expect(JSON.stringify(row)).not.toContain(TOKEN);
    expect(JSON.stringify(row)).not.toContain(TOKEN.slice(0, 28));
    expect(s.hints).toEqual({ account_sid: SID, auth_token: "…41f2" });
    expect(s).not.toHaveProperty("secrets_enc");
    expect(await getCredentials(ORG, "twilio")).toEqual({ account_sid: SID, auth_token: TOKEN });
  });

  it("keeps a stored secret when its field is left blank, and resets the check status", async () => {
    await saveCredentials(ORG, "twilio", { account_sid: SID, auth_token: TOKEN }, null);
    await testCredentials(ORG, "twilio");
    const mg = "MG" + "b2".repeat(16);
    const s = await saveCredentials(ORG, "twilio", { account_sid: SID, auth_token: "", messaging_service_sid: mg }, null);
    expect(await getCredentials(ORG, "twilio")).toEqual({ account_sid: SID, auth_token: TOKEN, messaging_service_sid: mg });
    expect(s.status).toBe("unchecked");
    expect(db.rows("integration_credentials")).toHaveLength(1);
  });

  it("validates fields with a useful message", async () => {
    const t = PROVIDERS.twilio;
    expect(() => mergeFields(t, { account_sid: SID }, null)).toThrow(/Auth token is required/);
    expect(() => mergeFields(t, { account_sid: "XX123", auth_token: TOKEN }, null)).toThrow(/Account SID doesn't look right/);
    expect(() => mergeFields(PROVIDERS.resend, { api_key: "re_abcdefghijkl", from: "not an email" }, null)).toThrow(/Send from/);
    expect(mergeFields(PROVIDERS.resend, { api_key: "re_abcdefghijkl", from: "Rivera HVAC <office@example.com>" }, null).from).toBe("Rivera HVAC <office@example.com>");
    await expect(saveCredentials(ORG, "nope", {}, null)).rejects.toThrow(/Unknown provider/);
  });

  it("keeps businesses apart", async () => {
    await saveCredentials(OTHER, "twilio", { account_sid: SID, auth_token: TOKEN }, null);
    expect(await getCredentials(ORG, "twilio")).toBeNull();
    expect(await getSummary(ORG, "twilio")).toBeNull();
    expect(await listSummaries(ORG)).toEqual([]);
    await deleteCredentials(ORG, "twilio");
    expect(db.rows("integration_credentials")).toHaveLength(1);
  });
});

describe("R.3 testing a connection", () => {
  it("records success after one read-only call with the saved details", async () => {
    await saveCredentials(ORG, "twilio", { account_sid: SID, auth_token: TOKEN }, null);
    const s = await testCredentials(ORG, "twilio");
    expect(s).toMatchObject({ status: "ok", last_error: null });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}.json`);
    expect(calls[0].auth).toBe("Basic " + Buffer.from(`${SID}:${TOKEN}`).toString("base64"));
  });

  it("records a rejection and a network failure in plain words", async () => {
    await saveCredentials(ORG, "resend", { api_key: "re_abcdefghijkl", from: "office@example.com" }, null);
    respond = () => new Response("no", { status: 401 });
    expect(await testCredentials(ORG, "resend")).toMatchObject({ status: "failed", last_error: "Resend rejected these details (HTTP 401)." });
    respond = () => {
      throw new Error("getaddrinfo ENOTFOUND");
    };
    expect((await testCredentials(ORG, "resend")).last_error).toMatch(/Couldn't reach Resend/);
  });

  it("needs something saved first", async () => {
    await expect(testCredentials(ORG, "twilio")).rejects.toThrow(/Nothing saved/);
  });
});

describe("R.3 key rotation", () => {
  it("re-encrypts credentials and webhook secrets onto the new key", async () => {
    await saveCredentials(ORG, "twilio", { account_sid: SID, auth_token: TOKEN }, null);
    db.rows("webhook_endpoints").push({ id: "e1", org_id: ORG, secret_enc: encryptSecret("whsec_x") });
    const old = process.env.INTEGRATIONS_ENCRYPTION_KEY!;
    process.env.INTEGRATIONS_ENCRYPTION_KEY = newKey();
    process.env.INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS = old;

    expect(await reencryptAll()).toEqual({ credentials: 1, webhooks: 1 });
    expect(await reencryptAll()).toEqual({ credentials: 0, webhooks: 0 });

    delete process.env.INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS;
    expect(await getCredentials(ORG, "twilio")).toEqual({ account_sid: SID, auth_token: TOKEN });
    expect(decryptSecret(db.rows("webhook_endpoints")[0].secret_enc)).toBe("whsec_x");
  });
});
