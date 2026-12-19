/**
 * R-3: voicemail. After a missed call the caller can leave a message; Twilio records and transcribes
 * it; it lands on the lead, the team is alerted with the transcript, urgent words flag the lead, and
 * team members can play it back. Real webhook routes and engine on the in-memory database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import twilio from "twilio";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
const leadAccess = vi.fn();
vi.mock("@/lib/auth", () => ({ requireLead: (id: string) => leadAccess(id) }));

import { POST as voice } from "@/app/api/twilio/voice/route";
import { POST as dialStatus } from "@/app/api/twilio/voice/dial-status/route";
import { POST as voicemail } from "@/app/api/twilio/voice/voicemail/route";
import { GET as play } from "@/app/(app)/leads/[id]/voicemail/[callSid]/route";
import { runDueJobs } from "@/lib/workflows/runner";
import { safeRecordingUrl, transcriptLine } from "@/lib/workflows/voicemail";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const ENQOR_NUMBER = "+15125550199";
const OFFICE = "+15125550100";
const CALLER = "+15125550142";
const CALL = "CA-vm-1";
const ACCOUNT = "AC" + "a".repeat(32);
const RECORDING = `https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}/Recordings/RE${"b".repeat(32)}`;

function post(path: string, params: Record<string, string>, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(params).toString(),
  });
}
const missCall = () => dialStatus(post("/api/twilio/voice/dial-status", { CallSid: CALL, From: CALLER, To: ENQOR_NUMBER, DialCallStatus: "no-answer" }));
const recordingEnds = (extra: Record<string, string> = {}) =>
  voicemail(post("/api/twilio/voice/voicemail", { CallSid: CALL, From: CALLER, To: ENQOR_NUMBER, RecordingUrl: RECORDING, RecordingDuration: "24", Digits: "hangup", ...extra }));
const transcriptArrives = (text: string, status = "completed") =>
  voicemail(post("/api/twilio/voice/voicemail", { CallSid: CALL, From: CALLER, To: ENQOR_NUMBER, RecordingUrl: RECORDING, TranscriptionText: text, TranscriptionStatus: status }));

async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
/** The voicemail alert waits ~90 s for the transcript; pretend that time has passed. */
async function alertDue() {
  for (const j of db.rows("jobs")) if (j.payload?.reason === "voicemail") j.run_at = new Date(Date.now() - 1000).toISOString();
  await drain();
}
const org = () => db.rows("organizations")[0];
const lead = () => db.rows("leads").find((l) => l.phone === CALLER)!;
const vmEvents = () => db.rows("lead_events").filter((e) => e.type === "voicemail");
const vmAlerts = () => db.rows("messages").filter((m) => m.audience === "staff" && m.channel === "sms" && /^Voicemail from/.test(m.body));

beforeEach(() => {
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: ENQOR_NUMBER, office_phone: OFFICE, public_key: "pk_test", settings: {} }),
  );
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", phone: "+15125550001", email: "owner@rivera.test" }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  leadAccess.mockReset();
});

describe("what a missed caller hears", () => {
  it("the apology, then a beep and up to 2 minutes to leave a transcribed message", async () => {
    const xml = await (await missCall()).text();
    expect(xml).toContain("Sorry we missed your call. Rivera Heating &amp; Air will text you right away");
    expect(xml).toContain("Or leave a message after the beep.");
    expect(xml).toMatch(/<Record [^>]*action="http:\/\/localhost:3000\/api\/twilio\/voice\/voicemail"/);
    expect(xml).toMatch(/<Record [^>]*maxLength="120"/);
    expect(xml).toMatch(/<Record [^>]*transcribe="true"/);
    expect(xml).toMatch(/<Record [^>]*transcribeCallback="http:\/\/localhost:3000\/api\/twilio\/voice\/voicemail"/);
    expect(xml).toMatch(/<\/Record>|<Record [^>]*\/>/);
    expect(xml).toContain("<Hangup/>");
  });

  it("the same on a forwarded call (keep-your-number mode) and with no office phone", async () => {
    org().settings = { calls: { mode: "forwarded" } };
    expect(await (await voice(post("/api/twilio/voice", { CallSid: "CA-x", From: CALLER, To: ENQOR_NUMBER }))).text()).toContain("<Record");
    org().settings = {};
    org().office_phone = null;
    expect(await (await voice(post("/api/twilio/voice", { CallSid: "CA-y", From: CALLER, To: ENQOR_NUMBER }))).text()).toContain("<Record");
  });

  it("voicemail switched off: apology and hang up, as before", async () => {
    org().settings = { calls: { voicemail: false } };
    const xml = await (await missCall()).text();
    expect(xml).not.toContain("<Record");
    expect(xml).not.toContain("after the beep");
    expect(xml).toContain("<Hangup/>");
  });
});

