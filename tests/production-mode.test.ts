/**
 * Task 3: on the live site ENQOR must never quietly run in demo mode.
 * - /api/health fails, and an ops alert fires, when SMS_PROVIDER is missing or not "twilio".
 * - Twilio webhooks never accept unsigned requests in production; signatures are always checked.
 * - Sending a text in production with texting not set up throws (retryable) instead of pretending.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import twilio from "twilio";

// ---- fakes: just enough database for captureError + healthReport -----------------------------
const rpcCalls: Array<Record<string, unknown>> = [];
const emails: Array<{ to: string; subject: string; text: string }> = [];
function query(table: string) {
  const result = { data: [], error: null, count: 0 };
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "lt", "gte", "is", "not", "order", "limit", "update", "upsert", "in"]) b[m] = () => b;
  b.maybeSingle = async () => ({ data: table === "system_status" ? { updated_at: new Date().toISOString() } : null, error: null });
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
  return b;
}
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () => ({
    from: (t: string) => query(t),
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "hit_rate_limit") return { data: true, error: null };
      if (name === "claim_webhook_deliveries") return { data: [], error: null };
      rpcCalls.push(args);
      return { data: [{ is_new: rpcCalls.length === 1, reopened: false, total: rpcCalls.length, notified_at: null }], error: null };
    },
  }),
}));
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => (emails.push(m), { providerId: "e", status: "sent" }),
}));
vi.mock("@/lib/workflows/runner", () => ({ runDueJobs: async () => ({ processed: 0, failed: 0 }) }));

import { isProduction, isSimulated, smsConfigProblem } from "@/lib/env";
import { ProviderError, sendSms, verifyTwilioRequest } from "@/lib/integrations/sms";
import { _resetAlertWindow } from "@/lib/monitoring";
import { GET as health } from "@/app/api/health/route";
import { POST as voiceWebhook } from "@/app/api/twilio/voice/route";
import { POST as smsWebhook } from "@/app/api/twilio/sms/route";
import { GET as cron } from "@/app/api/cron/run/route";

const BASE = "https://www.enqor.site";
const TOKEN = "test-auth-token-123";

/** Live site: Vercel production, real address. Texting setup is passed per test. */
function live(sms: { provider?: string; sid?: string; token?: string } = {}) {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  vi.stubEnv("SMS_PROVIDER", sms.provider);
  vi.stubEnv("TWILIO_ACCOUNT_SID", sms.sid);
  vi.stubEnv("TWILIO_AUTH_TOKEN", sms.token);
  // Email set up correctly unless a test says otherwise.
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("DEFAULT_EMAIL_FROM", "ENQOR <alerts@enqor.site>");
}
const liveTwilio = () => live({ provider: "twilio", sid: "AC123", token: TOKEN });

function twilioPost(path: string, params: Record<string, string>, signature?: string) {
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (signature) headers["x-twilio-signature"] = signature;
  return new Request(`${BASE}${path}`, { method: "POST", headers, body: new URLSearchParams(params).toString() });
}
const sign = (path: string, params: Record<string, string>, token = TOKEN) => twilio.getExpectedTwilioSignature(token, `${BASE}${path}`, params);
const CALL = { CallSid: "CA1", From: "+15551230000", To: "+15559870000" };

beforeEach(() => {
  rpcCalls.length = 0;
  emails.length = 0;
  _resetAlertWindow();
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("OPS_ALERT_EMAIL", "ops@example.com");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what counts as production", () => {
  it("trusts Vercel's own flag when it is there", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(isProduction()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(isProduction()).toBe(false);
  });

  it("otherwise: a production build serving a public https address", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PUBLIC_BASE_URL", BASE);
    expect(isProduction()).toBe(true);
    vi.stubEnv("PUBLIC_BASE_URL", "http://localhost:4000");
    expect(isProduction()).toBe(false); // local production builds keep demo mode
    vi.stubEnv("PUBLIC_BASE_URL", "https://localhost:4000");
    expect(isProduction()).toBe(false);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("PUBLIC_BASE_URL", BASE);
    expect(isProduction()).toBe(false);
  });
});

