/**
 * End-to-end workflow tests: real engine + runner code against an in-memory DB.
 * Covers the MVP "definition of done" scenario plus failure and compliance cases.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("@/lib/integrations/sms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integrations/sms")>();
  return { ...actual, sendSms: vi.fn(actual.sendSms) };
});

import { sendSms, ProviderError } from "@/lib/integrations/sms";
import {
  acceptQuote,
  captureEnquiry,
  changeStatus,
  declineQuote,
  deleteDraftQuote,
  saveQuote,
  assignLead,
  claimLead,
  completeTask,
  createTask,
  handleInboundEmail,
  handleInboundSms,
  rescheduleTask,
  rescheduleAppointment,
  scheduleAppointment,
  setAppointmentStatus,
  loadLead,
  loadOrg,
  logContactAttempt,
  recordMissedCall,
  sendManualSms,
} from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { sendWeeklySummaries, summaryWeek } from "@/lib/workflows/summary";
import type { Appointment, Lead, Quote, Task } from "@/lib/types";

const ORG_ID = "org-1";
const OWNER = "user-owner";
const TECH = "user-tech";
const CUSTOMER = "+15125550142";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 America/Chicago

function setNow(d: Date) {
  vi.setSystemTime(d);
}
function advance(minutes: number) {
  vi.setSystemTime(new Date(Date.now() + minutes * 60_000));
}
const org = () => loadOrg(ORG_ID);
const lead = async (id: string) => (await loadLead(id)) as Lead;
const customerSms = (leadId: string) =>
  db.rows("messages").filter((m) => m.lead_id === leadId && m.audience === "customer" && m.direction === "outbound" && m.channel === "sms");
const staffMsgs = (leadId: string) => db.rows("messages").filter((m) => m.lead_id === leadId && m.audience === "staff");
const events = (leadId: string) => db.rows("lead_events").filter((e) => e.lead_id === leadId).map((e) => e.type);
const jobs = (leadId: string) => db.rows("jobs").filter((j) => j.lead_id === leadId);

async function drain() {
  // Run until nothing is due (jobs can enqueue immediate jobs).
  for (let i = 0; i < 10; i++) {
    const r = await runDueJobs(50);
    if (!r.processed) break;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setNow(WED_10AM);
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
    db.insertRow("memberships", { org_id: ORG_ID, user_id: TECH, role: "staff", phone: "+15125550002", email: null, notify_email: false }),
  );
  vi.mocked(sendSms).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

async function webEnquiry(over: Partial<Parameters<typeof captureEnquiry>[1]> = {}) {
  return captureEnquiry(await org(), {
    name: "Jane Doe",
    phone: "(512) 555-0142",
    email: "jane@example.com",
    message: "Need a quote for a new furnace",
    source: "web_form",
    smsConsent: true,
    consentText: "I agree to receive texts",
    ...over,
  });
}

describe("new enquiry", () => {
  it("acknowledges the customer and alerts staff within one run", async () => {
    const { lead: l, isNew } = await webEnquiry();
    expect(isNew).toBe(true);
    expect(l.phone).toBe(CUSTOMER);
    expect(l.service_type).toBe("replacement");
    await drain();

    const sms = customerSms(l.id);
    expect(sms).toHaveLength(1);
    expect(sms[0].body).toContain("Hi Jane, thanks for contacting Rivera Heating & Air");
    expect(sms[0].body).toContain("Reply STOP");
    expect(db.rows("messages").some((m) => m.lead_id === l.id && m.channel === "email" && m.audience === "customer")).toBe(true);
    // Owner gets SMS + email, tech gets SMS only.
    expect(staffMsgs(l.id)).toHaveLength(3);
    expect(staffMsgs(l.id)[0].body).toContain("New enquiry: Jane Doe (Replacement quote)");
    expect((await lead(l.id)).first_response_at).not.toBeNull();
  });

  it("does not text without SMS consent (email only)", async () => {
    const { lead: l } = await webEnquiry({ smsConsent: false });
    await drain();
    expect(customerSms(l.id)).toHaveLength(0);
    expect(db.rows("messages").filter((m) => m.lead_id === l.id && m.channel === "email" && m.audience === "customer")).toHaveLength(1);
    // the follow-up text is skipped later for lack of consent
    advance(24 * 60 + 1);
    await drain();
    expect(customerSms(l.id)).toHaveLength(0);
    expect(jobs(l.id).find((j) => j.payload.purpose === "followup")?.result).toBe("no SMS consent on record");
  });

  it("merges a repeat enquiry into the open lead instead of duplicating", async () => {
    const { lead: a } = await webEnquiry();
    await drain();
    const { lead: b, isNew } = await webEnquiry({ message: "Any update?" });
    expect(isNew).toBe(false);
    expect(b.id).toBe(a.id);
    expect(db.rows("leads")).toHaveLength(1);
    expect(events(a.id)).toContain("duplicate_enquiry");
    await drain();
    expect(customerSms(a.id)).toHaveLength(1); // no second acknowledgement
  });

  it("flags emergencies and uses the urgent reply", async () => {
    const { lead: l } = await webEnquiry({ message: "No heat and we smell gas" });
    expect(l.urgency).toBe("emergency");
    await drain();
    expect(customerSms(l.id)[0].body).toContain("call 911 or your gas utility");
  });

  it("after hours, urgent alerts go only to on-call staff and the reply says when we open", async () => {
    setNow(new Date("2026-12-03T03:00:00Z")); // Wed 21:00
    const { lead: l } = await webEnquiry({ message: "AC not cooling at all", serviceType: "no_cool" });
    await drain();
    const staff = staffMsgs(l.id);
    expect(staff.every((m) => m.to_addr === "+15125550001" || m.to_addr === "owner@rivera.test")).toBe(true);

    const { lead: n } = await webEnquiry({ phone: "5125550777", email: "bob@example.com", message: "Tune-up please", name: "Bob" });
    await drain();
    expect(customerSms(n.id)[0].body).toContain("will call you tomorrow at 8:00 AM");
  });
});

describe("customers", () => {
  it("links every enquiry to a customer record", async () => {
    const { lead: l } = await webEnquiry({ address: "12 Oak St" });
    const c = db.rows("customers");
    expect(c).toHaveLength(1);
    expect(l.customer_id).toBe(c[0]!.id);
    expect(c[0]).toMatchObject({ name: "Jane Doe", phone: "+15125550142", email: "jane@example.com", address: "12 Oak St" });
  });

  it("a returning customer gets a new lead but the same customer record", async () => {
    const { lead: first } = await webEnquiry();
    await drain();
    await changeStatus(await org(), await lead(first.id), "booked", OWNER, { jobValue: 450 });
    // Months later they write in from a different email but the same phone.
    const { lead: second, isNew } = await webEnquiry({ email: "jane.d@work.example", message: "AC is making a noise" });
    expect(isNew).toBe(true);
    expect(second.id).not.toBe(first.id);
    expect(second.customer_id).toBe(first.customer_id);
    expect(db.rows("customers")).toHaveLength(1);
  });

  it("matches on email when the phone is new, and fills in missing details", async () => {
    const { lead: a } = await webEnquiry({ phone: null, name: null });
    await drain();
    await changeStatus(await org(), await lead(a.id), "lost", OWNER, { lostReason: "timing" });
    const { lead: b } = await webEnquiry({ phone: "(512) 555-0199" });
    expect(b.customer_id).toBe(a.customer_id);
    expect(db.rows("customers")[0]).toMatchObject({ name: "Jane Doe", phone: "+15125550199" });
  });

  it("different people get different customer records", async () => {
    await webEnquiry();
    await webEnquiry({ name: "Sam Lee", phone: "(512) 555-0111", email: "sam@example.com" });
    expect(db.rows("customers")).toHaveLength(2);
  });
});

describe("assignment", () => {
  const toPhone = (leadId: string, phone: string) => staffMsgs(leadId).filter((m) => m.to_addr === phone);

  it("assigning a teammate alerts them, and later reminders go only to them", async () => {
    const { lead: l } = await webEnquiry();
    await drain(); // new-lead alert goes to everyone (nobody assigned yet)
    await assignLead(await lead(l.id), TECH, OWNER);
    expect((await lead(l.id)).assigned_to).toBe(TECH);
    expect(events(l.id)).toContain("assigned");
    await drain();
    expect(toPhone(l.id, "+15125550002").at(-1)!.body).toContain("assigned you Jane Doe");
    const ownerBefore = toPhone(l.id, "+15125550001").length;
    advance(16); // past the 15-minute target
    await drain();
    expect(toPhone(l.id, "+15125550002").at(-1)!.body).toContain("Not contacted yet");
    expect(toPhone(l.id, "+15125550001")).toHaveLength(ownerBefore); // owner not pinged for the reminder
  });

  it("assigning yourself sends no alert and keeps the response clock running", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const before = staffMsgs(l.id).length;
    await assignLead(await lead(l.id), OWNER, OWNER);
    await drain();
    expect(staffMsgs(l.id)).toHaveLength(before);
    expect((await lead(l.id)).handed_off_at).toBeNull();
  });

  it("can't assign someone outside the team", async () => {
    const { lead: l } = await webEnquiry();
    await expect(assignLead(await lead(l.id), "stranger", OWNER)).rejects.toThrow();
  });

  it("automatic assignment shares new leads evenly across the rotation", async () => {
    db.rows("organizations")[0]!.settings = { assignment: { mode: "balanced" } };
    const a = (await webEnquiry({ phone: "(512) 555-0101", email: "a@example.com" })).lead;
    const b = (await webEnquiry({ phone: "(512) 555-0102", email: "b@example.com" })).lead;
    const c = (await webEnquiry({ phone: "(512) 555-0103", email: "c@example.com" })).lead;
    // First two go to different people; with one each, the third goes to whoever was assigned longest ago.
    expect(new Set([a.assigned_to, b.assigned_to])).toEqual(new Set([OWNER, TECH]));
    expect(c.assigned_to).toBe(a.assigned_to);
  });

  it("teammates out of the rotation don't get automatic leads", async () => {
    db.rows("organizations")[0]!.settings = { assignment: { mode: "balanced" } };
    db.rows("memberships").find((m) => m.user_id === OWNER)!.in_rotation = false;
    const a = (await webEnquiry({ phone: "(512) 555-0101", email: "a@example.com" })).lead;
    const b = (await webEnquiry({ phone: "(512) 555-0102", email: "b@example.com" })).lead;
    expect([a.assigned_to, b.assigned_to]).toEqual([TECH, TECH]);
  });

  it("after hours, urgent leads go to the on-call teammate", async () => {
    db.rows("organizations")[0]!.settings = { assignment: { mode: "balanced" } };
    setNow(new Date("2026-12-03T04:00:00Z")); // Wed 10 PM Chicago
    const { lead: l } = await webEnquiry({ message: "No heat at all" });
    expect(l.assigned_to).toBe(OWNER); // owner is on call
  });

  it("assignment is off by default", async () => {
    const { lead: l } = await webEnquiry();
    expect(l.assigned_to).toBeNull();
  });
});

describe("follow-up tasks", () => {
  const toPhone = (leadId: string, phone: string) => staffMsgs(leadId).filter((m) => m.to_addr === phone);
  const task = (id: string) => db.rows("tasks").find((t) => t.id === id) as Task;
  const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);

  it("reminds the lead's assignee when a follow-up falls due, and only then", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await claimLead(await lead(l.id), TECH);
    const t = await createTask(await lead(l.id), { kind: "call_back", dueAt: inMinutes(120), note: "after school pickup" }, OWNER);
    expect(t.assigned_to).toBe(TECH); // defaults to the lead's assignee
    expect(events(l.id)).toContain("task_added");
    const before = toPhone(l.id, "+15125550002").length;
    advance(60);
    await drain();
    expect(toPhone(l.id, "+15125550002")).toHaveLength(before); // not due yet
    advance(61);
    await drain();
    expect(toPhone(l.id, "+15125550002").at(-1)!.body).toContain("Follow-up due: Call back: after school pickup with Jane Doe");
    expect(toPhone(l.id, "+15125550001").some((m) => m.body.includes("Follow-up due"))).toBe(false);
  });

  it("no reminder for a follow-up already done", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const t = await createTask(await lead(l.id), { kind: "check_in", dueAt: inMinutes(30) }, OWNER);
    await completeTask(task(t.id), OWNER);
    advance(31);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.includes("Follow-up due"))).toBe(false);
    expect(task(t.id).outcome).toBe("done");
  });

  it("rescheduling moves the reminder", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const t = await createTask(await lead(l.id), { kind: "call_back", dueAt: inMinutes(30) }, OWNER);
    await rescheduleTask(task(t.id), inMinutes(24 * 60), OWNER);
    advance(31);
    await drain();
    expect(staffMsgs(l.id).filter((m) => m.body.includes("Follow-up due"))).toHaveLength(0);
    advance(24 * 60);
    await drain();
    expect(staffMsgs(l.id).filter((m) => m.body.includes("Follow-up due")).length).toBeGreaterThan(0);
  });

  it("booking the job closes open follow-ups", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const t = await createTask(await lead(l.id), { kind: "send_quote", dueAt: inMinutes(60) }, OWNER);
    await changeStatus(await org(), await lead(l.id), "booked", OWNER, { jobValue: 900 });
    expect(task(t.id).outcome).toBe("cancelled");
    advance(61);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.includes("Follow-up due"))).toBe(false);
  });
});

describe("appointments", () => {
  const TECH_PHONE = "+15125550002";
  const appt = (id: string) => db.rows("appointments").find((a) => a.id === id) as Appointment;
  // Fri Dec 4 2026, 8–10 AM America/Chicago (the test org's zone); "now" is Wed 10 AM.
  const FRI_8 = new Date("2026-12-04T14:00:00Z");
  const FRI_10 = new Date("2026-12-04T16:00:00Z");
  const visitTexts = (leadId: string) => customerSms(leadId).filter((m) => m.body.includes("booked with") || m.body.includes("a reminder from"));

  it("alerts the technician and confirms with the customer, then reminds them the day before", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const a = await scheduleAppointment(await lead(l.id), { kind: "install", startsAt: FRI_8, endsAt: FRI_10, technicianId: TECH, notifyCustomer: true }, OWNER);
    expect(a.notify_customer).toBe(true);
    expect(a.customer_id).toBeTruthy();
    expect(events(l.id)).toContain("appointment_booked");
    expect((await lead(l.id)).status).toBe("contacted"); // a booked visit stops the response clock
    await drain();
    const tech = staffMsgs(l.id).filter((m) => m.to_addr === TECH_PHONE).at(-1)!;
    expect(tech.body).toContain("New visit for you: Installation at Jane Doe, Fri, Dec 4, 8\u201310 AM");
    expect(visitTexts(l.id)).toHaveLength(1);
    expect(visitTexts(l.id)[0].body).toContain("you're booked with");
    advance(22 * 60); // Thu 8 AM: the day-before reminder
    await drain();
    expect(visitTexts(l.id)).toHaveLength(2);
    expect(visitTexts(l.id)[1].body).toContain("we'll see you Fri, Dec 4, 8\u201310 AM");
  });

  it("booking the job keeps the visit texts; losing the lead cancels the visit", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const a = await scheduleAppointment(await lead(l.id), { kind: "service", startsAt: FRI_8, endsAt: FRI_10, notifyCustomer: true }, OWNER);
    await changeStatus(await org(), await lead(l.id), "booked", OWNER, { jobValue: 400 });
    await drain();
    expect(visitTexts(l.id)).toHaveLength(1); // confirmation still went out
    await changeStatus(await org(), await lead(l.id), "lost", OWNER, { lostReason: "price" });
    expect(appt(a.id).status).toBe("cancelled");
    advance(22 * 60);
    await drain();
    expect(visitTexts(l.id)).toHaveLength(1); // no reminder for a cancelled visit
  });

  it("moving a visit re-confirms and only reminds about the new time", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const a = await scheduleAppointment(await lead(l.id), { kind: "estimate", startsAt: FRI_8, endsAt: FRI_10, notifyCustomer: true }, OWNER);
    await drain();
    const SAT_8 = new Date("2026-12-05T14:00:00Z");
    const SAT_10 = new Date("2026-12-05T16:00:00Z");
    await rescheduleAppointment(appt(a.id), SAT_8, SAT_10, OWNER);
    await drain();
    expect(visitTexts(l.id).at(-1)!.body).toContain("Sat, Dec 5");
    advance(22 * 60); // old reminder time: stale, skipped
    await drain();
    expect(visitTexts(l.id).filter((m) => m.body.includes("a reminder from"))).toHaveLength(0);
    advance(24 * 60);
    await drain();
    const reminders = visitTexts(l.id).filter((m) => m.body.includes("a reminder from"));
    expect(reminders).toHaveLength(1);
    expect(reminders[0].body).toContain("Sat, Dec 5");
  });

  it("no customer texts without SMS consent, and none after the visit is cancelled", async () => {
    const { lead: l } = await webEnquiry({ smsConsent: false, consentText: null });
    await drain();
    const a = await scheduleAppointment(await lead(l.id), { kind: "service", startsAt: FRI_8, endsAt: FRI_10, notifyCustomer: true }, OWNER);
    expect(a.notify_customer).toBe(false);
    const { lead: l2 } = await webEnquiry({ phone: "(512) 555-0199", email: "sam@example.com", name: "Sam Lee" });
    await drain();
    const b = await scheduleAppointment(await lead(l2.id), { kind: "service", startsAt: FRI_8, endsAt: FRI_10, notifyCustomer: true }, OWNER);
    await setAppointmentStatus(appt(b.id), "cancelled", OWNER);
    advance(24 * 60);
    await drain();
    expect(visitTexts(l.id)).toHaveLength(0);
    expect(visitTexts(l2.id)).toHaveLength(0);
  });

  it("a same-day visit gets the confirmation only, no reminder", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    // Wed 4-6 PM Chicago, booked at Wed 10 AM.
    await scheduleAppointment(await lead(l.id), { kind: "service", startsAt: new Date("2026-12-02T22:00:00Z"), endsAt: new Date("2026-12-03T00:00:00Z"), notifyCustomer: true }, OWNER);
    expect(jobs(l.id).filter((j) => j.payload?.template === "appt_reminder_sms")).toHaveLength(0);
    await drain();
    expect(visitTexts(l.id)).toHaveLength(1);
  });

  it("rejects a window that ends before it starts", async () => {
    const { lead: l } = await webEnquiry();
    await expect(scheduleAppointment(await lead(l.id), { kind: "service", startsAt: FRI_10, endsAt: FRI_8 }, OWNER)).rejects.toThrow();
  });
});

describe("response-time alerts and handoff", () => {
  it("alerts staff when nobody responds, then escalates to the owner", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const before = staffMsgs(l.id).length;
    advance(16);
    await drain();
    const unanswered = staffMsgs(l.id).slice(before);
    expect(unanswered.some((m) => m.body.startsWith("Not contacted yet"))).toBe(true);
    advance(31);
    await drain();
    const esc = staffMsgs(l.id).filter((m) => m.body.startsWith("ESCALATION"));
    expect(esc.length).toBeGreaterThan(0);
    expect(esc.every((m) => m.to_addr === "+15125550001" || m.to_addr === "owner@rivera.test")).toBe(true);
    expect(db.rows("alerts").some((a) => a.kind === "sla_escalation")).toBe(true);
  });

  it("stops all automation once a person takes over", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await claimLead(await lead(l.id), TECH);
    const after = await lead(l.id);
    expect(after.assigned_to).toBe(TECH);
    expect(after.automation).toBe("paused");
    advance(25 * 60);
    await drain();
    expect(customerSms(l.id)).toHaveLength(1); // only the original acknowledgement
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("Not contacted yet"))).toBe(false);
  });

  it("sends the 24h follow-up only if nobody has engaged", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    advance(24 * 60 + 1); // Thu 10:01
    await drain();
    const sms = customerSms(l.id);
    expect(sms).toHaveLength(2);
    expect(sms[1].body).toContain("following up on your request");
  });

  it("holds follow-ups during quiet hours", async () => {
    setNow(new Date("2026-12-03T02:30:00Z")); // Wed 20:30, inside quiet hours
    const { lead: l } = await webEnquiry({ message: "Tune-up" });
    await drain();
    expect(customerSms(l.id)).toHaveLength(1); // instant reply is allowed
    advance(24 * 60 + 1); // Thu 20:31 -> follow-up due, but quiet
    await drain();
    const f = jobs(l.id).find((j) => j.payload.purpose === "followup")!;
    expect(f.status).toBe("pending");
    expect(f.result).toBe("held for quiet hours");
    expect(f.run_at).toBe("2026-12-04T14:00:00.000Z"); // Fri 08:00
  });
});

describe("escalation ladder and on-call schedule", () => {
  const OWNER_PHONE = "+15125550001";
  const TECH_PHONE = "+15125550002";
  const to = (leadId: string, phone: string) => staffMsgs(leadId).filter((m) => m.to_addr === phone).map((m) => m.body);
  const setSettings = (s: Record<string, unknown>) => {
    db.rows("organizations")[0].settings = s;
  };

  it("walks a custom ladder: team at the target, on-call 10 min later, then a named person", async () => {
    setSettings({
      escalation: {
        steps: [
          { afterMinutes: 0, to: "assignee" },
          { afterMinutes: 10, to: "on_call" },
          { afterMinutes: 40, to: `person:${TECH}` },
        ],
      },
    });
    const { lead: l } = await webEnquiry();
    await drain();
    advance(16);
    await drain();
    expect(to(l.id, TECH_PHONE).some((b) => b.startsWith("Not contacted yet"))).toBe(true); // unassigned → whole team
    advance(10);
    await drain();
    expect(to(l.id, OWNER_PHONE).some((b) => b.startsWith("ESCALATION"))).toBe(true); // owner is on call
    expect(to(l.id, TECH_PHONE).some((b) => b.startsWith("ESCALATION"))).toBe(false);
    advance(30);
    await drain();
    expect(to(l.id, TECH_PHONE).some((b) => b.startsWith("ESCALATION"))).toBe(true);
    expect(events(l.id).filter((e) => e === "sla_escalated")).toHaveLength(2);
  });

  it("stops climbing once someone reaches them", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    advance(16);
    await drain();
    await logContactAttempt(await lead(l.id), TECH, "reached");
    advance(31);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("ESCALATION"))).toBe(false);
  });

  it("the weekly schedule decides who's on call after hours", async () => {
    // Tech is on call Wednesday nights; the owner's own on-call switch no longer applies.
    setSettings({ onCall: { useSchedule: true, days: { wed: TECH } } });
    setNow(new Date("2026-12-03T03:00:00Z")); // Wed 9 PM Chicago
    const { lead: l } = await webEnquiry({ message: "No heat at all, baby at home" });
    await drain();
    expect(to(l.id, TECH_PHONE).some((b) => b.startsWith("New URGENT enquiry"))).toBe(true);
    expect(to(l.id, OWNER_PHONE).some((b) => b.startsWith("New URGENT enquiry"))).toBe(false);
  });

  it("a reply nobody answers climbs the same ladder", async () => {
    setSettings({ escalation: { replies: { enabled: true, minutes: 20 } } });
    const { lead: l } = await webEnquiry();
    await drain();
    await logContactAttempt(await lead(l.id), TECH, "reached"); // contacted, so the new-lead clock is done
    advance(60);
    const o = await org();
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "Can you do Thursday instead?", sid: "SMR1" });
    await drain();
    advance(21);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("No answer yet: Jane Doe replied 21 min ago"))).toBe(true);
    expect(events(l.id)).toContain("reply_unanswered");
  });

  it("no reply escalation once someone answers", async () => {
    setSettings({ escalation: { replies: { enabled: true, minutes: 20 } } });
    const { lead: l } = await webEnquiry();
    await drain();
    const o = await org();
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "Can you do Thursday instead?", sid: "SMR2" });
    await drain();
    advance(5);
    await sendManualSms(o, await lead(l.id), OWNER, "Thursday works, see you then");
    advance(20);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("No answer yet"))).toBe(false);
  });
});

describe("replies and follow-up sequences", () => {
  const emailFrom = "Jane Doe <Jane@Example.com>";

  it("an urgent reply flags the lead urgent, puts it on the 10-minute clock and says URGENT", async () => {
    const { lead: l } = await webEnquiry(); // "Need a quote for a new furnace": not urgent
    await drain();
    expect((await lead(l.id)).urgency).not.toBe("emergency");
    const o = await org();
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "Update: now there's no heat at all and a baby at home", sid: "SMU1" });
    const after = await lead(l.id);
    expect(after.urgency).toBe("emergency");
    expect(events(l.id)).toContain("flagged_urgent");
    const sla = jobs(l.id).filter((j) => j.kind === "sla_check" && j.status === "pending");
    expect(sla).toHaveLength(1);
    expect(new Date(sla[0].run_at).getTime() - Date.now()).toBe(10 * 60_000);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("URGENT Jane Doe replied"))).toBe(true);
  });

  it("a normal reply doesn't change urgency", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const o = await org();
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "Tuesday afternoon works", sid: "SMU2" });
    expect((await lead(l.id)).urgency).not.toBe("emergency");
    expect(events(l.id)).not.toContain("flagged_urgent");
  });

  it("an emailed reply threads onto the lead, without the quoted history, and pauses follow-ups", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const o = await org();
    const r = await handleInboundEmail(o, {
      from: emailFrom,
      subject: "Re: We've received your request",
      text: "Thursday morning is good for us.\n\nOn Tue, Dec 1, 2026 at 9:00 AM Rivera Heating wrote:\n> Thanks for contacting us",
      messageId: "<m1@mail>",
    });
    expect(r.lead!.id).toBe(l.id);
    const inbound = db.rows("messages").filter((m) => m.lead_id === l.id && m.direction === "inbound" && m.channel === "email");
    expect(inbound).toHaveLength(1);
    expect(inbound[0].body).toBe("Thursday morning is good for us.");
    expect((await lead(l.id)).automation).toBe("paused");
    expect(jobs(l.id).filter((j) => j.payload?.purpose === "followup" && j.status === "pending")).toHaveLength(0);
    // provider retries the same webhook
    const dup = await handleInboundEmail(o, { from: emailFrom, subject: "Re", text: "Thursday morning is good for us.", messageId: "<m1@mail>" });
    expect(dup.duplicate).toBe(true);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.includes("replied: \"Thursday morning is good for us."))).toBe(true);
  });

  it("an email from someone new becomes an email enquiry", async () => {
    const o = await org();
    const r = await handleInboundEmail(o, { from: "Sam Lee <sam@example.com>", subject: "AC quote", text: "Can you quote a new AC?", messageId: "<m2@mail>" });
    expect(r.lead!.source).toBe("email");
    expect(r.lead!.email).toBe("sam@example.com");
    expect(r.lead!.name).toBe("Sam Lee");
  });

  it("runs every step of an edited sequence, by text and email", async () => {
    db.rows("organizations")[0].settings = {
      templates: {
        seq_newLead_1_sms: "Step one for {{first_name}}. Reply STOP to opt out.",
        seq_newLead_2_email_subject: "Still need help, {{first_name}}?",
        seq_newLead_2_email_body: "Step two by email.",
      },
      sequences: {
        newLead: {
          enabled: true,
          steps: [
            { afterHours: 4, channel: "sms", template: "seq_newLead_1_sms" },
            { afterHours: 48, channel: "email", template: "seq_newLead_2_email" },
          ],
        },
      },
    };
    const { lead: l } = await webEnquiry();
    await drain();
    advance(4 * 60 + 1);
    await drain();
    expect(customerSms(l.id).some((m) => m.body.startsWith("Step one for Jane"))).toBe(true);
    advance(44 * 60);
    await drain();
    const mails = db.rows("messages").filter((m) => m.lead_id === l.id && m.channel === "email" && m.direction === "outbound" && m.audience === "customer");
    expect(mails.some((m) => m.subject === "Still need help, Jane?" && m.body === "Step two by email.")).toBe(true);
  });
});

describe("missed-call recovery", () => {
  const callbacks = (leadId: string) => db.rows("tasks").filter((t) => t.lead_id === leadId && t.kind === "call_back") as Task[];
  const missed = async (sid: string) => {
    const o = await org();
    return (await recordMissedCall(o, { callSid: sid, from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" })).lead!;
  };

  it("every missed call gets one call-back task, linked to a customer", async () => {
    const l = await missed("CB1");
    advance(5);
    await missed("CB2"); // they try again: still one task
    const tasks = callbacks(l.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].source).toBe("missed_call");
    expect(tasks[0].note).toBe("Missed call");
    expect(tasks[0].call_id).toBeTruthy();
    expect((await lead(l.id)).customer_id).toBeTruthy();
  });

  it("the response clock does the chasing at first, so the task doesn't alert twice", async () => {
    const l = await missed("CB3");
    await drain();
    advance(16);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("Not contacted yet"))).toBe(true);
    expect(staffMsgs(l.id).some((m) => m.body.includes("Follow-up due"))).toBe(false);
  });

  it("no answer moves the call-back to 1 hour, then 3 hours, and reminds the caller", async () => {
    const l = await missed("CB4");
    await drain();
    await logContactAttempt(await lead(l.id), TECH, "no_answer");
    let t = callbacks(l.id)[0];
    expect(t.attempts).toBe(1);
    expect(t.assigned_to).toBe(TECH); // whoever tried owns the retry
    expect(new Date(t.due_at).getTime() - Date.now()).toBe(60 * 60_000);
    const call = db.rows("calls").find((c) => c.lead_id === l.id)!;
    expect(call.callback_attempts).toBe(1);
    expect(call.first_callback_at).toBeTruthy();
    expect(call.recovered_at).toBeNull();
    advance(61);
    await drain();
    const remind = staffMsgs(l.id).filter((m) => m.to_addr === "+15125550002" && m.body.includes("Follow-up due"));
    expect(remind.at(-1)!.body).toContain("(try 2, last: no answer)");
    await logContactAttempt(await lead(l.id), TECH, "voicemail");
    t = callbacks(l.id)[0];
    expect(t.attempts).toBe(2);
    expect(new Date(t.due_at).getTime() - Date.now()).toBe(3 * 60 * 60_000);
  });

  it("reaching them completes the call-back and marks the call recovered", async () => {
    const l = await missed("CB5");
    await drain();
    await logContactAttempt(await lead(l.id), TECH, "no_answer");
    advance(30);
    await logContactAttempt(await lead(l.id), OWNER, "reached");
    const t = callbacks(l.id)[0];
    expect(t.outcome).toBe("done");
    expect(t.attempts).toBe(2);
    const call = db.rows("calls").find((c) => c.lead_id === l.id)!;
    expect(call.recovered_at).toBeTruthy();
    expect(call.callback_attempts).toBe(2);
    advance(120);
    await drain();
    expect(staffMsgs(l.id).some((m) => m.body.includes("Follow-up due"))).toBe(false);
  });

  it("a missed call after hours is due when the business opens", async () => {
    setNow(new Date("2026-12-03T03:00:00Z")); // Wed 9 PM Chicago
    const l = await missed("CB6");
    const t = callbacks(l.id)[0];
    expect(new Date(t.due_at).toISOString()).toBe("2026-12-03T14:00:00.000Z"); // Thu 8 AM
  });
});

describe("missed calls", () => {
  it("creates a lead, texts back once, and alerts staff", async () => {
    const o = await org();
    const r = await recordMissedCall(o, { callSid: "CA1", from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" });
    expect(r.lead?.source).toBe("missed_call");
    // Twilio retries the same webhook
    const dup = await recordMissedCall(o, { callSid: "CA1", from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" });
    expect(dup.duplicate).toBe(true);
    // Customer calls again 10 minutes later
    advance(10);
    await recordMissedCall(o, { callSid: "CA2", from: CUSTOMER, to: o.sms_number!, dialStatus: "busy" });
    await drain();
    const id = r.lead!.id;
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("calls")).toHaveLength(2);
    expect(customerSms(id)).toHaveLength(1);
    expect(customerSms(id)[0].body).toContain("Sorry we missed your call");
    expect(staffMsgs(id).some((m) => m.body.startsWith("Missed call from (512) 555-0142"))).toBe(true);
  });

  it("while texting awaits A2P approval: no text to the caller, staff alerted by email", async () => {
    db.rows("organizations")[0].settings = { texting: { live: false } };
    const o = await org();
    const r = await recordMissedCall(o, { callSid: "CAP1", from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" });
    await drain();
    const id = r.lead!.id;
    expect(customerSms(id)).toHaveLength(0);
    expect(jobs(id).some((j) => j.result === "texting not approved yet (A2P pending)")).toBe(true);
    const staff = staffMsgs(id);
    expect(staff.some((m) => m.channel === "sms")).toBe(false);
    expect(staff.some((m) => m.channel === "email" && m.to_addr === "owner@rivera.test")).toBe(true);
    expect(vi.mocked(sendSms)).not.toHaveBeenCalled();
    await expect(sendManualSms(o, await lead(id), OWNER, "Hi")).rejects.toThrow(/approved/);
  });

  it("existing businesses default to texting on", async () => {
    const { resolveSettings } = await import("@/lib/settings");
    expect(resolveSettings({}).texting.live).toBe(true);
    expect(resolveSettings({ texting: { live: false } }).texting.live).toBe(false);
  });

  it("marks the call recovered when the caller texts back, and pauses automation", async () => {
    const o = await org();
    const { lead: l } = await recordMissedCall(o, { callSid: "CA9", from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" });
    await drain();
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "Yes my AC is broken, can you come today?", sid: "SM1" });
    await drain();
    const after = await lead(l!.id);
    expect(after.automation).toBe("paused");
    expect(db.rows("calls")[0].recovered_at).not.toBeNull();
    expect(staffMsgs(l!.id).some((m) => m.body.includes("replied: \"Yes my AC is broken"))).toBe(true);
    // duplicate inbound webhook is ignored
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "Yes my AC is broken, can you come today?", sid: "SM1" });
    expect(db.rows("messages").filter((m) => m.provider_id === "SM1")).toHaveLength(1);
  });
});

describe("gas and carbon monoxide", () => {
  const LINE = "Rivera Heating & Air: if you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility. We've alerted our team. Reply STOP to opt out.";
  const text = async (body: string, sid: string) => {
    const o = await org();
    return (await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body, sid })).reply;
  };
  const missed = async () => {
    const o = await org();
    const { lead: l } = await recordMissedCall(o, { callSid: "CAG", from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" });
    await drain();
    return l!.id;
  };

  it("a missed caller who texts back gets the safety line with default settings, and the team hears URGENT", async () => {
    const id = await missed();
    expect(await text("CO alarm is going off", "SMG1")).toBe(LINE);
    await drain();
    expect((await lead(id)).urgency).toBe("emergency");
    expect(events(id)).toContain("safety_line");
    expect(customerSms(id).map((m) => m.body)).toContain(LINE);
    expect(staffMsgs(id).some((m) => m.body.startsWith("URGENT"))).toBe(true);
  });

  it("flags it urgent even when the business's own urgent words don't cover it", async () => {
    const id = await missed();
    expect(await text("there's a rotten egg smell", "SMG2")).toBe(LINE);
    expect((await lead(id)).urgency).toBe("emergency");
  });

  it("someone texting for the first time gets the safety line instead of the usual reply, not both", async () => {
    expect(await text("I smell gas", "SMG3")).toBe(LINE);
    await drain();
    const id = db.rows("leads")[0].id as string;
    expect(customerSms(id).map((m) => m.body)).toEqual([LINE]);
    expect((await lead(id)).first_response_at).not.toBeNull();
  });

  it("sends it once a day, and stays quiet about anything else", async () => {
    await missed();
    expect(await text("My furnace is noisy", "SMG4")).toBeNull();
    expect(await text("gas leak", "SMG5")).toBe(LINE);
    expect(await text("still the gas smell", "SMG6")).toBeNull();
    advance(25 * 60);
    expect(await text("gas smell again", "SMG7")).toBe(LINE);
  });

  it("doesn't text before approval, during the emergency stop, or after STOP", async () => {
    await missed();
    db.rows("organizations")[0].settings = { texting: { live: false } };
    expect(await text("I smell gas", "SMG8")).toBeNull();
    db.rows("organizations")[0].settings = {};
    db.rows("organizations")[0].automation_paused = true;
    expect(await text("I smell gas", "SMG9")).toBeNull();
    db.rows("organizations")[0].automation_paused = false;
    await text("STOP", "SMG10");
    expect(await text("I smell gas", "SMG11")).toBeNull();
  });

  it("the web form's urgent text and email both carry the advice", async () => {
    const advice = "a carbon monoxide alarm is going off, leave the home now and call 911";
    const { lead: l } = await webEnquiry({ message: "Carbon monoxide alarm keeps going off", smsConsent: true });
    await drain();
    expect(customerSms(l.id)[0].body).toContain(advice);
    const { lead: e } = await webEnquiry({ phone: "(512) 555-0177", email: "sam@example.com", message: "I smell gas in the basement", smsConsent: false });
    await drain();
    const mail = db.rows("messages").find((m) => m.lead_id === e.id && m.audience === "customer" && m.channel === "email");
    expect(mail?.body.startsWith("If you smell gas or a carbon monoxide alarm is going off, leave the home now")).toBe(true);
  });
});

describe("opt-outs", () => {
  it("STOP stops every automated message and blocks manual texts", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const o = await org();
    const { reply } = await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "STOP", sid: "SM2" });
    expect(reply).toBeNull(); // carrier sends the standard STOP confirmation
    const after = await lead(l.id);
    expect(after.automation).toBe("stopped");
    expect(db.rows("opt_outs")).toHaveLength(1);
    advance(25 * 60);
    await drain();
    expect(customerSms(l.id)).toHaveLength(1);
    await expect(sendManualSms(o, after, OWNER, "hi")).rejects.toThrow(/opted out/);
    // A new missed call from them gets no text-back
    await recordMissedCall(o, { callSid: "CA5", from: CUSTOMER, to: o.sms_number!, dialStatus: "no-answer" });
    await drain();
    expect(customerSms(l.id)).toHaveLength(1);
  });

  it("plain-language opt-out gets a one-time confirmation", async () => {
    await webEnquiry();
    const o = await org();
    const { reply } = await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "please stop texting me", sid: "SM3" });
    expect(reply).toMatch(/unsubscribed/);
  });
});

describe("outcomes and quotes", () => {
  it("booking cancels pending automation and records the outcome", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await changeStatus(await org(), await lead(l.id), "booked", OWNER, { jobValue: 450 });
    const after = await lead(l.id);
    expect(after.status).toBe("booked");
    expect(Number(after.job_value)).toBe(450);
    expect(after.first_human_contact_at).not.toBeNull();
    expect(jobs(l.id).filter((j) => j.status === "pending")).toHaveLength(0);
  });

  it("quote follow-ups run when enabled and stop when the customer replies", async () => {
    const o = db.rows("organizations")[0];
    o.settings = { sequences: { quoteSent: { enabled: true } } };
    const { lead: l } = await webEnquiry();
    await drain();
    await changeStatus(await org(), await lead(l.id), "quote_sent", OWNER, { quoteAmount: 8900 });
    expect(jobs(l.id).filter((j) => j.payload.purpose === "quote_followup" && j.status === "pending")).toHaveLength(3);
    advance(24 * 60 + 1);
    await drain();
    expect(customerSms(l.id).at(-1)!.body).toContain("Any questions about the quote");
    await handleInboundSms(await org(), { from: CUSTOMER, to: "+15125550199", body: "Can we do it in January?", sid: "SM7" });
    advance(7 * 24 * 60);
    await drain();
    expect(customerSms(l.id).filter((m) => m.body.includes("go ahead with the quote"))).toHaveLength(0);
  });
});

describe("quotes", () => {
  const quotes = (leadId: string) => db.rows("quotes").filter((q) => q.lead_id === leadId) as Quote[];
  const quoteJobs = (leadId: string) => jobs(leadId).filter((j) => j.payload.purpose === "quote_followup");
  const gbb = [
    { label: "Good", amount: 6400 },
    { label: "Better", amount: 8900 },
    { label: "Best", amount: 11200 },
  ];
  const sendGbb = async (leadId: string, title = "Furnace replacement") =>
    saveQuote(await org(), await lead(leadId), OWNER, { title, options: gbb, send: true });

  it("marking 'Quote sent' from the status picker still records a quote", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await changeStatus(await org(), await lead(l.id), "quote_sent", OWNER, { quoteAmount: 8900 });
    const [q] = quotes(l.id);
    expect(q.status).toBe("sent");
    expect(q.options).toEqual([{ label: "Quote", amount: 8900 }]);
    expect(Date.parse(q.expires_at!) - Date.parse(q.sent_at!)).toBe(30 * 86_400_000);
    expect(quoteJobs(l.id).every((j) => j.payload.quoteId === q.id)).toBe(true);
    expect(quoteJobs(l.id)).toHaveLength(3); // on by default now
  });

  it("good / better / best: accepting an option books the lead at that price and stops the nudges", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const q = await sendGbb(l.id);
    let after = await lead(l.id);
    expect(after.status).toBe("quote_sent");
    expect(Number(after.quote_amount)).toBe(6400); // "from" price
    expect(events(l.id)).toContain("quote_sent");
    await acceptQuote(await org(), after, (await quotes(l.id))[0], 1, OWNER);
    after = await lead(l.id);
    expect(after.status).toBe("booked");
    expect(Number(after.job_value)).toBe(8900);
    expect(quotes(l.id)[0]).toMatchObject({ id: q.id, status: "accepted", chosen_option: 1 });
    expect(quoteJobs(l.id).filter((j) => j.status === "pending")).toHaveLength(0);
  });

  it("a customer reply marks the quote answered and its nudges stop", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await sendGbb(l.id);
    advance(60);
    await handleInboundSms(await org(), { from: CUSTOMER, to: "+15125550199", body: "What's the warranty on the Better one?", sid: "SMQ1" });
    expect(quotes(l.id)[0].responded_at).not.toBeNull();
    advance(8 * 24 * 60);
    await drain();
    expect(customerSms(l.id).filter((m) => m.body.includes("quote"))).toHaveLength(0);
  });

  it("a revised quote replaces the first one's nudges, and winning it closes the first as replaced", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const a = await sendGbb(l.id, "First quote");
    advance(60);
    const b = await sendGbb(l.id, "Revised quote");
    const pending = quoteJobs(l.id).filter((j) => j.status === "pending");
    expect(pending).toHaveLength(3);
    expect(pending.every((j) => j.payload.quoteId === b.id)).toBe(true);
    await acceptQuote(await org(), await lead(l.id), quotes(l.id).find((q) => q.id === b.id)!, 0, OWNER);
    expect(quotes(l.id).find((q) => q.id === a.id)).toMatchObject({ status: "declined", decline_reason: "replaced" });
  });

  it("declining with 'mark lost' closes the lead with the same reason", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await sendGbb(l.id);
    await declineQuote(await org(), await lead(l.id), quotes(l.id)[0], "price", true, OWNER);
    const after = await lead(l.id);
    expect(after.status).toBe("lost");
    expect(after.lost_reason).toBe("price");
    expect(quotes(l.id)[0]).toMatchObject({ status: "declined", decline_reason: "price" });
    expect(quoteJobs(l.id).filter((j) => j.status === "pending")).toHaveLength(0);
  });

  it("declining without 'mark lost' leaves the lead open for a revised quote", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await sendGbb(l.id);
    await declineQuote(await org(), await lead(l.id), quotes(l.id)[0], "timing", false, OWNER);
    expect((await lead(l.id)).status).toBe("quote_sent");
  });

  it("quotes expire on their date and stop nudging", async () => {
    db.rows("organizations")[0].settings = { quotes: { validDays: 2 } };
    const { lead: l } = await webEnquiry();
    await drain();
    await sendGbb(l.id);
    advance(24 * 60 + 1);
    await drain();
    expect(customerSms(l.id).at(-1)!.body).toContain("Any questions about the quote"); // day 1 nudge
    advance(24 * 60);
    await drain();
    expect(quotes(l.id)[0].status).toBe("expired");
    expect(events(l.id)).toContain("quote_expired");
    advance(6 * 24 * 60);
    await drain();
    expect(quoteJobs(l.id).filter((j) => j.status === "done")).toHaveLength(1);
    expect(quoteJobs(l.id).some((j) => j.result === "quote expired")).toBe(true);
  });

  it("booking from the status picker accepts the latest quote at the matching option", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    await sendGbb(l.id);
    await changeStatus(await org(), await lead(l.id), "booked", OWNER, { jobValue: 11200 });
    expect(quotes(l.id)[0]).toMatchObject({ status: "accepted", chosen_option: 2 });
  });

  it("drafts don't move the lead or schedule anything, and can be edited or deleted", async () => {
    const { lead: l } = await webEnquiry();
    await drain();
    const d = await saveQuote(await org(), await lead(l.id), OWNER, { title: "Draft", options: [{ label: "", amount: 5000 }], send: false });
    expect(d.status).toBe("draft");
    expect(d.options[0].label).toBe("Option 1");
    expect((await lead(l.id)).status).toBe("new");
    expect(quoteJobs(l.id)).toHaveLength(0);
    await saveQuote(await org(), await lead(l.id), OWNER, { quoteId: d.id, title: "Heat pump", options: gbb, send: false });
    expect(quotes(l.id)[0].options).toHaveLength(3);
    await deleteDraftQuote(await lead(l.id), quotes(l.id)[0], OWNER);
    expect(quotes(l.id)).toHaveLength(0);
    await expect(saveQuote(await org(), await lead(l.id), OWNER, { title: "x", options: [{ label: "", amount: null }], send: false })).rejects.toThrow(
      "Add at least one option",
    );
  });
});

describe("weekly summary email", () => {
  const MON_9AM = new Date("2026-12-07T15:00:00Z"); // Mon 9:00 America/Chicago
  const summaries = () => db.rows("messages").filter((m) => m.audience === "staff" && m.lead_id === null);

  async function lastWeek() {
    // Wed: three enquiries. One reached in 5 min and booked at $450, one never reached, one quoted.
    const a = await webEnquiry();
    await drain();
    advance(5);
    await logContactAttempt(await lead(a.lead.id), OWNER, "reached");
    await changeStatus(await org(), await lead(a.lead.id), "booked", OWNER, { jobValue: 450 });
    await webEnquiry({ name: "Ray Moss", phone: "(512) 555-0177", email: "ray@example.com" });
    const c = await webEnquiry({ name: "Lena Ortiz", phone: "(512) 555-0188", email: "lena@example.com" });
    await saveQuote(await org(), await lead(c.lead.id), OWNER, { title: "Heat pump", options: [{ label: "Good", amount: 6400 }], send: true });
  }

  it("goes out Monday morning to owners and admins with email alerts on, once", async () => {
    await lastWeek();
    setNow(MON_9AM);
    await sendWeeklySummaries(new Date());
    const sent = summaries();
    expect(sent).toHaveLength(1); // owner only: the tech is staff with email alerts off
    expect(sent[0].to_addr).toBe("owner@rivera.test");
    expect(sent[0].subject).toBe("Your week: 3 enquiries, 1 booked ($450)");
    expect(sent[0].body).toContain("Booked: 1 job, $450");
    expect(sent[0].body).toContain("Median time to reach a new enquiry: 3 min"); // 5 min and 0 min (quoted on arrival)
    expect(sent[0].body).toContain("Still waiting for a first call: 1");
    expect(sent[0].body).toContain("Quotes waiting on an answer: 1, $6,400");
    expect(sent[0].body).toContain("1 quote needs a nudge");
    advance(30);
    await sendWeeklySummaries(new Date());
    expect(summaries()).toHaveLength(1);
    expect(db.rows("weekly_summaries")).toHaveLength(1);
  });

  it("can be turned off", async () => {
    db.rows("organizations")[0].settings = { weeklySummary: { enabled: false } };
    setNow(MON_9AM);
    await sendWeeklySummaries(new Date());
    expect(summaries()).toHaveLength(0);
  });

  it("is due from 8 AM Monday, with Tuesday as a catch-up", () => {
    const tz = "America/Chicago";
    expect(summaryWeek(new Date("2026-12-07T13:59:00Z"), tz)).toBeNull(); // Mon 7:59
    expect(summaryWeek(new Date("2026-12-07T14:00:00Z"), tz)).toBe("2026-12-07");
    expect(summaryWeek(new Date("2026-12-08T20:00:00Z"), tz)).toBe("2026-12-07"); // Tue
    expect(summaryWeek(new Date("2026-12-09T15:00:00Z"), tz)).toBeNull(); // Wed
  });
});

describe("reliability", () => {
  it("retries transient provider failures, then alerts staff and falls back to a person", async () => {
    vi.mocked(sendSms).mockImplementation(async (o) => {
      if (o.to === CUSTOMER) throw new ProviderError("Twilio 20500 service unavailable", true);
      return { providerId: `SIM-${Math.random()}`, status: "simulated" };
    });
    const { lead: l } = await webEnquiry();
    await drain();
    const ack = jobs(l.id).find((j) => j.payload.purpose === "ack" && j.payload.channel === "sms")!;
    expect(ack.status).toBe("pending");
    expect(ack.attempts).toBe(1);
    for (const wait of [1, 5, 25]) {
      advance(wait + 0.1);
      await drain();
    }
    expect(ack.status).toBe("failed");
    expect(ack.attempts).toBe(4);
    expect(db.rows("alerts").some((a) => a.kind === "customer_message_failed")).toBe(true);
    expect(staffMsgs(l.id).some((m) => m.body.startsWith("ENQOR could not send a message to Jane Doe"))).toBe(true);
    vi.mocked(sendSms).mockReset();
  });

  it("does not retry permanent failures", async () => {
    vi.mocked(sendSms).mockImplementation(async (o) => {
      if (o.to === CUSTOMER) throw new ProviderError("Twilio 21211 invalid number", false);
      return { providerId: `SIM-${Math.random()}`, status: "simulated" };
    });
    const { lead: l } = await webEnquiry();
    await drain();
    const ack = jobs(l.id).find((j) => j.payload.purpose === "ack" && j.payload.channel === "sms")!;
    expect(ack.status).toBe("failed");
    expect(ack.attempts).toBe(1);
    vi.mocked(sendSms).mockReset();
  });

  it("emergency stop holds customer messages but keeps staff alerts flowing", async () => {
    db.rows("organizations")[0].automation_paused = true;
    const { lead: l } = await webEnquiry();
    await drain();
    expect(customerSms(l.id)).toHaveLength(0);
    expect(staffMsgs(l.id).length).toBeGreaterThan(0);
    const held = jobs(l.id).find((j) => j.payload.purpose === "ack" && j.payload.channel === "sms")!;
    expect(held.status).toBe("pending");
    expect(held.result).toBe("held: emergency stop is on");
    db.rows("organizations")[0].automation_paused = false;
    advance(16);
    await drain();
    expect(customerSms(l.id)).toHaveLength(1);
  });
});

describe("an urgent reply after the first reminder (FIX-LIST B-2)", () => {
  it("restarts on the 10-minute clock and keeps escalating instead of going silent", async () => {
    const { lead: l } = await webEnquiry({ message: "Need a quote for a new furnace", serviceType: null });
    await drain();
    advance(16);
    await drain(); // the 15-minute "Not contacted yet" reminder fired; the owner escalation is pending
    expect(staffMsgs(l.id).some((m) => /Not contacted yet/.test(m.body))).toBe(true);

    const o = await org();
    await handleInboundSms(o, { from: CUSTOMER, to: o.sms_number!, body: "now there's no heat and a baby at home", sid: "SM-B2" });
    await drain();
    const afterReply = staffMsgs(l.id).length;

    advance(11); // past the urgent 10-minute target
    await drain();
    const urgentAlert = staffMsgs(l.id).slice(afterReply);
    expect(urgentAlert.length).toBeGreaterThan(0);

    advance(60); // and the ladder carries on to the owners
    await drain();
    expect(staffMsgs(l.id).length).toBeGreaterThan(afterReply + urgentAlert.length);
    const ignored = db.rows("jobs").filter((j) => j.lead_id === l.id && j.kind === "sla_check" && j.status === "pending");
    expect(ignored).toHaveLength(0);
  });
});

describe("quote follow-up emails respect quiet hours and Sundays (FIX-LIST B-9)", () => {
  it("the 72-hour email for a quote sent Thursday 10 PM waits until Monday morning", async () => {
    const o = db.rows("organizations")[0];
    o.settings = { sequences: { quoteSent: { enabled: true } } };
    setNow(new Date("2026-12-03T16:00:00Z")); // Thu 10:00 Chicago
    const { lead: l } = await webEnquiry();
    await drain();
    setNow(new Date("2026-12-04T04:00:00Z")); // Thu 22:00 Chicago
    await changeStatus(await org(), await lead(l.id), "quote_sent", OWNER, { quoteAmount: 8900 });
    setNow(new Date("2026-12-07T04:30:00Z")); // Sun 22:30 Chicago: 72 h later
    await drain();
    const email = jobs(l.id).find((j) => j.payload.purpose === "quote_followup" && j.payload.channel === "email")!;
    expect(email.status).toBe("pending");
    expect(new Date(email.run_at).toISOString()).toBe("2026-12-07T14:00:00.000Z"); // Mon 08:00 Chicago
    expect(db.rows("messages").filter((m) => m.lead_id === l.id && m.channel === "email" && m.audience === "customer" && /quote/i.test(m.subject ?? ""))).toHaveLength(0);
  });
});
