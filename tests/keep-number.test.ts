/**
 * R-2: a business keeps its existing number. Its phone company forwards unanswered/busy calls to the
 * ENQOR number, so every call that arrives is already missed: text back at once, never ring the
 * office (that would loop straight back). Drives the real voice webhook and engine on the fake DB.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST as voice } from "@/app/api/twilio/voice/route";
import { runDueJobs } from "@/lib/workflows/runner";
import { realCaller, routeIncomingCall } from "@/lib/workflows/call-screening";
import { resolveSettings } from "@/lib/settings";
import { CallForwardingGuide, forwardingCodes } from "@/app/(app)/settings/_components/call-forwarding";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const ENQOR_NUMBER = "+15125550199";
const OFFICE = "+15125550100";
const CALLER = "+15125550142";

const post = (params: Record<string, string>) =>
  voice(
    new Request(`${BASE}/api/twilio/voice`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    }),
  );
async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const org = () => db.rows("organizations")[0];
const setMode = (mode: string) => (org().settings = { calls: { mode } });
const textsTo = (n: string) => db.rows("messages").filter((m) => m.audience === "customer" && m.direction === "outbound" && m.to_addr === n);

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
afterEach(() => vi.unstubAllEnvs());

describe("forwarded mode: the business kept its own number", () => {
  beforeEach(() => setMode("forwarded"));

  it("doesn't ring the office; records a missed call, makes a lead and texts the caller back", async () => {
    const xml = await (await post({ CallSid: "CA-f1", From: CALLER, To: ENQOR_NUMBER, ForwardedFrom: OFFICE })).text();
    expect(xml).not.toContain("<Dial");
    expect(xml).toContain("Sorry we missed your call. Rivera Heating &amp; Air will text you right away");
    await drain();
    expect(db.rows("calls")).toMatchObject([{ call_sid: "CA-f1", missed: true, dial_status: "forwarded", from_number: CALLER }]);
    expect(db.rows("leads").filter((l) => l.phone === CALLER && l.source === "missed_call")).toHaveLength(1);
    expect(textsTo(CALLER)).toHaveLength(1);
    expect(textsTo(CALLER)[0].body).toMatch(/^Hi, this is Rivera Heating & Air\. Sorry we missed your call/);
  });

  it("works when the phone company doesn't say who forwarded it", async () => {
    const xml = await (await post({ CallSid: "CA-f2", From: CALLER, To: ENQOR_NUMBER })).text();
    expect(xml).not.toContain("<Dial");
    await drain();
    expect(textsTo(CALLER)).toHaveLength(1);
  });

  it("a forward that shows the business's own number as caller ID: lead and alert, but no text to the business itself", async () => {
    await post({ CallSid: "CA-f3", From: OFFICE, To: ENQOR_NUMBER, ForwardedFrom: OFFICE });
    await drain();
    expect(textsTo(OFFICE)).toHaveLength(0);
    expect(db.rows("leads").filter((l) => l.source === "missed_call")).toHaveLength(1);
    expect(db.rows("messages").some((m) => m.audience === "staff" && /withheld/.test(m.body))).toBe(true);
  });

  it("Twilio retrying the webhook doesn't make a second lead or text", async () => {
    await post({ CallSid: "CA-f4", From: CALLER, To: ENQOR_NUMBER });
    await post({ CallSid: "CA-f4", From: CALLER, To: ENQOR_NUMBER });
    await drain();
    expect(db.rows("leads").filter((l) => l.phone === CALLER)).toHaveLength(1);
    expect(textsTo(CALLER)).toHaveLength(1);
  });
});

describe("ring-office mode (default) stays as it was", () => {
  it("rings the office with screening", async () => {
    const xml = await (await post({ CallSid: "CA-r1", From: CALLER, To: ENQOR_NUMBER })).text();
    expect(xml).toContain(`>${OFFICE}</Number>`);
    expect(db.rows("leads")).toHaveLength(0);
  });

  it("loop guard: a call the office forwarded back is treated as missed, not rung again", async () => {
    const xml = await (await post({ CallSid: "CA-r2", From: CALLER, To: ENQOR_NUMBER, ForwardedFrom: "(512) 555-0100" })).text();
    expect(xml).not.toContain("<Dial");
    await drain();
    expect(db.rows("calls")[0]).toMatchObject({ dial_status: "forwarded-back", missed: true });
    expect(textsTo(CALLER)).toHaveLength(1);
  });

  it("a call forwarded from some other number still rings the office", async () => {
    const xml = await (await post({ CallSid: "CA-r3", From: CALLER, To: ENQOR_NUMBER, ForwardedFrom: "+15125559999" })).text();
    expect(xml).toContain("<Dial");
  });
});

describe("pieces", () => {
  it("routeIncomingCall", () => {
    const base = { name: "X", office_phone: OFFICE };
    expect(routeIncomingCall({ ...base, settings: { calls: { mode: "forwarded" } } }, {})).toMatchObject({ ring: false, dialStatus: "forwarded" });
    expect(routeIncomingCall({ ...base, settings: {} }, {})).toEqual({ ring: true });
    expect(routeIncomingCall({ ...base, office_phone: null }, {})).toMatchObject({ ring: false, dialStatus: "no-forwarding" });
    expect(routeIncomingCall(base, { ForwardedFrom: OFFICE })).toMatchObject({ ring: false, dialStatus: "forwarded-back" });
  });

  it("realCaller hides the business's own numbers only", () => {
    const o = { office_phone: OFFICE, sms_number: ENQOR_NUMBER };
    expect(realCaller(o, CALLER)).toBe(CALLER);
    expect(realCaller(o, "512-555-0100")).toBe("anonymous");
    expect(realCaller(o, ENQOR_NUMBER)).toBe("anonymous");
    expect(realCaller({ office_phone: null, sms_number: null }, CALLER)).toBe(CALLER);
  });

  it("the setting defaults to ring-office and ignores junk", () => {
    expect(resolveSettings({}).calls.mode).toBe("ring_office");
    expect(resolveSettings({ calls: { mode: "forwarded", voicemail: true } }).calls.mode).toBe("forwarded");
    expect(resolveSettings({ calls: { mode: "nonsense" as never, voicemail: true } }).calls.mode).toBe("ring_office");
  });

  it("carrier codes use the 10-digit number", () => {
    expect(forwardingCodes("+15125550199")).toEqual([
      { carrier: "Verizon (mobile)", on: "*715125550199", off: "*73" },
      { carrier: "AT&T, T-Mobile and most other mobiles", on: "**004*5125550199#", off: "##004#" },
    ]);
  });

  it("the guide shows the real codes, and warns to switch the mode first", () => {
    const html = (mode: "ring_office" | "forwarded", n: string | null = ENQOR_NUMBER) => renderToStaticMarkup(createElement(CallForwardingGuide, { enqorNumber: n, mode }));
    expect(html("forwarded")).toContain("*715125550199");
    expect(html("forwarded")).toContain("**004*5125550199#");
    expect(html("forwarded")).not.toContain("above and save before");
    expect(html("ring_office")).toContain("above and save before");
    expect(html("forwarded", null)).toContain("Connect your Twilio number first");
  });
});
