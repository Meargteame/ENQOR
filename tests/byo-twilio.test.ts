/**
 * Bring your own Twilio (docs/BACKLOG.md §1): a business connects its own Twilio account in one
 * step, ENQOR sends with that account, and its webhooks are checked with that account's token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import twilio from "twilio";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("@/lib/workflows/runner", () => ({ runDueJobs: async () => ({ processed: 0, failed: 0 }) }));
const emails: Array<{ to: string; subject: string }> = [];
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string }) => {
    emails.push(m);
    return { providerId: "E", status: "sent" };
  },
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));

// Records texts instead of calling Twilio, keeping the real signature helpers.
const sent: Array<{ account: string; to: string; from?: string; messagingServiceSid?: string }> = [];
vi.mock("twilio", async (orig) => {
  const actual = (await orig<{ default: typeof import("twilio") }>()).default;
  const fake = Object.assign(
    (sid: string) => ({
      messages: {
        create: async (o: { to: string; from?: string; messagingServiceSid?: string }) => {
          sent.push({ account: sid, ...o });
          return { sid: `SM${sent.length}` };
        },
      },
    }),
    actual,
  );
  return { default: fake };
});

import { saveCredentials } from "@/lib/integrations/credentials";
import { connectTwilioNumber, saveBackupToTwilio } from "@/lib/integrations/twilio-account";
import { sendSms } from "@/lib/integrations/sms";
import { POST as smsWebhook } from "@/app/api/twilio/sms/route";
import { checkTwilioConnections } from "@/lib/integrations/twilio-health";

const BASE = "https://www.enqor.site";
const A = { org: "org-a", sid: "AC" + "a".repeat(32), token: "a".repeat(32), number: "+15125550101" };
const B = { org: "org-b", sid: "AC" + "b".repeat(32), token: "b".repeat(32), number: "+15125550202" };

type Num = { sid: string; phone_number: string; friendly_name?: string; voice_url?: string; sms_url?: string };
let numbers: Record<string, Num[]>;
let twilioCalls: Array<{ url: string; method: string; body: string }>;
let authOk: boolean;
let netDown: boolean;

beforeEach(() => {
  db = new FakeDb();
  sent.length = 0;
  process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  vi.stubEnv("SMS_PROVIDER", "twilio");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "");
  for (const o of [A, B]) db.rows("organizations").push(db.insertRow("organizations", { id: o.org, name: o.org, timezone: "America/Chicago", sms_number: null, settings: {} }));
  numbers = { [A.sid]: [{ sid: "PN-a1", phone_number: A.number }], [B.sid]: [{ sid: "PN-b1", phone_number: B.number }] };
  twilioCalls = [];
  authOk = true;
  netDown = false;
  emails.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    twilioCalls.push({ url, method: init.method ?? "GET", body: String(init.body ?? "") });
    if (netDown) throw new Error("network down");
    if (!authOk) return new Response(JSON.stringify({ message: "Authenticate" }), { status: 401 });
    const acct = url.match(/Accounts\/(AC[0-9a-f]+)/)?.[1] ?? "";
    if (init.method === "POST") return new Response("{}", { status: 200 });
    // Numbers point at ENQOR unless a test says otherwise (as after a successful Connect).
    const list = (numbers[acct] ?? []).map((n) => ({ voice_url: `${BASE}/api/twilio/voice`, sms_url: `${BASE}/api/twilio/sms`, ...n }));
    return new Response(JSON.stringify({ incoming_phone_numbers: list }), { status: 200 });
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const org = (id: string) => db.rows("organizations").find((o) => o.id === id)!;
const save = (o: typeof A) => saveCredentials(o.org, "twilio", { account_sid: o.sid, auth_token: o.token }, "u1");
const connect = (o: typeof A, numberSid?: string) => connectTwilioNumber({ id: o.org, sms_number: org(o.org).sms_number as string | null }, numberSid);

describe("connect in one step", () => {
  it("finds the number, points its calls and texts at ENQOR, and saves it", async () => {
    await save(A);
    const r = await connect(A);
    expect(r).toMatchObject({ ok: true, phone: A.number, webhooksSet: true });
    expect(org(A.org).sms_number).toBe(A.number);
    // first connection: texting waits for A2P approval
    expect((org(A.org).settings as { texting?: { live: boolean } } | null)?.texting?.live).toBe(false);
    const update = twilioCalls.find((c) => c.method === "POST")!;
    expect(update.url).toContain(`/Accounts/${A.sid}/IncomingPhoneNumbers/PN-a1.json`);
    const form = new URLSearchParams(update.body);
    expect(form.get("VoiceUrl")).toBe(`${BASE}/api/twilio/voice`);
    expect(form.get("SmsUrl")).toBe(`${BASE}/api/twilio/sms`);
    expect(db.rows("integration_credentials")[0]!.status).toBe("ok");
  });

  it("with several numbers, asks which one, then connects the chosen one", async () => {
    numbers[A.sid] = [{ sid: "PN-1", phone_number: "+15125550111" }, { sid: "PN-2", phone_number: "+15125550122" }];
    await save(A);
    const first = await connect(A);
    expect(first).toMatchObject({ ok: false, choose: [{ sid: "PN-1" }, { sid: "PN-2" }] });
    expect(org(A.org).sms_number).toBeNull();
    expect(await connect(A, "PN-2")).toMatchObject({ ok: true, phone: "+15125550122" });
  });

  it("explains what to do when the account has no number or the keys are wrong", async () => {
    numbers[A.sid] = [];
    await save(A);
    expect(await connect(A)).toMatchObject({ ok: false, error: expect.stringMatching(/Buy a number/) });
    authOk = false;
    expect(await connect(A)).toMatchObject({ ok: false, error: expect.stringMatching(/rejected the Account SID or auth token/) });
    expect(db.rows("integration_credentials")[0]!.status).toBe("failed");
  });

  it("won't take a number another business already uses", async () => {
    org(B.org).sms_number = A.number;
    await save(A);
    expect(await connect(A)).toMatchObject({ ok: false, error: expect.stringMatching(/already connected to another business/) });
    expect(twilioCalls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("the backup for when ENQOR is down", () => {
  const BIN = "https://handler.twilio.com/twiml/EH-a";
  const lastPost = () => new URLSearchParams(twilioCalls.filter((c) => c.method === "POST").at(-1)!.body);

  it("Connect sends the business's backup address to Twilio with the webhooks", async () => {
    org(A.org).settings = { calls: { mode: "forwarded", voicemail: true, backupUrl: BIN } };
    await save(A);
    await connect(A);
    expect(lastPost().get("VoiceFallbackUrl")).toBe(BIN);
    expect(lastPost().get("VoiceUrl")).toBe(`${BASE}/api/twilio/voice`);
    // connecting keeps the address in Settings
    expect((org(A.org).settings as { calls: { backupUrl: string } }).calls.backupUrl).toBe(BIN);
  });

  it("with none set, a backup already in Twilio is left alone", async () => {
    await save(A);
    await connect(A);
    expect(lastPost().has("VoiceFallbackUrl")).toBe(false);
  });

  it("a changed address goes to the connected number only, and can be cleared", async () => {
    await save(A);
    await connect(A);
    const o = { id: A.org, sms_number: A.number };
    await saveBackupToTwilio(o, BIN);
    expect(Object.fromEntries(lastPost())).toEqual({ VoiceFallbackUrl: BIN, VoiceFallbackMethod: "POST" });
    await saveBackupToTwilio(o, null);
    expect(lastPost().get("VoiceFallbackUrl")).toBe("");
    const before = twilioCalls.length;
    await saveBackupToTwilio({ id: B.org, sms_number: null }, BIN); // nothing connected: nothing sent
    expect(twilioCalls).toHaveLength(before);
  });
});

describe("each business uses its own account", () => {
  it("texts go out through the business's own Twilio account", async () => {
    await save(A);
    await save(B);
    await sendSms({ to: "+15125550142", from: A.number, body: "hi", orgId: A.org });
    await sendSms({ to: "+15125550142", from: B.number, body: "hi", orgId: B.org });
    expect(sent.map((s) => s.account)).toEqual([A.sid, B.sid]);
  });

  it("a business that hasn't connected Twilio (and no platform account) gets a clear error", async () => {
    await expect(sendSms({ to: "+15125550142", from: A.number, body: "hi", orgId: A.org })).rejects.toThrow(/isn't connected/);
  });
});

describe("webhooks are checked with the right account", () => {
  const inbound = (to: string, accountSid: string, token: string) => {
    const params = { AccountSid: accountSid, From: "+15125550142", To: to, Body: "My AC is broken", MessageSid: `SM${Math.random()}` };
    const signature = twilio.getExpectedTwilioSignature(token, `${BASE}/api/twilio/sms`, params);
    return smsWebhook(
      new Request(`${BASE}/api/twilio/sms`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature },
        body: new URLSearchParams(params).toString(),
      }),
    );
  };

  beforeEach(async () => {
    await save(A);
    await save(B);
    await connect(A);
    await connect(B);
  });

  it("a text signed by the business's own account becomes its lead", async () => {
    expect((await inbound(A.number, A.sid, A.token)).status).toBe(200);
    expect(db.rows("leads")).toEqual([expect.objectContaining({ org_id: A.org })]);
  });

  it("business A's account can't post a text into business B", async () => {
    const res = await inbound(B.number, A.sid, A.token);
    expect(res.status).toBe(200); // answered quietly, but nothing recorded
    expect(db.rows("leads")).toHaveLength(0);
  });

  it("a request claiming B's account but signed with A's token is refused", async () => {
    expect((await inbound(B.number, B.sid, A.token)).status).toBe(403);
    expect(db.rows("leads")).toHaveLength(0);
  });
});

describe("connection health (hourly)", () => {
  beforeEach(async () => {
    db.rows("memberships").push(db.insertRow("memberships", { org_id: A.org, user_id: "u-owner", role: "owner", email: "owner@a.com" }));
    db.rows("memberships").push(db.insertRow("memberships", { org_id: A.org, user_id: "u-staff", role: "staff", email: "staff@a.com" }));
    await save(A);
    await connect(A);
  });
  const cred = () => db.rows("integration_credentials").find((r) => r.org_id === A.org)!;
  const alerts = () => db.rows("alerts").filter((a) => a.kind === "twilio_connection");

  it("a healthy connection stays quiet", async () => {
    expect(await checkTwilioConnections()).toEqual({ checked: 1, broken: 0 });
    expect(cred().status).toBe("ok");
    expect(alerts()).toHaveLength(0);
  });

  it("a number removed from the account: marked, alerted and emailed to owners/admins once", async () => {
    numbers[A.sid] = [];
    expect(await checkTwilioConnections()).toEqual({ checked: 1, broken: 1 });
    expect(cred()).toMatchObject({ status: "failed", last_error: expect.stringMatching(/no longer on your Twilio account/) });
    expect(alerts()).toHaveLength(1);
    expect(emails.map((e) => e.to)).toEqual(["owner@a.com"]);
    await checkTwilioConnections(); // next hour, same problem: no repeat
    expect(alerts()).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it("webhooks changed in Twilio, or a changed auth token, are caught", async () => {
    numbers[A.sid] = [{ sid: "PN-a1", phone_number: A.number, sms_url: "https://elsewhere.example/sms" }];
    await checkTwilioConnections();
    expect(cred().last_error).toMatch(/no longer point to ENQOR/);
    authOk = false;
    await checkTwilioConnections();
    expect(cred().last_error).toMatch(/no longer accepts the saved Account SID/);
  });

  it("a passing network error doesn't raise a false alarm", async () => {
    netDown = true;
    expect(await checkTwilioConnections()).toEqual({ checked: 0, broken: 0 });
    expect(cred().status).toBe("ok");
    expect(alerts()).toHaveLength(0);
  });
});
