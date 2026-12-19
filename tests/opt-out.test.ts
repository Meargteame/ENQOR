/**
 * FIX-LIST B-1: opting out of texts must never lose a customer. The opt-out is honoured, but the
 * message still becomes (or joins) a lead and the team sees what the customer wrote.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import { captureEnquiry, handleInboundSms, loadOrg } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { isBareStopKeyword, parseOptOut } from "@/lib/workflows/rules";

const ORG_ID = "org-1";
const OWNER = "user-owner";
const CUSTOMER = "+15125550142";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 America/Chicago
let sid = 0;

const org = () => loadOrg(ORG_ID);
const text = async (body: string, from = CUSTOMER) => handleInboundSms(await org(), { from, to: "+15125550199", body, sid: `SM${++sid}` });
const leads = () => db.rows("leads");
const optedOut = (phone = CUSTOMER) => db.rows("opt_outs").some((o) => o.phone === phone);
const staffTexts = () => db.rows("messages").filter((m) => m.audience === "staff").map((m) => m.body as string);
const customerTexts = () => db.rows("messages").filter((m) => m.audience === "customer" && m.direction === "outbound");

async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WED_10AM);
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", {
      id: ORG_ID,
      name: "Rivera Heating & Air",
      timezone: "America/Chicago",
      sms_number: "+15125550199",
      office_phone: "+15125550100",
      public_key: "pk_test",
    }),
  );
  db.rows("memberships").push(
    db.insertRow("memberships", { org_id: ORG_ID, user_id: OWNER, role: "owner", phone: "+15125550001", email: "owner@rivera.test", on_call: true }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a first text that asks not to be texted (B-1)", () => {
  it("still becomes an urgent lead, the team is told, and no text goes back to them", async () => {
    const { reply } = await text("Furnace is out, no heat. Please don't text, call me asap");
    await drain();

    expect(optedOut()).toBe(true);
    expect(leads()).toHaveLength(1);
    expect(leads()[0]).toMatchObject({ phone: CUSTOMER, urgency: "emergency", automation: "stopped", source: "sms" });
    expect(customerTexts()).toHaveLength(0);
    expect(staffTexts().some((b) => /asked not to be texted: "Furnace is out/.test(b) && /Call them instead/.test(b))).toBe(true);
    expect(reply).toBe("Rivera Heating & Air: you've been unsubscribed and won't get any more texts from us. To reach us, call (512) 555-0100.");
  });
});

describe("messages about the job are not opt-outs (B-1)", () => {
  it.each(["Can you stop sending the tech tomorrow, I'll be out", "Do not contact my tenant, call me instead"])("%s", async (body) => {
    await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "AC noise", source: "web_form", smsConsent: true });
    await drain();
    await text(body);
    await drain();
    expect(optedOut()).toBe(false);
    expect(leads()).toHaveLength(1);
    expect(staffTexts().some((b) => b.includes("replied:") && b.includes(body.slice(0, 20)))).toBe(true);
  });

  it("parseOptOut keeps real opt-outs and ignores job talk", () => {
    for (const s of ["STOP", "stop texting me", "Please stop sending me texts", "don't text me", "dont message me again", "remove me from your list", "unsubscribe", "Stop contacting me"]) {
      expect(parseOptOut(s), s).toBe("stop");
    }
    for (const s of ["stop sending the tech", "do not contact my tenant", "the furnace won't stop making noise", "can you text my husband instead"]) {
      expect(parseOptOut(s), s).toBeNull();
    }
    expect(isBareStopKeyword(" Cancel. ")).toBe(true);
    expect(isBareStopKeyword("cancel my visit")).toBe(false);
  });
});

describe("a bare keyword (B-1)", () => {
  it("'CANCEL' from a booked customer with a visit coming up opts them out and tells the team", async () => {
    const { lead } = await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "Tune-up", source: "web_form", smsConsent: true });
    await drain();
    db.rows("leads")[0].status = "booked";
    db.rows("appointments").push(
      db.insertRow("appointments", {
        org_id: ORG_ID,
        lead_id: lead.id,
        starts_at: new Date(WED_10AM.getTime() + 24 * 3600_000).toISOString(),
        ends_at: new Date(WED_10AM.getTime() + 26 * 3600_000).toISOString(),
        status: "scheduled",
      }),
    );
    const before = staffTexts().length;
    const { reply } = await text("CANCEL");
    await drain();
    expect(optedOut()).toBe(true);
    expect(reply).toBeNull(); // Twilio answers the standard keywords itself
    expect(leads()).toHaveLength(1); // not turned into a new enquiry
    expect(staffTexts().slice(before).some((b) => b.includes('asked not to be texted: "CANCEL"'))).toBe(true);
  });

  it("'STOP' from someone with nothing open just opts them out, quietly", async () => {
    const { reply } = await text("STOP", "+15125550777");
    await drain();
    expect(optedOut("+15125550777")).toBe(true);
    expect(reply).toBeNull();
    expect(leads()).toHaveLength(0);
    expect(staffTexts()).toHaveLength(0);
  });

  it("'stop texting me' on an open lead stops texts and tells the team", async () => {
    await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "AC noise", source: "web_form", smsConsent: true });
    await drain();
    const before = staffTexts().length;
    await text("stop texting me");
    await drain();
    expect(optedOut()).toBe(true);
    expect(leads()[0].automation).toBe("stopped");
    expect(staffTexts().slice(before).some((b) => b.includes("asked not to be texted"))).toBe(true);
  });
});

describe("HELP and INFO (FIX-LIST A-4)", () => {
  it("don't create a junk lead, and ENQOR doesn't reply on top of Twilio's help message", async () => {
    for (const body of ["HELP", "info", " Help. "]) {
      const { reply } = await text(body, "+15125550888");
      expect(reply).toBeNull();
    }
    await drain();
    expect(leads()).toHaveLength(0);
    expect(staffTexts()).toHaveLength(0);
  });

  it("stay on the customer's lead if they have one", async () => {
    const { lead } = await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "AC noise", source: "web_form", smsConsent: true });
    await text("HELP");
    expect(leads()).toHaveLength(1);
    expect(db.rows("lead_events").some((e) => e.lead_id === lead.id && e.type === "asked_for_help")).toBe(true);
  });

  it("'help, no heat' is a real enquiry, not the keyword", async () => {
    await text("help, no heat in the house");
    expect(leads()).toHaveLength(1);
  });
});

describe("an incoming text is never lost (FIX-LIST B-6)", () => {
  it("a failure part way through is finished by Twilio's retry of the same message", async () => {
    const o = await org();
    const realFrom = db.from.bind(db);
    let fail = true;
    db.from = ((t: string) => {
      if (t === "customers" && fail) {
        fail = false;
        throw new Error("db blip");
      }
      return realFrom(t);
    }) as typeof db.from;
    const msg = { from: CUSTOMER, to: "+15125550199", body: "AC is blowing warm air", sid: "SM-retry" };
    await expect(handleInboundSms(o, msg)).rejects.toThrow("db blip");
    expect(leads()).toHaveLength(0);
    await handleInboundSms(o, msg); // Twilio's retry
    expect(leads()).toHaveLength(1);
    expect(db.rows("messages").filter((m) => m.provider_id === "SM-retry")).toEqual([expect.objectContaining({ lead_id: leads()[0].id })]);
    await handleInboundSms(o, msg); // a later duplicate changes nothing
    expect(leads()).toHaveLength(1);
  });
});

describe("START resubscribes (FIX-LIST B-3)", () => {
  it("after STOP then START, a missed call gets its text-back again", async () => {
    const { recordMissedCall } = await import("@/lib/workflows/engine");
    const o = await org();
    await recordMissedCall(o, { callSid: "CA1", from: CUSTOMER, to: "+15125550199", dialStatus: "no-answer" });
    await drain();
    await text("STOP");
    await text("START");
    expect(optedOut()).toBe(false);
    expect(leads()[0].automation).toBe("paused");
    vi.setSystemTime(new Date(WED_10AM.getTime() + 3 * 3600_000)); // past the 2-hour text-back window
    await recordMissedCall(o, { callSid: "CA2", from: CUSTOMER, to: "+15125550199", dialStatus: "no-answer" });
    await drain();
    expect(customerTexts().filter((m) => /Sorry we missed your call/.test(m.body) && m.status !== "skipped")).toHaveLength(2);
  });
});

describe("replies from booked customers (FIX-LIST B-4)", () => {
  async function bookedLead(bookedDaysAgo: number) {
    const { lead } = await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "Tune-up", source: "web_form", smsConsent: true });
    await drain();
    Object.assign(db.rows("leads")[0], { status: "booked", booked_at: new Date(Date.now() - bookedDaysAgo * 86_400_000).toISOString() });
    return lead;
  }

  it("'Can we move it to Thursday?' joins the booked job and the team is told", async () => {
    const lead = await bookedLead(2);
    const before = customerTexts().length;
    await text("Can we move it to Thursday?");
    await drain();
    expect(leads()).toHaveLength(1);
    expect(db.rows("messages").find((m) => m.body === "Can we move it to Thursday?")?.lead_id).toBe(lead.id);
    expect(staffTexts().some((b) => b.includes('replied: "Can we move it to Thursday?"'))).toBe(true);
    expect(customerTexts().length).toBe(before); // no "thanks for contacting us"
  });

  it("a message months after an old booking is a new enquiry", async () => {
    await bookedLead(90);
    await text("Furnace making a loud noise");
    expect(leads()).toHaveLength(2);
  });

  it("a message after a lost lead is a new enquiry", async () => {
    await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "Quote", source: "web_form" });
    db.rows("leads")[0].status = "lost";
    await text("Actually, can you come out after all?");
    expect(leads()).toHaveLength(2);
  });
});

describe("simultaneous requests from one person (FIX-LIST B-7)", () => {
  it("a double-submitted form makes one lead and one acknowledgement", async () => {
    const o = await org();
    const input = { name: "Jane", phone: "(512) 555-0142", message: "No heat", source: "web_form" as const, smsConsent: true };
    const [a, b] = await Promise.all([captureEnquiry(o, input), captureEnquiry(o, input)]);
    await drain();
    expect(leads()).toHaveLength(1);
    expect(a.lead.id).toBe(b.lead.id);
    expect([a.isNew, b.isNew].sort()).toEqual([false, true]);
    expect(customerTexts()).toHaveLength(1);
  });

  it("two calls seconds apart make one lead", async () => {
    const { recordMissedCall } = await import("@/lib/workflows/engine");
    const o = await org();
    await Promise.all([
      recordMissedCall(o, { callSid: "CA-a", from: CUSTOMER, to: "+15125550199", dialStatus: "no-answer" }),
      recordMissedCall(o, { callSid: "CA-b", from: CUSTOMER, to: "+15125550199", dialStatus: "no-answer" }),
    ]);
    await drain();
    expect(leads()).toHaveLength(1);
    expect(customerTexts()).toHaveLength(1);
  });

  it("without the lock the race is real (guards the test itself)", async () => {
    db.rpc = (async () => ({ data: null, error: { message: "no locks" } })) as unknown as typeof db.rpc;
    const o = await org();
    const input = { name: "Jane", phone: "(512) 555-0142", message: "No heat", source: "web_form" as const };
    await Promise.all([captureEnquiry(o, input), captureEnquiry(o, input)]);
    expect(leads().length).toBe(2);
  });
});
