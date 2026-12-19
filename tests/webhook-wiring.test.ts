/**
 * R-4: real events reach a business's webhooks (Zapier, Make, a CRM). Before this, emitIntegrationEvent
 * existed but nothing called it, and the cron never sent or retried deliveries, so only "Send test"
 * pings ever went out. Drives a real missed call, voicemail and status change through the engine,
 * then the real cron route, on the in-memory database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));
process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");

import { POST as dialStatus } from "@/app/api/twilio/voice/dial-status/route";
import { POST as voicemail } from "@/app/api/twilio/voice/voicemail/route";
import { POST as cron } from "@/app/api/cron/run/route";
import { createEndpoint, verifyWebhookSignature } from "@/lib/integrations/webhooks";
import { logEvent } from "@/lib/workflows/engine";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const ENQOR_NUMBER = "+15125550199";
const CALLER = "+15125550142";
const HOOK = "https://hooks.zapier.com/hooks/catch/1/abc";
const RECORDING = `https://api.twilio.com/2010-04-01/Accounts/AC${"a".repeat(32)}/Recordings/RE${"b".repeat(32)}`;

type Sent = { url: string; headers: Record<string, string>; body: string };
let sent: Sent[];
let status: number;
const events = () => sent.map((s) => JSON.parse(s.body) as { type: string; data: Record<string, unknown>; lead: Record<string, unknown> });

function post(path: string, params: Record<string, string>) {
  return new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() });
}
const runCron = () => cron(new Request(`${BASE}/api/cron/run`, { method: "POST", headers: { authorization: "Bearer cron-secret" } }));
const missCall = () => dialStatus(post("/api/twilio/voice/dial-status", { CallSid: "CA-1", From: CALLER, To: ENQOR_NUMBER, DialCallStatus: "no-answer" }));
const lead = () => db.rows("leads").find((l) => l.phone === CALLER) as { id: string; org_id: string };

beforeEach(() => {
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  vi.stubEnv("CRON_SECRET", "cron-secret");
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: ENQOR_NUMBER, office_phone: "+15125550100", public_key: "pk", settings: {} }),
  );
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", phone: "+15125550001", email: "owner@rivera.test" }));
  sent = [];
  status = 200;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
    return new Response("ok", { status });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("real events reach the business's webhook", () => {
  it("a missed call sends lead.created and call.missed, signed, on the next cron run", async () => {
    const { secret } = await createEndpoint(ORG_ID, { url: HOOK, events: ["lead.created", "call.missed"] }, null);
    await missCall();
    expect(db.rows("webhook_deliveries").map((d) => d.event_type).sort()).toEqual(["call.missed", "lead.created"]);
    await runCron();
    expect(events().map((e) => e.type).sort()).toEqual(["call.missed", "lead.created"]);
    expect(sent.every((s) => s.url === HOOK && verifyWebhookSignature(secret, s.body, s.headers["enqor-signature"]))).toBe(true);
    expect(events()[0].lead).toMatchObject({ phone: CALLER, source: "missed_call" });
    expect(db.rows("webhook_deliveries").every((d) => d.status === "succeeded")).toBe(true);
  });

  it("only subscribed events are sent", async () => {
    await createEndpoint(ORG_ID, { url: HOOK, events: ["lead.booked"] }, null);
    await missCall();
    await runCron();
    expect(sent).toHaveLength(0);
    await logEvent(lead(), "status_changed", { from: "new", to: "booked" }, "user");
    await runCron();
    expect(events().map((e) => e.type)).toEqual(["lead.booked"]);
  });

  it("a voicemail is sent once, with its transcript, when the team alert goes out", async () => {
    await createEndpoint(ORG_ID, { url: HOOK, events: ["call.voicemail"] }, null);
    await missCall();
    await voicemail(post("/api/twilio/voice/voicemail", { CallSid: "CA-1", From: CALLER, To: ENQOR_NUMBER, RecordingUrl: RECORDING, RecordingDuration: "31" }));
    await voicemail(post("/api/twilio/voice/voicemail", { CallSid: "CA-1", From: CALLER, To: ENQOR_NUMBER, TranscriptionText: "Need a quote for a new furnace", TranscriptionStatus: "completed" }));
    await runCron();
    expect(sent).toHaveLength(0); // the alert (and the webhook) waits for the transcript
    for (const j of db.rows("jobs")) if (j.payload?.reason === "voicemail") j.run_at = new Date(Date.now() - 1000).toISOString();
    await runCron();
    await runCron();
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({ type: "call.voicemail", data: { seconds: 31, transcript: "Need a quote for a new furnace", transcript_status: "completed" } });
  });

  it("a failed delivery is retried by the cron after its backoff", async () => {
    await createEndpoint(ORG_ID, { url: HOOK, events: ["lead.created"] }, null);
    status = 500;
    await missCall();
    await runCron();
    expect(db.rows("webhook_deliveries")[0]).toMatchObject({ status: "pending", attempts: 1 });
    status = 200;
    db.rows("webhook_deliveries")[0].next_attempt_at = new Date(Date.now() - 1000).toISOString();
    await runCron();
    expect(db.rows("webhook_deliveries")[0]).toMatchObject({ status: "succeeded", attempts: 2 });
    expect(sent).toHaveLength(2);
  });

  it("a business with no webhooks costs nothing extra and nothing is queued", async () => {
    await missCall();
    await runCron();
    expect(db.rows("webhook_deliveries")).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });
});