describe("the recording", () => {
  it("lands on the lead as a voicemail event, and the team alert waits ~90 s for the transcript", async () => {
    await missCall();
    await drain();
    const res = await recordingEnds();
    expect(await res.text()).toContain("<Hangup/>");
    expect(vmEvents()).toHaveLength(1);
    expect(vmEvents()[0]).toMatchObject({
      lead_id: lead().id,
      actor: "customer",
      data: { call_sid: CALL, recording_url: RECORDING, seconds: 24, transcript: null, transcript_status: "pending" },
    });
    const job = db.rows("jobs").find((j) => j.payload?.reason === "voicemail")!;
    expect(Date.parse(job.run_at) - Date.now()).toBeGreaterThan(80_000);
    await drain();
    expect(vmAlerts()).toHaveLength(0);
  });

  it("a Twilio retry doesn't add a second voicemail or alert", async () => {
    await missCall();
    await recordingEnds();
    await recordingEnds();
    expect(vmEvents()).toHaveLength(1);
    expect(db.rows("jobs").filter((j) => j.payload?.reason === "voicemail")).toHaveLength(1);
  });

  it("silence (0 s) or a recording URL that isn't Twilio's is ignored", async () => {
    await missCall();
    await recordingEnds({ RecordingDuration: "0" });
    await recordingEnds({ RecordingUrl: "https://evil.example/2010-04-01/Accounts/x/Recordings/y" });
    expect(vmEvents()).toHaveLength(0);
  });

  it("too short to transcribe: the alert goes straight away, saying there's no transcript", async () => {
    await missCall();
    await drain();
    await recordingEnds({ RecordingDuration: "2" });
    expect(vmEvents()[0].data.transcript_status).toBe("unavailable");
    await drain();
    expect(vmAlerts()).toHaveLength(1);
    expect(vmAlerts()[0].body).toMatch(/^Voicemail from .*\(2s\): \(no transcript\) Listen: http:\/\/localhost:3000\/leads\//);
  });
});

describe("the transcript", () => {
  it("fills in the voicemail, and the team alert quotes it", async () => {
    await missCall();
    await drain();
    await recordingEnds();
    await transcriptArrives("Hi, please call me back about a tune-up next week.");
    expect(vmEvents()[0].data).toMatchObject({ transcript: "Hi, please call me back about a tune-up next week.", transcript_status: "completed" });
    await alertDue();
    expect(vmAlerts()).toHaveLength(1);
    expect(vmAlerts()[0].body).toContain("(24s): “Hi, please call me back about a tune-up next week.” Listen:");
    expect(lead().urgency).toBe("normal");
  });

  it("an urgent voicemail flags the lead urgent", async () => {
    await missCall();
    await recordingEnds();
    await transcriptArrives("Our furnace died and there is no heat in the house, kids are freezing");
    expect(lead().urgency).toBe("emergency");
    expect(db.rows("lead_events").some((e) => e.type === "flagged_urgent" && e.data.channel === "voicemail")).toBe(true);
  });

  it("a failed transcription is recorded; the alert says there's no transcript", async () => {
    await missCall();
    await drain();
    await recordingEnds();
    await transcriptArrives("", "failed");
    expect(vmEvents()[0].data.transcript_status).toBe("failed");
    await alertDue();
    expect(vmAlerts()[0].body).toContain("(24s): (no transcript) Listen:");
  });

  it("if the transcript is late, the alert still goes and says so", async () => {
    await missCall();
    await drain();
    await recordingEnds();
    await alertDue();
    expect(vmAlerts()[0].body).toContain("(transcript not ready yet)");
  });
});

describe("in production the voicemail webhook is signature-checked", () => {
  const TOKEN = "tok";
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SMS_PROVIDER", "twilio");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
    vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
  });

  it("a forged recording or transcript is refused and saved nowhere", async () => {
    expect((await recordingEnds()).status).toBe(403);
    expect((await transcriptArrives("fake")).status).toBe(403);
    expect(vmEvents()).toHaveLength(0);
  });

  it("a genuine signed request is accepted", async () => {
    const params = { AccountSid: "AC1", CallSid: CALL, From: CALLER, To: ENQOR_NUMBER, RecordingUrl: RECORDING, RecordingDuration: "24" };
    const sig = twilio.getExpectedTwilioSignature(TOKEN, `${BASE}/api/twilio/voice/voicemail`, params);
    const res = await voicemail(post("/api/twilio/voice/voicemail", params, { "x-twilio-signature": sig }));
    expect(res.status).toBe(200);
  });
});

