/** Bugs found by using every screen of the app as an owner, an admin and a staff member. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
let failInserts = false;
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () => ({
    from: (t: string) =>
      failInserts && t === "messages"
        ? { upsert: () => ({ select: async () => ({ data: null, error: { message: "connection reset" } }) }) }
        : db.from(t),
    rpc: (n: string, a: Row) => db.rpc(n, a),
  }),
}));
const ORG = "11111111-1111-4111-8111-111111111111";
const user = { id: "owner", email: "owner@rivera.test" };
vi.mock("@/lib/auth", () => {
  const ctx = () => ({ user, org: { ...db.rows("organizations")[0] }, membership: { org_id: ORG, user_id: user.id, role: "owner", full_name: "Dana" }, orgs: [], perms: { allLeads: true } });
  return { ORG_COOKIE: "enqor_org", requireUser: async () => user, requireMember: async () => ctx(), requireLead: async (id: string) => ({ ...ctx(), lead: { ...db.rows("leads").find((l) => l.id === id) } }) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {}, notFound: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", () => ({ after: () => {} }));
const emails: Array<{ to: string; subject: string }> = [];
vi.mock("@/lib/integrations/email", () => ({ sendEmail: async (m: { to: string; subject: string }) => (emails.push(m), { providerId: `E${emails.length}`, status: "simulated" }) }));

import { createLeadManually, saveBusinessSettings, saveCustomer, saveMember, updateLeadDetails } from "@/app/(app)/actions";
import { captureEnquiry, handleInboundEmail, loadLead, loadOrg, rescheduleAppointment, scheduleAppointment } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { sendWeeklySummaries } from "@/lib/workflows/summary";
import type { Appointment } from "@/lib/types";

const PHONE = "+15125550142";
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const org = async () => (await loadOrg(ORG))!;
const drain = async () => {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
};
const sms = (to: string) => db.rows("messages").filter((m) => m.channel === "sms" && m.direction === "outbound" && m.to_addr === to).map((m) => m.body as string);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T16:00:00Z")); // Wed 10:00 America/Chicago
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("OPS_ADMIN_EMAILS", "");
  failInserts = false;
  emails.length = 0;
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: ORG, name: "Rivera Heating & Air", sms_number: "+15125550199", office_phone: "+15125550100", email_from: null }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG, user_id: "owner", role: "owner", full_name: "Dana", phone: "+15125550001", email: user.email }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a mistyped number or address is refused, not saved as empty", () => {
  it("on a new lead, a lead's details, a customer, a teammate's mobile and the office phone", async () => {
    const { lead } = await captureEnquiry(await org(), { name: "Sam", phone: PHONE, source: "manual" });
    db.rows("customers")[0].phone = PHONE;
    const customer = db.rows("customers")[0].id;
    const wrong = /isn't a phone number/;
    await expect(createLeadManually(form({ name: "Jo", phone: "555-01" }))).rejects.toThrow(wrong);
    await expect(updateLeadDetails(lead.id, form({ phone: "12" }))).rejects.toThrow(wrong);
    await expect(saveCustomer(customer, form({ phone: "nope" }))).rejects.toThrow(wrong);
    await expect(saveMember("owner", form({ phone: "555-01" }))).rejects.toThrow(wrong);
    await expect(saveBusinessSettings(form({ office_phone: "call us" }))).rejects.toThrow(wrong);
    await expect(saveCustomer(customer, form({ email: "sam at home" }))).rejects.toThrow(/isn't an email address/);
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("customers")[0].phone).toBe(PHONE);
    expect(db.rows("memberships")[0].phone).toBe("+15125550001");
    expect(db.rows("organizations")[0].office_phone).toBe("+15125550100");
  });

  it("still takes any usual way of writing it, an extension, and blank to clear", async () => {
    await createLeadManually(form({ name: "Jo", phone: "512.555.0143 ext 4" }));
    expect(db.rows("leads")[0]).toMatchObject({ phone: "+15125550143", message: "Phone extension: 4" });
    await saveMember("owner", form({ phone: "" }));
    expect(db.rows("memberships")[0].phone).toBeNull();
  });
});

describe("incoming email", () => {
  const mail = { from: "Jo <jo@home.test>", subject: "Quote?", text: "Can you quote a new AC?", messageId: "<1@x>" };
  it("becomes a lead even when nobody says which address it was sent to", async () => {
    const { lead } = await handleInboundEmail(await org(), mail);
    expect(lead?.email).toBe("jo@home.test");
    expect(db.rows("messages")[0].to_addr).toBeTruthy();
  });
  it("fails when it can't be saved, so the provider sends it again, instead of calling it a repeat", async () => {
    failInserts = true;
    await expect(handleInboundEmail(await org(), mail)).rejects.toThrow(/Could not record email/);
  });
});

describe("a visit moved away and back", () => {
  it("confirms and reminds once", async () => {
    const { lead } = await captureEnquiry(await org(), { name: "Bob", phone: PHONE, source: "manual", smsConsent: true });
    db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG, user_id: "tech", full_name: "Sam", phone: "+15125550003" }));
    await drain();
    const at = (h: number) => new Date(`2026-12-04T${h}:00:00Z`);
    const appt = await scheduleAppointment(lead, { kind: "repair" as Appointment["kind"], startsAt: at(18), endsAt: at(20), technicianId: "tech", notifyCustomer: true }, "owner");
    const now = () => ({ ...db.rows("appointments").find((a) => a.id === appt.id) }) as Appointment;
    vi.setSystemTime(new Date(Date.now() + 1000));
    await rescheduleAppointment(now(), at(14), at(16), "owner");
    vi.setSystemTime(new Date(Date.now() + 1000));
    await rescheduleAppointment(now(), at(18), at(20), "owner");
    await drain();
    vi.setSystemTime(new Date("2026-12-03T18:30:00Z"));
    await drain();
    expect(sms(PHONE).filter((b) => /you're booked/.test(b))).toHaveLength(1);
    expect(sms(PHONE).filter((b) => /reminder/.test(b))).toHaveLength(1);
    expect(sms("+15125550003").filter((b) => /New visit for you/.test(b))).toHaveLength(1);
  });
});

describe("a repeat enquiry with the same email but another number", () => {
  it("doesn't count its yes to texts for the old number, and shows the team the new one", async () => {
    const o = await org();
    const { lead } = await captureEnquiry(o, { name: "Maria", phone: PHONE, email: "maria@home.test", source: "web_form" });
    await captureEnquiry(o, { phone: "(512) 555-0188", email: "maria@home.test", source: "web_form", smsConsent: true, consentText: "I agree" });
    expect(await loadLead(lead.id)).toMatchObject({ phone: PHONE, sms_consent: false });
    expect((await loadLead(lead.id))!.message).toContain("Also gave this number: (512) 555-0188");
    await captureEnquiry(o, { phone: PHONE, email: "maria@home.test", source: "web_form", smsConsent: true, consentText: "I agree" });
    expect((await loadLead(lead.id))!.sms_consent).toBe(true);
  });
});

describe("the Monday email", () => {
  it("isn't sent about a week before the business joined", async () => {
    vi.setSystemTime(new Date("2026-12-07T15:00:00Z")); // Monday 9:00
    db.rows("organizations")[0].created_at = "2026-12-07T14:30:00Z";
    await sendWeeklySummaries();
    expect(emails).toHaveLength(0);
    db.rows("organizations")[0].created_at = "2026-12-03T14:30:00Z"; // joined during that week
    await sendWeeklySummaries();
    expect(emails).toHaveLength(1);
  });
});
