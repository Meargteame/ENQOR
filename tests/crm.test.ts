/**
 * R-4: new leads go straight into Housecall Pro and Jobber. Real engine, job runner and routes on the
 * in-memory database; the two CRM APIs are faked at fetch level, so the exact requests are checked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));
const member = vi.fn();
vi.mock("@/lib/auth", () => ({ requireMember: () => member() }));
const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (cookieJar.has(n) ? { name: n, value: cookieJar.get(n) } : undefined) }) }));
process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");

import { POST as dialStatus } from "@/app/api/twilio/voice/dial-status/route";
import { POST as voicemail } from "@/app/api/twilio/voice/voicemail/route";
import { GET as jobberConnect } from "@/app/(app)/integrations/jobber/connect/route";
import { GET as jobberCallback } from "@/app/(app)/integrations/jobber/callback/route";
import { runDueJobs } from "@/lib/workflows/runner";
import { getCredentials, saveCredentials } from "@/lib/integrations/credentials";
import { pushLeadToCrm, summarize, tenDigits, tokenExpiry } from "@/lib/integrations/crm";
import type { Lead } from "@/lib/types";

const BASE = "https://www.enqor.site";
const ORG_ID = "org-1";
const ENQOR_NUMBER = "+15125550199";
const CALLER = "+15125550142";
const RECORDING = `https://api.twilio.com/2010-04-01/Accounts/AC${"a".repeat(32)}/Recordings/RE${"b".repeat(32)}`;

type Call = { url: string; method: string; headers: Record<string, string>; body: string };
let calls: Call[];
let reply: (c: Call) => Response;
const crmCalls = () => calls.filter((c) => /housecallpro|getjobber/.test(c.url));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function post(path: string, params: Record<string, string>) {
  return new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() });
}
const missCall = (sid = "CA-1", from = CALLER) => dialStatus(post("/api/twilio/voice/dial-status", { CallSid: sid, From: from, To: ENQOR_NUMBER, DialCallStatus: "no-answer" }));
/** CRM pushes wait 2 minutes; pretend they're due, then run the queue. */
async function runCrmJobs() {
  for (const j of db.rows("jobs")) if (j.kind === "crm_push" && j.status === "pending") j.run_at = new Date(Date.now() - 1000).toISOString();
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const lead = () => db.rows("leads").find((l) => l.phone === CALLER) as unknown as Lead;
const crmJobs = () => db.rows("jobs").filter((j) => j.kind === "crm_push");
const synced = () => db.rows("lead_events").filter((e) => e.type === "crm_synced");

beforeEach(() => {
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: ENQOR_NUMBER, office_phone: "+15125550100", public_key: "pk", settings: {} }),
  );
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", phone: "+15125550001", email: "owner@rivera.test", notify_sms: false, notify_email: false }));
  calls = [];
  reply = () => json({});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const headers = Object.fromEntries(Object.entries((init.headers as Record<string, string>) ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const c = { url: String(url), method: init.method ?? "GET", headers, body: String(init.body ?? "") };
    calls.push(c);
    return reply(c);
  });
  cookieJar.clear();
  member.mockReset().mockResolvedValue({ org: { id: ORG_ID }, user: { id: "owner", email: "owner@rivera.test" }, membership: { full_name: "Owner" } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Housecall Pro", () => {
  beforeEach(async () => {
    await saveCredentials(ORG_ID, "housecallpro", { api_key: "hcp_test_key_1234567890" }, null);
    reply = (c) => (c.url.endsWith("/leads") ? json({ id: "lea_1", customer: { id: "cus_1" } }, 201) : json({}));
  });

  it("a new lead is queued for Housecall Pro, 2 minutes later", async () => {
    await missCall();
    expect(crmJobs()).toHaveLength(1);
    expect(crmJobs()[0].payload).toEqual({ provider: "housecallpro" });
    expect(Date.parse(crmJobs()[0].run_at) - Date.now()).toBeGreaterThan(100_000);
  });

  it("creates the lead with the customer, phone and notes, using the API key", async () => {
    await missCall();
    await runCrmJobs();
    const c = crmCalls();
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ url: "https://api.housecallpro.com/leads", method: "POST" });
    expect(c[0].headers.authorization).toBe("Token hcp_test_key_1234567890");
    const body = JSON.parse(c[0].body);
    expect(body.lead_source).toBe("ENQOR");
    expect(body.customer).toMatchObject({ first_name: "Caller", last_name: "(512) 555-0142", mobile_number: "5125550142", lead_source: "ENQOR" });
    expect(body.customer.notes).toContain("New lead from ENQOR (missed call).");
    expect(body.customer.notes).toContain(`Open in ENQOR: ${BASE}/leads/${lead().id}`);
    expect(synced()).toEqual([expect.objectContaining({ lead_id: lead().id, data: { provider: "housecallpro", remote_id: "lea_1", remote_customer_id: "cus_1" } })]);
    expect(crmJobs()[0].status).toBe("done");
  });

  it("the voicemail transcript makes it into the notes", async () => {
    await missCall();
    await voicemail(post("/api/twilio/voice/voicemail", { CallSid: "CA-1", From: CALLER, To: ENQOR_NUMBER, RecordingUrl: RECORDING, RecordingDuration: "20" }));
    await voicemail(post("/api/twilio/voice/voicemail", { CallSid: "CA-1", From: CALLER, To: ENQOR_NUMBER, TranscriptionText: "AC is blowing warm air", TranscriptionStatus: "completed" }));
    await runCrmJobs();
    expect(JSON.parse(crmCalls()[0].body).customer.notes).toContain("Voicemail: “AC is blowing warm air”");
  });

  it("never sends the same lead twice (retries, duplicate jobs)", async () => {
    await missCall();
    await runCrmJobs();
    expect(await pushLeadToCrm(lead(), "housecallpro")).toMatchObject({ kind: "skipped" });
    expect(crmCalls()).toHaveLength(1);
  });

  it("a returning customer reuses the Housecall Pro customer instead of making a duplicate", async () => {
    await missCall();
    await runCrmJobs();
    const first = lead();
    const second = db.insertRow("leads", { org_id: ORG_ID, customer_id: first.customer_id, phone: CALLER, source: "sms", service_type: "repair", status: "new", urgency: "normal" });
    db.rows("leads").push(second);
    await pushLeadToCrm(second as unknown as Lead, "housecallpro");
    expect(JSON.parse(crmCalls()[1].body)).toEqual({ customer_id: "cus_1", lead_source: "ENQOR" });
  });

  it("a rejected key fails at once (no pointless retries) and alerts the business", async () => {
    reply = () => json({ message: "Unauthorized" }, 401);
    await missCall();
    await runCrmJobs();
    expect(crmJobs()[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(crmJobs()[0].last_error).toMatch(/Housecall Pro rejected ENQOR's access \(HTTP 401\)/);
    expect(db.rows("alerts").some((a) => a.kind === "crm_push_failed" && /Sending the lead to Housecall Pro failed/.test(a.message))).toBe(true);
  });

  it("Housecall Pro being down is retried later", async () => {
    reply = () => json({ message: "oops" }, 503);
    await missCall();
    await runCrmJobs();
    expect(crmJobs()[0]).toMatchObject({ status: "pending", attempts: 1 });
    expect(Date.parse(crmJobs()[0].run_at)).toBeGreaterThan(Date.now());
  });

  it("nothing is queued for a business with no CRM connected", async () => {
    db.rows("integration_credentials").length = 0;
    await missCall();
    expect(crmJobs()).toHaveLength(0);
  });
});

describe("Jobber", () => {
  const future = () => new Date(Date.now() + 3600_000).toISOString();
  beforeEach(async () => {
    vi.stubEnv("JOBBER_CLIENT_ID", "jobber-client");
    vi.stubEnv("JOBBER_CLIENT_SECRET", "jobber-secret");
    await saveCredentials(ORG_ID, "jobber", { access_token: "at-1", refresh_token: "rt-1", expires_at: future() }, null);
    reply = (c) => {
      if (c.url.endsWith("/oauth/token")) return json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600 });
      const q = JSON.parse(c.body).query as string;
      if (q.includes("clientCreate")) return json({ data: { clientCreate: { client: { id: "Z2lkOi8vY2xpZW50LzE=" }, userErrors: [] } } });
      if (q.includes("requestCreate")) return json({ data: { requestCreate: { request: { id: "Z2lkOi8vcmVxdWVzdC85" }, userErrors: [] } } });
      return json({ data: {} });
    };
  });

  it("creates a client and a request, with the API version header and the access token", async () => {
    await missCall();
    await runCrmJobs();
    const gql = crmCalls().filter((c) => c.url === "https://api.getjobber.com/api/graphql");
    expect(gql).toHaveLength(2);
    expect(gql[0].headers.authorization).toBe("Bearer at-1");
    expect(gql[0].headers["x-jobber-graphql-version"]).toBe("2026-05-12");
    const client = JSON.parse(gql[0].body);
    expect(client.query).toContain("clientCreate(input: $input)");
    expect(client.variables.input).toMatchObject({ firstName: "Caller", lastName: "(512) 555-0142", phones: [{ number: "5125550142", primary: true, description: "MAIN" }] });
    const request = JSON.parse(gql[1].body);
    expect(request.variables.input).toEqual({ clientId: "Z2lkOi8vY2xpZW50LzE=", title: "Other · missed call via ENQOR" });
    expect(synced()[0].data).toEqual({ provider: "jobber", remote_id: "Z2lkOi8vcmVxdWVzdC85", remote_customer_id: "Z2lkOi8vY2xpZW50LzE=" });
  });

  it("refreshes an expiring token first, and keeps Jobber's new refresh token", async () => {
    await saveCredentials(ORG_ID, "jobber", { access_token: "at-1", refresh_token: "rt-1", expires_at: new Date(Date.now() + 30_000).toISOString() }, null);
    await missCall();
    await runCrmJobs();
    const token = crmCalls().find((c) => c.url.endsWith("/oauth/token"))!;
    expect(Object.fromEntries(new URLSearchParams(token.body))).toEqual({ client_id: "jobber-client", client_secret: "jobber-secret", grant_type: "refresh_token", refresh_token: "rt-1" });
    expect(crmCalls().filter((c) => c.url.endsWith("/graphql"))[0].headers.authorization).toBe("Bearer at-2");
    expect(await getCredentials(ORG_ID, "jobber")).toMatchObject({ access_token: "at-2", refresh_token: "rt-2" });
  });

  it("Jobber refusing the client (userErrors) fails the push with Jobber's reason", async () => {
    reply = () => json({ data: { clientCreate: { client: null, userErrors: [{ message: "Phone number is invalid" }] } } });
    await missCall();
    await runCrmJobs();
    expect(crmJobs()[0]).toMatchObject({ status: "failed" });
    expect(crmJobs()[0].last_error).toContain("Jobber refused the client: Phone number is invalid");
  });

  it("Connect with Jobber: sends an admin to Jobber's sign-in with a one-time state", async () => {
    const res = await jobberConnect();
    const to = new URL(res.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("https://api.getjobber.com/api/oauth/authorize");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({ response_type: "code", client_id: "jobber-client", redirect_uri: `${BASE}/integrations/jobber/callback` });
    const cookie = res.cookies.get("enqor_jobber_state")!;
    expect(cookie.value).toBe(`${to.searchParams.get("state")}.${ORG_ID}`);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, path: "/integrations/jobber" });
  });

  it("the callback swaps the code for tokens and saves them", async () => {
    db.rows("integration_credentials").length = 0;
    cookieJar.set("enqor_jobber_state", `st4te.${ORG_ID}`);
    const res = await jobberCallback(new Request(`${BASE}/integrations/jobber/callback?code=c0de&state=st4te`));
    expect(res.headers.get("location")).toBe(`${BASE}/integrations/accounts/jobber?jobber=connected`);
    const token = crmCalls().find((c) => c.url.endsWith("/oauth/token"))!;
    expect(Object.fromEntries(new URLSearchParams(token.body))).toMatchObject({ grant_type: "authorization_code", code: "c0de", redirect_uri: `${BASE}/integrations/jobber/callback` });
    expect(await getCredentials(ORG_ID, "jobber")).toMatchObject({ access_token: "at-2", refresh_token: "rt-2" });
    expect(db.rows("audit_log").some((a) => a.summary === "Connected Jobber")).toBe(true);
  });

  it("the callback refuses a wrong state, a switched business, and non-admins", async () => {
    cookieJar.set("enqor_jobber_state", `st4te.${ORG_ID}`);
    const at = (q: string) => jobberCallback(new Request(`${BASE}/integrations/jobber/callback?${q}`)).then((r) => r.headers.get("location"));
    expect(await at("code=c&state=forged")).toMatch(/jobber=expired$/);
    member.mockResolvedValueOnce({ org: { id: "org-2" }, user: { id: "owner" }, membership: {} });
    expect(await at("code=c&state=st4te")).toMatch(/jobber=switched$/);
    member.mockRejectedValueOnce(new Error("Only owners and admins can do this."));
    expect(await at("code=c&state=st4te")).toMatch(/jobber=admins-only$/);
    expect(await at("error=access_denied&state=st4te")).toMatch(/jobber=declined$/);
    expect(crmCalls().filter((c) => c.url.endsWith("/oauth/token"))).toHaveLength(0);
  });

  it("not switched on (no Jobber app keys): connect says so instead of breaking", async () => {
    vi.stubEnv("JOBBER_CLIENT_ID", "");
    expect((await jobberConnect()).headers.get("location")).toMatch(/jobber=not-available$/);
  });
});