describe("playing it back", () => {
  async function withVoicemail() {
    vi.stubEnv("TWILIO_ACCOUNT_SID", ACCOUNT);
    vi.stubEnv("TWILIO_AUTH_TOKEN", "secret-token");
    await missCall();
    await recordingEnds();
    return lead();
  }
  const get = (leadId: string, callSid = CALL) => play(new Request(`${BASE}/leads/${leadId}/voicemail/${callSid}`), { params: Promise.resolve({ id: leadId, callSid }) });

  it("streams the MP3 from the business's Twilio account to a team member who can see the lead", async () => {
    const l = await withVoicemail();
    leadAccess.mockResolvedValue({ org: org(), lead: l });
    const fetchMock = vi.fn().mockResolvedValue(new Response("ID3audio", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await get(l.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(await res.text()).toBe("ID3audio");
    expect(fetchMock.mock.calls[0][0]).toBe(`${RECORDING}.mp3`);
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe("Basic " + Buffer.from(`${ACCOUNT}:secret-token`).toString("base64"));
  });

  it("someone who can't see the lead gets 404 and nothing is fetched", async () => {
    const l = await withVoicemail();
    leadAccess.mockRejectedValue(new Error("Lead not found"));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await get(l.id)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an unknown call, or a recording from another Twilio account, gets 404", async () => {
    const l = await withVoicemail();
    leadAccess.mockResolvedValue({ org: org(), lead: l });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await get(l.id, "CA-other")).status).toBe(404);
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC" + "c".repeat(32));
    expect((await get(l.id)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("pieces", () => {
  it("safeRecordingUrl only accepts Twilio recording URLs", () => {
    expect(safeRecordingUrl(RECORDING)).toBe(RECORDING);
    expect(safeRecordingUrl(`${RECORDING}?x=1`)).toBe(RECORDING);
    expect(safeRecordingUrl(RECORDING.replace("https", "http"))).toBeNull();
    expect(safeRecordingUrl(RECORDING.replace("api.twilio.com", "api.twilio.com.evil.io"))).toBeNull();
    expect(safeRecordingUrl(`https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}/Calls/CA1`)).toBeNull();
    expect(safeRecordingUrl(undefined)).toBeNull();
  });

  it("transcriptLine", () => {
    const vm = { call_sid: "c", recording_sid: null, recording_url: "", seconds: 3 };
    expect(transcriptLine({ ...vm, transcript: "hi", transcript_status: "completed" })).toBe("“hi”");
    expect(transcriptLine({ ...vm, transcript: "x".repeat(200), transcript_status: "completed" })).toHaveLength(162);
    expect(transcriptLine({ ...vm, transcript: null, transcript_status: "pending" })).toBe("(transcript not ready yet)");
    expect(transcriptLine(null)).toBe("(no transcript)");
  });
});

describe("on the lead's timeline", () => {
  it("shows the transcript, the length and a player for this lead's recording", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { Conversation } = await import("@/app/(app)/leads/[id]/_components/conversation");
    const at = "2026-12-19T10:00:00.000Z";
    const html = (data: Record<string, unknown>) =>
      renderToStaticMarkup(
        createElement(Conversation, {
          leadId: "lead-9",
          items: [{ at, kind: "event", type: "voicemail", data, who: null }],
          createdAt: at,
          tz: "America/Chicago",
          firstName: "Dana",
          enquiry: { message: null, source: "missed call" },
          composer: null,
        }),
      );
    const done = html({ call_sid: CALL, seconds: 84, transcript: "AC is out, please call", transcript_status: "completed" });
    expect(done).toContain("AC is out, please call");
    expect(done).toContain("voicemail · 1:24");
    expect(done).toContain(`src="/leads/lead-9/voicemail/${CALL}"`);
    expect(html({ call_sid: CALL, seconds: 5, transcript: null, transcript_status: "pending" })).toContain("Transcribing…");
  });
});
