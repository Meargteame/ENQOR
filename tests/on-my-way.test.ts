/** "On my way": one text from a person to the customer, on the day of the visit. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import type { Appointment, Lead } from "@/lib/types";
import { captureEnquiry, handleInboundSms, loadLead, loadOrg, rescheduleAppointment, scheduleAppointment, setAppointmentStatus } from "@/lib/workflows/engine";
import { onTheWay, sendOnMyWay } from "@/lib/workflows/on-my-way";
import { isVisitToday, onTheWayByVisit } from "@/lib/workflows/on-my-way-rules";
import { runDueJobs } from "@/lib/workflows/runner";

const NOW = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 in Chicago
const at = (h: number, day = "02") => new Date(`2026-12-${day}T${h}:00:00Z`);
const org = () => loadOrg("org-1");
const appt = (id: string) => db.rows("appointments").find((a) => a.id === id) as unknown as Appointment;
const texts = () => db.rows("messages").filter((m) => m.audience === "customer" && m.direction === "outbound" && /on the way/.test(m.body));
const drain = async () => { for (let i = 0; i < 10 && (await runDueJobs(50)).processed; i++); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: "+15125550199", office_phone: "+15125550100", public_key: "pk_test" }));
  db.rows("memberships").push(
    db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam Rivera", phone: "+15125550001", email: "owner@rivera.test" }),
    db.insertRow("memberships", { org_id: "org-1", user_id: "tech", role: "staff", full_name: "Jordan Lee", phone: "+15125550002", email: null, notify_email: false }),
  );
});
afterEach(() => { vi.useRealTimers(); });

async function visit(over: { technicianId?: string | null; startsAt?: Date; endsAt?: Date } = {}) {
  const { lead } = await captureEnquiry(await org(), { name: "dana whitfield", phone: "(512) 555-0142", message: "No heat", source: "web_form", smsConsent: true, consentText: "ok" });
  const a = await scheduleAppointment(lead, { kind: "service", startsAt: at(18), endsAt: at(20), technicianId: "tech", ...over }, "owner");
  await drain();
  return { a, lead: (await loadLead(lead.id)) as Lead };
}

describe("sending", () => {
  it("names the technician and the time, and shows on the visit", async () => {
    const { a, lead } = await visit();
    await sendOnMyWay(await org(), lead, a, 20, "tech");
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatchObject({ to_addr: "+15125550142", automated: false });
    expect(texts()[0].body).toBe("Hi Dana, Jordan from Rivera Heating & Air is on the way and should be with you in about 20 minutes. Reply here if anything changes. Reply STOP to opt out.");
    expect((await onTheWay("org-1", [appt(a.id)])).get(a.id)).toMatchObject({ eta: 20 });
  });

  it("works with no time and no technician", async () => {
    const { a, lead } = await visit({ technicianId: null });
    await sendOnMyWay(await org(), lead, a, null, "owner");
    expect(texts()[0].body).toContain("our technician from Rivera Heating & Air is on the way to you now.");
  });

  it("a double tap sends one text; a new time sends an update", async () => {
    const { a, lead } = await visit();
    await sendOnMyWay(await org(), lead, a, 20, "tech");
    await sendOnMyWay(await org(), lead, a, 20, "tech");
    expect(texts()).toHaveLength(1);
    await sendOnMyWay(await org(), lead, a, 45, "tech");
    expect(texts()).toHaveLength(2);
    expect(texts()[1].body).toContain("an update from Rivera Heating & Air: Jordan is on the way and should be with you in about 45 minutes");
  });

  it("refuses another day, a closed visit and someone who opted out", async () => {
    const { a, lead } = await visit();
    await expect(sendOnMyWay(await org(), lead, { ...a, starts_at: at(18, "03").toISOString() }, 20, "tech")).rejects.toThrow("on the day of the visit");
    await handleInboundSms(await org(), { from: "+15125550142", to: "+15125550199", body: "STOP", sid: "SMstop" });
    await expect(sendOnMyWay(await org(), lead, a, 20, "tech")).rejects.toThrow("opted out");
    await setAppointmentStatus(a, "completed", "tech");
    await expect(sendOnMyWay(await org(), lead, appt(a.id), 20, "tech")).rejects.toThrow("already closed");
    expect(texts()).toHaveLength(0);
  });

  it("refuses while texting isn't approved, and says nothing was sent on the visit", async () => {
    const { a, lead } = await visit();
    const o = await org();
    await expect(sendOnMyWay({ ...o, settings: { ...o.settings, texting: { live: false } } } as typeof o, lead, a, 20, "tech")).rejects.toThrow("Texting isn't approved");
    expect((await onTheWay("org-1", [a])).size).toBe(0);
  });
});

describe("replies on the way", () => {
  const alerted = () => db.rows("messages").filter((m) => m.audience === "staff" && /gate code/.test(m.body) && m.channel === "sms").map((m) => m.to_addr);
  const reply = async () => { await handleInboundSms(await org(), { from: "+15125550142", to: "+15125550199", body: "The gate code is 4411", sid: "SMgate" }); await drain(); };

  it("reach the technician even when the lead belongs to someone else", async () => {
    const { a, lead } = await visit();
    db.rows("leads").find((l) => l.id === lead.id)!.assigned_to = "owner";
    await sendOnMyWay(await org(), lead, a, 20, "tech");
    await reply();
    expect(alerted().sort()).toEqual(["+15125550001", "+15125550002"]);
  });

  it("go only to the lead's owner when nobody is driving", async () => {
    const { lead } = await visit();
    db.rows("leads").find((l) => l.id === lead.id)!.assigned_to = "owner";
    await reply();
    expect(alerted()).toEqual(["+15125550001"]);
  });
});

describe("rules", () => {
  it("uses the business's own day, not UTC", () => {
    const v = { status: "scheduled" as const, starts_at: "2026-12-03T01:00:00Z" }; // 7 PM on the 2nd in Chicago
    expect(isVisitToday(v, NOW, "America/Chicago")).toBe(true);
    expect(isVisitToday(v, NOW, "UTC")).toBe(false);
    expect(isVisitToday({ ...v, status: "cancelled" }, NOW, "America/Chicago")).toBe(false);
  });

  it("forgets the text once the visit moves", async () => {
    const { a, lead } = await visit();
    await sendOnMyWay(await org(), lead, a, 20, "tech");
    await rescheduleAppointment(a, at(20), at(22), "owner");
    expect(onTheWayByVisit(db.rows("lead_events") as never, [appt(a.id)]).size).toBe(0);
  });
});
