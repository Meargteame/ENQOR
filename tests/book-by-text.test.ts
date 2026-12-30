/**
 * Booking a visit by text and asking for a review afterwards, driven through the real Twilio webhook,
 * engine and job runner on the in-memory database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST as sms } from "@/app/api/twilio/sms/route";
import { captureEnquiry, loadLead, loadOrg, recordMissedCall, scheduleAppointment, setAppointmentStatus } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { requestReviewNow, reviewUrlProblem } from "@/lib/workflows/reviews";
import { isDanger, openSlots, parseDetails, parsePick, pickOffer, wantsChange, wantsMore, wantsToBook, withBookingHint } from "@/lib/workflows/booking-rules";
import { DEFAULT_SETTINGS, resolveSettings } from "@/lib/settings";
import type { Appointment } from "@/lib/types";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const NUMBER = "+15125550199";
const OWNER = "+15125550001";
const CALLER = "+15125550142";
const OTHER = "+15125550143";
const TZ = "America/Chicago";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 in Chicago
const REVIEW = "https://g.page/r/example/review";

let n = 0;
const later = (minutes: number) => vi.setSystemTime(new Date(Date.now() + minutes * 60_000));
const reply = (xml: string) => (/<Message>([\s\S]*?)<\/Message>/.exec(xml)?.[1] ?? "").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
async function text(Body: string, From = CALLER, MessageSid = `SM${++n}`) {
  vi.setSystemTime(new Date(Date.now() + 5000));
  const res = await sms(new Request(`${BASE}/api/twilio/sms`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ From, To: NUMBER, Body, MessageSid }).toString() }));
  return reply(await res.text());
}
async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const org = () => loadOrg(ORG_ID);
const lead = (phone = CALLER) => db.rows("leads").find((l) => l.phone === phone)!;
const visits = () => db.rows("appointments");
const events = (type: string) => db.rows("lead_events").filter((e) => e.type === type);
const textsTo = (to: string) => db.rows("messages").filter((m) => m.direction === "outbound" && m.channel === "sms" && m.to_addr === to).map((m) => m.body as string);
const emails = () => db.rows("messages").filter((m) => m.channel === "email" && m.audience === "customer").map((m) => m.body as string);
const pendingClock = () => db.rows("jobs").filter((j) => j.kind === "sla_check" && j.status === "pending");
const set = (patch: Row) => Object.assign(db.rows("organizations")[0].settings, patch);
const booking = (patch: Row = {}) => set({ booking: { ...DEFAULT_SETTINGS.booking, enabled: true, ...patch } });
const missedCall = async (from = CALLER) => recordMissedCall(await org(), { callSid: `CA${++n}`, from, to: NUMBER, dialStatus: "no-answer" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WED_10AM);
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("EMAIL_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating", timezone: TZ, sms_number: NUMBER, public_key: "pk_test", settings: {} }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", full_name: "Dana", phone: OWNER, email: "owner@rivera.test" }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("which times are open", () => {
  const b = { ...DEFAULT_SETTINGS.booking, enabled: true };
  const at = (s: { startsAt: string }) => s.startsAt;

  it("keeps the notice period, skips closed days and days off, and is full at the limit", () => {
    // 10:00 + 3 hours' notice: the first window left today is 2 PM.
    const open = openSlots(WED_10AM, TZ, b, []);
    expect(at(open[0]!)).toBe("2026-12-02T20:00:00.000Z");
    expect(open.some((s) => [0, 6].includes(new Date(s.startsAt).getUTCDay()))).toBe(false);
    expect(openSlots(WED_10AM, TZ, { ...b, daysOff: ["2026-12-03"] }, []).some((s) => s.startsAt.startsWith("2026-12-03"))).toBe(false);
    const taken = [{ starts_at: "2026-12-02T20:30:00Z", ends_at: "2026-12-02T21:00:00Z" }];
    expect(at(openSlots(WED_10AM, TZ, b, taken)[0]!)).toBe("2026-12-03T14:00:00.000Z");
    expect(at(openSlots(WED_10AM, TZ, { ...b, perWindow: 2 }, taken)[0]!)).toBe("2026-12-02T20:00:00.000Z");
  });

  it("keeps the wall-clock time when the clocks change", () => {
    const open = openSlots(new Date("2027-03-12T23:00:00Z"), TZ, b, []); // Friday; clocks go forward on Sunday
    expect(at(open[0]!)).toBe("2027-03-15T13:00:00.000Z"); // Monday 8 AM, now CDT
  });

  it("lists at most two times on one day, and MORE carries on from there", () => {
    const open = openSlots(new Date("2026-12-02T10:00:00Z"), TZ, b, []);
    const first = pickOffer(open, [], TZ);
    expect(first.map((s) => s.startsAt.slice(8, 13))).toEqual(["02T14", "02T16", "03T14"]);
    expect(pickOffer(open, first.map(at), TZ).map((s) => s.startsAt.slice(8, 13))).toEqual(["02T18", "02T20", "03T16"]);
  });
});

describe("what a reply means", () => {
  it.each([["1", 1], ["2.", 2], ["#3", 3], ["Option 2 please", 2], ["the second one works", 2], ["ok 1 thanks", 1], ["Three", 3]])("%s picks a time", (t, want) => expect(parsePick(t, 3)).toBe(want));
  it.each(["4", "2 units need service", "1234 Oak St", "at 2 pm", "0", "12", "no", "2 or 3"])("%s doesn't", (t) => expect(parsePick(t, 3)).toBeNull());
  it("knows MORE, CHANGE and BOOK", () => {
    for (const t of ["MORE", "more times please", "None of these work", "other"]) expect(wantsMore(t)).toBe(true);
    for (const t of ["more info about pricing"]) expect(wantsMore(t)).toBe(false);
    for (const t of ["CHANGE", "reschedule please", "change my appointment"]) expect(wantsChange(t)).toBe(true);
    for (const t of ["change the filter"]) expect(wantsChange(t)).toBe(false);
    for (const t of ["BOOK", "book.", "Can I schedule a visit?", "need an appointment for my heater", "I'd like to schedule maintenance"]) expect(wantsToBook(t)).toBe(true);
    for (const t of ["I already booked a visit", "don't book anything", "what are your prices?", "I missed my appointment"]) expect(wantsToBook(t)).toBe(false);
  });
  it("reads a name and address, and leaves anything else to a person", () => {
    expect(parseDetails("Dana Whitfield, 12 Oak St, Austin 78701")).toEqual({ name: "Dana Whitfield", address: "12 Oak St, Austin 78701" });
    expect(parseDetails("It's Dana at 4210 N 5th Street")).toEqual({ name: "Dana", address: "4210 N 5th Street" });
    expect(parseDetails("12 Oak St")).toEqual({ name: null, address: "12 Oak St" });
    for (const t of ["Can you come at 3 pm?", "2 units", "after 3 pm works", "thanks", "it is 12 years old"]) expect(parseDetails(t)).toBeNull();
  });
  it("sees gas and carbon monoxide", () => {
    for (const t of ["I smell gas", "gas leak", "CO alarm going off", "rotten egg smell"]) expect(isDanger(t)).toBe(true);
    for (const t of ["gas furnace is noisy", "co-op building"]) expect(isDanger(t)).toBe(false);
  });
  it("puts the invitation before the STOP line, once", () => {
    expect(withBookingHint("Sorry! Reply STOP to opt out.")).toBe("Sorry! Reply BOOK to pick a visit time. Reply STOP to opt out.");
    expect(withBookingHint("Reply BOOK now. Reply STOP to opt out.")).toBe("Reply BOOK now. Reply STOP to opt out.");
  });
});

describe("booking by text", () => {
  it("is off until the business turns it on: nothing about texts changes", async () => {
    await missedCall();
    await drain();
    expect(textsTo(CALLER)[0]).not.toContain("BOOK");
    expect(await text("BOOK")).toBe("");
    expect(events("customer_replied")).toHaveLength(1);
    expect(events("booking_offered")).toHaveLength(0);
  });

  it("a missed caller books, gives an address, and the team hears about it once with everything in it", async () => {
    booking({ feeNote: "The visit is $89" });
    await missedCall();
    await drain();
    expect(textsTo(CALLER)).toEqual([expect.stringContaining("Reply BOOK to pick a visit time. Reply STOP to opt out.")]);

    const offer = await text("BOOK");
    expect(offer).toBe(
      "Rivera Heating: pick a visit time.\n1) Wed, Dec 2, 2-4 PM\n2) Thu, Dec 3, 8-10 AM\n3) Thu, Dec 3, 10 AM-12 PM\nReply 1, 2 or 3 to book, or MORE for other times. The visit is $89. We'll text you about the visit. Reply STOP to opt out.",
    );
    expect(/[^\x20-\x7e\n]/.test(offer)).toBe(false); // plain characters only, or the text costs double
    expect(await text("2")).toBe("Rivera Heating: you're booked for Thu, Dec 3, 8-10 AM. What name and address should we come to?");
    expect(visits()).toMatchObject([{ org_id: ORG_ID, lead_id: lead().id, starts_at: "2026-12-03T14:00:00.000Z", ends_at: "2026-12-03T16:00:00.000Z", kind: "service", status: "scheduled" }]);
    expect(await text("Sam Lee, 12 Oak St, Austin")).toContain("See you Thu, Dec 3, 8-10 AM");

    expect(lead()).toMatchObject({ status: "booked", name: "Sam Lee", address: "12 Oak St, Austin", sms_consent: false, first_human_contact_at: null });
    expect(db.rows("customers")[0]).toMatchObject({ name: "Sam Lee", address: "12 Oak St, Austin" });
    expect(pendingClock()).toHaveLength(0);
    expect(db.rows("tasks").every((t) => t.done_at)).toBe(true);
    const before = textsTo(OWNER).length;
    later(4);
    await drain();
    const alerts = textsTo(OWNER).slice(before);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain("Booked by text: Repair visit with Sam Lee");
    expect(alerts[0]).toContain("Address: 12 Oak St, Austin.");
    // The whole conversation is on the lead, both sides.
    expect(db.rows("messages").filter((m) => m.lead_id === lead().id && m.audience === "customer" && m.direction === "inbound")).toHaveLength(3);
    expect(textsTo(CALLER)).toHaveLength(4);
  });

  it("the same message delivered twice books once and gives the same answer", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    const a = await text("1", CALLER, "SMdup");
    db.rows("messages").find((m) => m.provider_id === "SMdup")!.lead_id = null; // the first try died before finishing
    const b = await text("1", CALLER, "SMdup");
    expect(b).toBe(a);
    expect(visits()).toHaveLength(1);
    expect(textsTo(CALLER).filter((t) => t === a)).toHaveLength(1);
  });

  it("two customers can't take the last place in a window", async () => {
    booking();
    await missedCall(CALLER);
    await missedCall(OTHER);
    await text("BOOK", CALLER);
    await text("BOOK", OTHER);
    expect(await text("1", CALLER)).toContain("you're booked for Wed, Dec 2, 2-4 PM");
    const sorry = await text("1", OTHER);
    expect(sorry).toContain("sorry, that time has just gone");
    expect(sorry).toContain("1) Thu, Dec 3, 8-10 AM");
    expect(await text("1", OTHER)).toContain("Thu, Dec 3, 8-10 AM");
    expect(visits()).toHaveLength(2);
  });

  it("MORE shows other times, and running out hands over to the team", async () => {
    booking({ daysAhead: 1, windows: [["14:00", "16:00"], ["16:00", "18:00"]] });
    await missedCall();
    expect(await text("BOOK")).toContain("3) Thu, Dec 3, 2-4 PM");
    expect(await text("more")).toContain("1) Thu, Dec 3, 4-6 PM\nReply 1 to book");
    expect(await text("more")).toContain("those are all the times");
    expect(events("customer_replied")).toHaveLength(1);
  });

  it("CHANGE moves the visit they booked, frees the old time, and tells the team", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    await text("2");
    await text("12 Oak St");
    expect(await text("CHANGE")).toContain("your visit is Thu, Dec 3, 8-10 AM. To move it, pick a new time:");
    expect(await text("1")).toBe("Rivera Heating: done, your visit is now Wed, Dec 2, 2-4 PM. Reply CHANGE to move it.");
    expect(visits()).toHaveLength(1);
    expect(visits()[0].starts_at).toBe("2026-12-02T20:00:00.000Z");
    later(5);
    await drain();
    expect(textsTo(OWNER).filter((t) => t.includes("moved their visit by text"))).toHaveLength(1);
    expect(textsTo(OWNER).filter((t) => t.includes("Booked by text"))).toHaveLength(0); // the old time was never announced
    // The reminder is for the new time only.
    await missedCall(OTHER);
    expect(await text("BOOK", OTHER)).toContain("1) Thu, Dec 3, 8-10 AM");
  });

  it("moving away and back tells the team each time, and still reminds the customer once", async () => {
    booking({ windows: [["14:00", "16:00"]] });
    await missedCall();
    expect(await text("BOOK")).toContain("2) Thu, Dec 3, 2-4 PM\n3) Fri, Dec 4, 2-4 PM");
    await text("3"); // Friday
    for (const n of ["2", "3"]) {
      await text("change");
      await text(n); // Thursday, then Friday again
      later(1);
      await drain();
    }
    expect(visits()[0].starts_at).toBe("2026-12-04T20:00:00.000Z");
    expect(textsTo(OWNER).filter((t) => t.includes("moved their visit by text"))).toHaveLength(2);
    vi.setSystemTime(new Date("2026-12-03T20:05:00Z"));
    await drain();
    expect(textsTo(CALLER).filter((t) => t.includes("a reminder from"))).toHaveLength(1);
  });

  it("the day-before reminder goes out on the yes they gave by picking a time, and nothing else does", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    await text("more");
    await text("3"); // Friday
    const when = new Date(visits()[0].starts_at).getTime();
    vi.setSystemTime(new Date(when - 24 * 3_600_000 + 60_000));
    const before = textsTo(CALLER).length;
    await drain();
    expect(textsTo(CALLER).slice(before)).toEqual([expect.stringContaining("a reminder from Rivera Heating")]);
    expect(lead().sms_consent).toBe(false);
  });

  it("a described job gets times once, and the team still sees the message", async () => {
    booking();
    await missedCall();
    const r = await text("My thermostat is broken");
    expect(r).toContain("thanks, we've got your message. Want to pick a visit time now?");
    expect(events("customer_replied")).toHaveLength(1);
    expect(await text("the thermostat is also leaking")).toBe("");
  });

  it("a first text gets the times instead of the usual acknowledgement, not both", async () => {
    booking();
    expect(await text("I need a tune-up")).toContain("Want to pick a visit time now?");
    await drain();
    expect(textsTo(CALLER)).toHaveLength(1);
    expect(textsTo(OWNER)).toHaveLength(1);
    await text("1");
    expect(visits()[0].kind).toBe("maintenance");
  });

  it("no heat goes to the on-call person; asking to book keeps the urgent clock running", async () => {
    booking();
    await missedCall();
    expect(await text("we have no heat")).toBe("");
    expect(lead().urgency).toBe("emergency");
    expect(await text("BOOK")).toContain("pick a visit time");
    await text("1");
    expect(lead().status).toBe("new");
    expect(pendingClock().length).toBeGreaterThan(0);
  });

  it("gas gets the safety line and never a booking", async () => {
    booking();
    await missedCall();
    const r = await text("book a visit, I smell gas");
    expect(r).toContain("leave the home now and call 911");
    expect(events("booking_offered")).toHaveLength(0);
    expect(events("flagged_urgent")).toHaveLength(1);
    expect(await text("BOOK")).toBe("");
  });

  it("STOP always wins, and an opted-out number is never offered times", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    await text("STOP");
    expect(await text("1")).toBe("");
    expect(await text("BOOK")).toBe("");
    expect(visits()).toHaveLength(0);
  });

  it("stays quiet when texting isn't approved, on the emergency stop, or once the team booked the visit", async () => {
    booking();
    await missedCall();
    set({ texting: { live: false } });
    expect(await text("BOOK")).toBe("");
    set({ texting: { live: true } });
    db.rows("organizations")[0].automation_paused = true;
    expect(await text("BOOK")).toBe("");
    db.rows("organizations")[0].automation_paused = false;
    await text("BOOK");
    await scheduleAppointment((await loadLead(lead().id))!, { kind: "service", startsAt: new Date("2026-12-04T16:00:00Z"), endsAt: new Date("2026-12-04T18:00:00Z") }, "owner");
    expect(await text("1")).toBe("");
    expect(visits()).toHaveLength(1);
  });

  it("someone with a visit already booked who calls again isn't invited to book a second one", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    await text("2");
    later(180);
    await missedCall();
    await drain();
    expect(textsTo(CALLER).at(-1)).toContain("Sorry we missed your call");
    expect(textsTo(CALLER).at(-1)).not.toContain("BOOK");
    expect(await text("BOOK")).toBe("");
    expect(visits()).toHaveLength(1);
  });

  it("an old list of times gets a fresh one instead of a stale booking", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    later(25 * 60);
    expect(await text("2")).toContain("those times have passed");
    expect(visits()).toHaveLength(0);
  });

  it("another business's schedule and customers are never touched", async () => {
    booking();
    db.rows("appointments").push(db.insertRow("appointments", { org_id: "org-2", lead_id: "x", starts_at: "2026-12-02T20:00:00.000Z", ends_at: "2026-12-02T22:00:00.000Z" }));
    await missedCall();
    expect(await text("BOOK")).toContain("1) Wed, Dec 2, 2-4 PM");
  });
});

describe("review requests", () => {
  const reviews = (patch: Row = {}) => set({ reviews: { enabled: true, url: REVIEW, delayHours: 3, ...patch } });
  async function finishedVisit(extra: Row = {}, kind: "service" | "estimate" = "service") {
    const { lead: l } = await captureEnquiry(await org(), { phone: CALLER, name: "Sam Lee", message: "noisy unit", source: "web_form", smsConsent: true, ...extra });
    const appt = await scheduleAppointment(l, { kind, startsAt: new Date(Date.now() - 2 * 3_600_000), endsAt: new Date(Date.now() - 3_600_000) }, "owner");
    await drain();
    await setAppointmentStatus(appt, "completed", "owner");
    return appt;
  }
  const asks = () => textsTo(CALLER).filter((t) => t.includes(REVIEW));

  it("asks once, three hours after the visit is marked done", async () => {
    reviews();
    await finishedVisit();
    await drain();
    expect(asks()).toHaveLength(0);
    later(181);
    await drain();
    expect(asks()).toEqual(["Hi Sam, thanks for choosing Rivera Heating. How did we do? You can leave a review here: https://g.page/r/example/review Reply STOP to opt out."]);
    await finishedVisit();
    later(181);
    await drain();
    expect(asks()).toHaveLength(1);
    expect(events("review_requested")).toHaveLength(1);
  });

  it("is off by default, and off without a link", async () => {
    await finishedVisit();
    reviews({ url: null });
    await finishedVisit();
    later(24 * 60);
    await drain();
    expect(db.rows("jobs").filter((j) => j.payload.purpose === "review")).toHaveLength(0);
  });

  it("not after an estimate, an undone visit, an opt-out, or a visit from weeks ago", async () => {
    reviews();
    await finishedVisit({}, "estimate");
    const appt = await finishedVisit();
    await setAppointmentStatus({ ...appt, status: "completed" } as Appointment, "no_show", "owner");
    later(181);
    await drain();
    const again = await finishedVisit();
    await text("STOP");
    later(181);
    await drain();
    const stale = { ...again, id: "old", status: "scheduled", ends_at: "2026-10-01T10:00:00Z" } as Appointment;
    db.rows("appointments").push({ ...stale });
    await setAppointmentStatus(stale, "completed", "owner");
    later(181);
    await drain();
    expect(asks()).toHaveLength(0);
  });

  it("without a yes to texts it goes by email, and without an email not at all", async () => {
    reviews();
    await finishedVisit({ smsConsent: false, email: "sam@example.com" });
    later(181);
    await drain();
    expect(asks()).toHaveLength(0);
    expect(emails().filter((b) => b.includes(REVIEW))).toHaveLength(1);
    await expect(requestReviewNow(await org(), { ...(await loadLead(lead().id))!, status: "booked", email: null })).rejects.toThrow("already asked");
  });

  it("waits for quiet hours and never goes on a Sunday", async () => {
    reviews();
    vi.setSystemTime(new Date("2026-12-06T00:30:00Z")); // Saturday 6:30 PM; three hours later is quiet time
    await finishedVisit();
    later(181);
    await drain();
    expect(asks()).toHaveLength(0);
    vi.setSystemTime(new Date("2026-12-06T18:00:00Z")); // Sunday noon
    await drain();
    expect(asks()).toHaveLength(0);
    vi.setSystemTime(new Date("2026-12-07T14:05:00Z")); // Monday 8:05 AM
    await drain();
    expect(asks()).toHaveLength(1);
  });

  it("someone who booked by text is asked only if the offer said so", async () => {
    booking();
    await missedCall();
    await text("BOOK");
    await text("1");
    reviews(); // switched on after they agreed to texts "about the visit"
    vi.setSystemTime(new Date("2026-12-02T22:30:00Z"));
    await setAppointmentStatus(visits()[0] as Appointment, "completed", "owner");
    later(181);
    await drain();
    vi.setSystemTime(new Date("2026-12-03T15:00:00Z"));
    await drain();
    expect(asks()).toHaveLength(0);

    await missedCall(OTHER);
    expect(await text("BOOK", OTHER)).toContain("We'll text you about the visit and how it went.");
    await text("1", OTHER);
    vi.setSystemTime(new Date("2026-12-03T22:05:00Z"));
    await setAppointmentStatus(visits()[1] as Appointment, "completed", "owner");
    vi.setSystemTime(new Date("2026-12-04T15:00:00Z"));
    await drain();
    expect(textsTo(OTHER).filter((t) => t.includes(REVIEW))).toHaveLength(1);
  });

  it("accepts Google's own links and refuses shorteners and non-https", () => {
    for (const u of [REVIEW, "https://search.google.com/local/writereview?placeid=abc", "https://maps.app.goo.gl/abc"]) expect(reviewUrlProblem(u)).toBeNull();
    for (const u of ["http://g.page/x", "bit.ly/x", "https://bit.ly/x", "javascript:alert(1)", "https://a:b@g.page/x"]) expect(reviewUrlProblem(u)).toBeTruthy();
  });
});

it("old saved settings without these sections get safe defaults", () => {
  const s = resolveSettings({ templates: {} });
  expect(s.booking.enabled).toBe(false);
  expect(s.reviews).toEqual({ enabled: false, url: null, delayHours: 3 });
});

describe("a quote asked for by text", () => {
  it("after a missed call books an estimate visit, and the lead waits for its quote", async () => {
    booking();
    await missedCall();
    expect(await text("Hi, I need a quote for a new furnace")).toMatch(/pick a visit time/i);
    expect(lead().service_type).toBe("replacement");
    await text("1");
    expect(visits()).toHaveLength(1);
    expect(visits()[0].kind).toBe("estimate");
    expect(lead().status).toBe("qualified");
  });
  it("doesn't change a job the team already named", async () => {
    booking();
    await missedCall();
    lead().service_type = "maintenance";
    await text("I need a quote for a new furnace");
    expect(lead().service_type).toBe("maintenance");
  });
});