describe("pieces", () => {
  it("tenDigits", () => {
    expect(tenDigits("+15125550142")).toBe("5125550142");
    expect(tenDigits("(512) 555-0142")).toBe("5125550142");
    expect(tenDigits("+44 20 7946 0958")).toBeNull();
    expect(tenDigits(null)).toBeNull();
  });

  it("summarize", () => {
    const base = { name: "Dana Whitfield", phone: "+15125550142", email: "d@x.com", service_type: "no_cool", source: "web_form", urgency: "emergency", address: "12 Oak St", message: "AC dead" } as unknown as Lead;
    const s = summarize(base, { voicemail: null, link: "L" });
    expect(s).toMatchObject({ firstName: "Dana", lastName: "Whitfield", phone10: "5125550142", email: "d@x.com" });
    expect(s.title).toMatch(/\(urgent\) · website form via ENQOR$/i);
    expect(s.notes).toContain("URGENT");
    expect(s.notes).toContain("Address: 12 Oak St");
    expect(summarize({ ...base, name: "Cher" } as Lead, { link: "L" })).toMatchObject({ firstName: "Cher", lastName: "" });
  });

  it("tokenExpiry: expires_in, then the JWT's exp, then 55 minutes", () => {
    const now = Date.parse("2026-12-19T12:00:00Z");
    expect(tokenExpiry({ expires_in: 3600 }, now)).toBe("2026-12-19T13:00:00.000Z");
    const jwt = `x.${Buffer.from(JSON.stringify({ exp: now / 1000 + 600 })).toString("base64url")}.y`;
    expect(tokenExpiry({ access_token: jwt }, now)).toBe("2026-12-19T12:10:00.000Z");
    expect(tokenExpiry({ access_token: "opaque" }, now)).toBe("2026-12-19T12:55:00.000Z");
  });
});