describe("texting setup check", () => {
  it.each([
    [{}, /SMS_PROVIDER is not set/],
    [{ provider: "simulated" }, /SMS_PROVIDER is "simulated"/],
    [{ provider: "demo" }, /SMS_PROVIDER is "demo"/],
    [{ provider: "twilio", sid: "AC123" }, /Only one of TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN/],
  ])("in production, %j is a problem", (sms, msg) => {
    live(sms);
    expect(smsConfigProblem()).toMatch(msg);
    expect(isSimulated()).toBe(false); // demo tools never appear on the live site
  });

  it("is fine in production with Twilio fully set, and never a problem locally", () => {
    liveTwilio();
    expect(smsConfigProblem()).toBeNull();
    vi.unstubAllEnvs();
    vi.stubEnv("SMS_PROVIDER", undefined);
    expect(smsConfigProblem()).toBeNull();
    expect(isSimulated()).toBe(true);
  });
});

describe("/api/health", () => {
  it("fails with 503 and fires an ops alert when production has no SMS_PROVIDER", async () => {
    live();
    const res = await health(new Request(`${BASE}/api/health`));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("degraded");
    expect(body.checks.config).toBe(false);
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe("ops@example.com");
    expect(emails[0].subject).toMatch(/misconfigured: SMS_PROVIDER is not set/i);
  });

  it("explains the problem to whoever holds the CRON_SECRET", async () => {
    live({ provider: "simulated" });
    const res = await health(new Request(`${BASE}/api/health`, { headers: { authorization: "Bearer cron-secret" } }));
    expect((await res.json()).checks.config).toEqual({ ok: false, detail: expect.stringMatching(/demo mode/) });
  });

  it("is healthy, with no alert, when Twilio is set up", async () => {
    liveTwilio();
    const res = await health(new Request(`${BASE}/api/health`));
    expect(res.status).toBe(200);
    expect((await res.json()).checks.config).toBe(true);
    expect(emails).toHaveLength(0);
  });

  it("does not complain about demo mode on a local build", async () => {
    vi.stubEnv("SMS_PROVIDER", "simulated");
    const res = await health(new Request("http://localhost:4000/api/health"));
    expect(res.status).toBe(200);
    expect(emails).toHaveLength(0);
  });
});

describe("email and site address settings (FIX-LIST M-1, M-2)", () => {
  it("health fails and an alert is recorded when email would run in demo mode", async () => {
    liveTwilio();
    vi.stubEnv("EMAIL_PROVIDER", undefined);
    const res = await health(new Request(`${BASE}/api/health`, { headers: { authorization: "Bearer cron-secret" } }));
    expect(res.status).toBe(503);
    expect((await res.json()).checks.email).toEqual({ ok: false, detail: expect.stringMatching(/EMAIL_PROVIDER is not set/) });
    expect(emails[0]?.subject).toMatch(/misconfigured: EMAIL_PROVIDER/);
  });

  it("catches the example.com sender and a missing Resend key", async () => {
    const { emailConfigProblem } = await import("@/lib/env");
    liveTwilio();
    vi.stubEnv("DEFAULT_EMAIL_FROM", undefined);
    expect(emailConfigProblem()).toMatch(/DEFAULT_EMAIL_FROM/);
    vi.stubEnv("DEFAULT_EMAIL_FROM", "ENQOR <alerts@example.com>");
    expect(emailConfigProblem()).toMatch(/DEFAULT_EMAIL_FROM/);
    vi.stubEnv("DEFAULT_EMAIL_FROM", "ENQOR <alerts@enqor.site>");
    vi.stubEnv("RESEND_API_KEY", undefined);
    expect(emailConfigProblem()).toMatch(/RESEND_API_KEY/);
  });

  it("catches a missing, http or localhost PUBLIC_BASE_URL", async () => {
    const { baseUrlProblem } = await import("@/lib/env");
    liveTwilio();
    expect(baseUrlProblem()).toBeNull();
    vi.stubEnv("PUBLIC_BASE_URL", undefined);
    expect(baseUrlProblem()).toMatch(/not set/);
    vi.stubEnv("PUBLIC_BASE_URL", "http://www.enqor.site");
    expect(baseUrlProblem()).toMatch(/https/);
    vi.stubEnv("PUBLIC_BASE_URL", "https://localhost:3000");
    expect(baseUrlProblem()).toMatch(/local address/);
  });

  it("a missing PUBLIC_BASE_URL fails health on the live site", async () => {
    liveTwilio();
    vi.stubEnv("PUBLIC_BASE_URL", undefined);
    const res = await health(new Request(`${BASE}/api/health`, { headers: { authorization: "Bearer cron-secret" } }));
    expect(res.status).toBe(503);
    expect((await res.json()).checks.config.detail).toMatch(/PUBLIC_BASE_URL/);
  });
});

