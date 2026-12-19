/**
 * FIX-LIST P2: resuming restarts follow-ups (L-1), phone extensions are kept (L-2), moving a visit
 * back confirms it again (L-3), previews refuse unsigned webhooks (L-5), the email sender (L-7, L-8)
 * and the constant-time secret check (L-7).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import { captureEnquiry, loadLead, loadOrg, rescheduleAppointment, scheduleAppointment, setAutomation } from "@/lib/workflows/engine";
import { cleanEmailSender, customerEmailSender, normalizePhone, phoneExtension } from "@/lib/workflows/rules";
import { acceptsUnsignedWebhooks } from "@/lib/env";
import { bearerMatches } from "@/lib/http/secret";
import type { Appointment } from "@/lib/types";

const ORG_ID = "org-1";
const OWNER = "user-owner";
const CUSTOMER = "+15125550142";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 America/Chicago
const HOUR = 3_600_000;

const org = () => loadOrg(ORG_ID);
const jobs = (pred: (j: Row) => boolean) => db.rows("jobs").filter(pred);
const pendingFollowups = () => jobs((j) => j.status === "pending" && j.payload?.purpose === "followup");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WED_10AM);
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: "+15125550199", office_phone: "+15125550100", public_key: "pk_test" }),
  );
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: OWNER, role: "owner", phone: "+15125550001", email: "owner@rivera.test", on_call: true }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function newLead() {
  const { lead } = await captureEnquiry(await org(), { name: "Jane", phone: CUSTOMER, message: "AC noise", source: "web_form", smsConsent: true });
  return lead;
}

describe("resuming a paused lead restarts its follow-ups (L-1)", () => {
  it("brings back the cancelled step at its original time when that's still ahead", async () => {
    const lead = await newLead();
    const original = pendingFollowups()[0]!.run_at;
    await setAutomation(lead, "paused", OWNER);
    expect(pendingFollowups()).toHaveLength(0);

    await setAutomation((await loadLead(lead.id))!, "active", OWNER);
    expect(pendingFollowups()).toHaveLength(1);
    expect(pendingFollowups()[0]!.run_at).toBe(original);
  });

  it("an overdue step goes out an hour after resuming, not instantly, and pausing twice doesn't double it", async () => {
    const lead = await newLead();
    await setAutomation(lead, "paused", OWNER);
    vi.setSystemTime(new Date(WED_10AM.getTime() + 48 * HOUR));
    await setAutomation((await loadLead(lead.id))!, "active", OWNER);
    await setAutomation((await loadLead(lead.id))!, "paused", OWNER);
    await setAutomation((await loadLead(lead.id))!, "active", OWNER);
    expect(pendingFollowups()).toHaveLength(1);
    expect(Date.parse(pendingFollowups()[0]!.run_at)).toBeGreaterThanOrEqual(Date.now() + HOUR - 1000);
  });

  it("doesn't resend a step that already went out", async () => {
    const lead = await newLead();
    const step = pendingFollowups()[0]!;
    step.status = "done";
    await setAutomation(lead, "paused", OWNER);
    await setAutomation((await loadLead(lead.id))!, "active", OWNER);
    expect(pendingFollowups()).toHaveLength(0);
  });
});

describe("phone extensions (L-2)", () => {
  it("keeps the number usable and the extension in the message", async () => {
    expect(normalizePhone("(512) 555-0142 ext. 3")).toBe("+15125550142");
    expect(normalizePhone("512-555-0142 x12")).toBe("+15125550142");
    expect(phoneExtension("512-555-0142 x12")).toBe("12");
    expect(phoneExtension("512-555-0142")).toBeNull();
    const { lead } = await captureEnquiry(await org(), { name: "Jane", phone: "512 555 0142 extension 4", message: "AC noise", source: "web_form" });
    expect(lead.phone).toBe(CUSTOMER);
    expect(lead.message).toBe("AC noise\nPhone extension: 4");
  });
});

describe("moving a visit away and back (L-3)", () => {
  it("confirms the original time again", async () => {
    const lead = await newLead();
    const start = new Date(WED_10AM.getTime() + 72 * HOUR);
    const end = new Date(start.getTime() + 2 * HOUR);
    const appt0 = await scheduleAppointment(lead, { kind: "service", startsAt: start, endsAt: end, notifyCustomer: true }, OWNER);
    const confirms = () => jobs((j) => j.payload?.template === "appt_confirm_sms");
    expect(confirms()).toHaveLength(1);

    const later = new Date(start.getTime() + 24 * HOUR);
    vi.setSystemTime(new Date(WED_10AM.getTime() + 60_000));
    await rescheduleAppointment(appt0, later, new Date(later.getTime() + 2 * HOUR), OWNER);
    const appt1 = db.rows("appointments")[0] as Appointment;
    vi.setSystemTime(new Date(WED_10AM.getTime() + 120_000));
    await rescheduleAppointment(appt1, start, end, OWNER);
    expect(confirms()).toHaveLength(3);

    // Submitting the same time again is a no-op.
    const appt2 = db.rows("appointments")[0] as Appointment;
    await rescheduleAppointment(appt2, start, end, OWNER);
    expect(confirms()).toHaveLength(3);
  });
});

describe("previews refuse unsigned webhooks (L-5)", () => {
  it("demo mode trusts unsigned webhooks locally, but not on a Vercel preview unless allowed", () => {
    vi.stubEnv("SMS_PROVIDER", "simulated");
    vi.stubEnv("VERCEL_ENV", "");
    expect(acceptsUnsignedWebhooks()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(acceptsUnsignedWebhooks()).toBe(false);
    vi.stubEnv("ALLOW_UNSIGNED_WEBHOOKS", "true");
    expect(acceptsUnsignedWebhooks()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(acceptsUnsignedWebhooks()).toBe(false);
  });
});

describe("email sender (L-7, L-8)", () => {
  it("cleans a typed sender and refuses junk", () => {
    expect(cleanEmailSender('"Rivera Heating" <Hello@RiveraHVAC.com>')).toBe("Rivera Heating <hello@riverahvac.com>");
    expect(cleanEmailSender("hello@riverahvac.com")).toBe("hello@riverahvac.com");
    expect(cleanEmailSender("Rivera Heating")).toBeNull();
  });
  it("a business without its own sender sends under its own name on ENQOR's address", () => {
    expect(customerEmailSender({ name: "Rivera Heating & Air", email_from: null }, "ENQOR <alerts@enqor.site>")).toBe("Rivera Heating & Air <alerts@enqor.site>");
    expect(customerEmailSender({ name: "Rivera", email_from: "Rivera <hi@rivera.com>" }, "ENQOR <alerts@enqor.site>")).toBe("Rivera <hi@rivera.com>");
  });
});

describe("cron secret (L-7)", () => {
  it("matches only the exact bearer token, and never without a secret", () => {
    expect(bearerMatches("Bearer s3cret", "s3cret")).toBe(true);
    expect(bearerMatches("Bearer s3cre", "s3cret")).toBe(false);
    expect(bearerMatches(null, "s3cret")).toBe(false);
    expect(bearerMatches("Bearer ", "")).toBe(false);
    expect(bearerMatches("Bearer undefined", undefined)).toBe(false);
  });
});