describe("the every-minute job runner", () => {
  it("raises the alert even if nobody looks at /api/health", async () => {
    live();
    const res = await cron(new Request(`${BASE}/api/cron/run`, { headers: { authorization: "Bearer cron-secret" } }));
    expect(res.status).toBe(200);
    expect(emails[0]?.subject).toMatch(/misconfigured/i);
  });

  it("alerts once, not every minute (repeats only at 10, 100… occurrences)", async () => {
    live();
    for (let i = 0; i < 5; i++) await cron(new Request(`${BASE}/api/cron/run`, { headers: { authorization: "Bearer cron-secret" } }));
    expect(rpcCalls).toHaveLength(5);
    expect(emails).toHaveLength(1);
  });
});

describe("Twilio webhooks in production", () => {
  it("reject unsigned requests when SMS_PROVIDER is missing (the old demo-mode hole), and alert", async () => {
    live();
    const res = await voiceWebhook(twilioPost("/api/twilio/voice", CALL));
    expect(res.status).toBe(403);
    expect(emails[0]?.subject).toMatch(/misconfigured/i);
  });

  it("reject unsigned requests even when SMS_PROVIDER says simulated", async () => {
    live({ provider: "simulated", token: TOKEN });
    expect((await smsWebhook(twilioPost("/api/twilio/sms", { ...CALL, Body: "hi", MessageSid: "SM1" }))).status).toBe(403);
    expect(await verifyTwilioRequest("/api/twilio/sms", null, CALL)).toBeNull();
  });

  it("reject everything, without crashing, when there is no auth token to check against", async () => {
    live({ provider: "twilio", sid: "AC123" });
    const sig = sign("/api/twilio/voice", CALL);
    expect(await verifyTwilioRequest("/api/twilio/voice", sig, CALL)).toBeNull();
    expect((await voiceWebhook(twilioPost("/api/twilio/voice", CALL, sig))).status).toBe(403);
  });

  it("accept a correctly signed request, and reject forged or tampered ones", async () => {
    liveTwilio();
    const path = "/api/twilio/voice";
    expect(await verifyTwilioRequest(path, sign(path, CALL), CALL)).toBe("platform");
    expect(await verifyTwilioRequest(path, sign(path, CALL, "wrong-token"), CALL)).toBeNull();
    expect(await verifyTwilioRequest(path, sign(path, CALL), { ...CALL, From: "+15550000000" })).toBeNull();
    expect(await verifyTwilioRequest(path, null, CALL)).toBeNull();
  });

  it("forged requests on a correctly set up site are rejected without paging anyone", async () => {
    liveTwilio();
    expect((await voiceWebhook(twilioPost("/api/twilio/voice", CALL, "forged"))).status).toBe(403);
    expect(emails).toHaveLength(0);
  });

  it("local demo mode still accepts unsigned requests (for the demo tools)", async () => {
    vi.stubEnv("SMS_PROVIDER", "simulated");
    expect(await verifyTwilioRequest("/api/twilio/voice", null, CALL)).toBe("demo");
  });
});

describe("sending a text", () => {
  it("throws a retryable error in production instead of pretending to send", async () => {
    live({ provider: "simulated" });
    const err = await sendSms({ to: "+15551230000", from: "+15559870000", body: "hi" }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.retryable).toBe(true);
    expect(err.message).toMatch(/SMS_PROVIDER/);
  });

  it("still simulates locally", async () => {
    vi.stubEnv("SMS_PROVIDER", "simulated");
    expect((await sendSms({ to: "+15551230000", from: null, body: "hi" })).status).toBe("simulated");
  });
});
