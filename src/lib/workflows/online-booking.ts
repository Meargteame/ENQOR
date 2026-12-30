/**
 * Booking a visit on the business's own page (/f/{key}/book). It offers the same arrival windows as booking
 * by text and obeys the same limits, so the two can never sell the last place twice.
 *
 * Whoever fills in the page isn't proven to own the phone number, so the page never shows what ENQOR already
 * knows about that number, and never moves or cancels a visit.
 */
import "server-only";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/integrations/email";
import { captureError } from "@/lib/monitoring";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Appointment, Organization } from "@/lib/types";
import { VISIT_KIND, afterBooking, alertTeam, findOpenSlots, hasScheduledVisit } from "./booking";
import { isDanger, smsWindow, type Slot } from "./booking-rules";
import { cancelPendingJobs, captureEnquiry, loadLead, logEvent, scheduleAppointmentMessages, settingsOf, withContactLock, type EnquiryInput } from "./engine";
import { customerEmailSender, formatUsPhone, normalizeEmail } from "./rules";

export const onlineBookingLive = (org: Organization) => {
  const { booking } = settingsOf(org);
  return booking.online && booking.days.length > 0 && booking.windows.length > 0 && !org.automation_paused;
};

export type OnlineBooking =
  | { kind: "booked"; texts: boolean; emailed: boolean }
  /** Someone else took it, or the page was open for a long time. */
  | { kind: "gone" }
  /** Saved as an enquiry for a person: gas or carbon monoxide, or a number that already has a visit. */
  | { kind: "danger" }
  | { kind: "callback" };

const same = (a: Slot) => (b: Slot) => Date.parse(a.startsAt) === Date.parse(b.startsAt) && Date.parse(a.endsAt) === Date.parse(b.endsAt);

export async function bookOnline(org: Organization, input: Omit<EnquiryInput, "source">, picked: Slot): Promise<OnlineBooking> {
  const danger = isDanger(input.message);
  if (!danger && !(await findOpenSlots(org)).some(same(picked))) {
    // The same person pressing the button twice already has this time.
    return (await alreadyTheirs(org, input, picked)) ?? { kind: "gone" };
  }
  const { lead: saved, isNew } = await captureEnquiry(org, { ...input, source: "web_form" });
  if (danger) return { kind: "danger" };
  if (await hasScheduledVisit(saved)) return (await alreadyTheirs(org, input, picked)) ?? { kind: "callback" };

  return withContactLock(org.id, "visit-times", async (): Promise<OnlineBooking> => {
    const lead = (await loadLead(saved.id)) ?? saved;
    if (await hasScheduledVisit(lead)) return (await alreadyTheirs(org, input, picked)) ?? { kind: "callback" };
    const slot = (await findOpenSlots(org)).find(same(picked));
    if (!slot) return { kind: "gone" };
    const kind = VISIT_KIND[lead.service_type] ?? "service";
    const typed = input.address?.trim();
    const { data, error } = await adminDb()
      .from("appointments")
      .insert({
        org_id: org.id,
        lead_id: lead.id,
        customer_id: lead.customer_id ?? null,
        kind,
        starts_at: slot.startsAt,
        ends_at: slot.endsAt,
        note: typed && typed !== lead.address ? `Booked online. Address they gave: ${typed}` : "Booked online",
        notify_customer: true,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(`Could not book the visit: ${error?.message}`);
    const appt = data as Appointment;
    await logEvent(lead, "appointment_booked", { appointment: appt.id, kind, starts_at: appt.starts_at, by: "web" }, "customer");
    await afterBooking(lead, kind, "web");
    // One alert, "booked online", says it all. An urgent lead keeps its usual alert too.
    if (isNew && lead.urgency !== "emergency") await cancelPendingJobs(lead.id, { kinds: ["staff_notify"] }, "the booking alert covers it");
    await alertTeam(org, lead, appt, "visit_booked");
    // The runner checks their yes to texts again before each one goes.
    await scheduleAppointmentMessages(appt, { confirm: true });
    const texts = Boolean(input.smsConsent) && settingsOf(org).texting.live;
    return { kind: "booked", texts, emailed: texts ? false : await confirmByEmail(org, lead.id, input, slot) };
  });
}

/** A second press of the button, or a retry after a lost connection. Only for a visit booked here in the last hour. */
async function alreadyTheirs(org: Organization, input: Omit<EnquiryInput, "source">, picked: Slot): Promise<OnlineBooking | null> {
  const db = adminDb();
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const visits = must(await db.from("appointments").select("lead_id").eq("org_id", org.id).eq("status", "scheduled").eq("starts_at", picked.startsAt).gte("created_at", since).limit(50), "the schedule") as Array<{ lead_id: string }> | null;
  for (const v of visits ?? []) {
    const lead = await loadLead(v.lead_id);
    if (!lead?.phone || lead.phone !== normalized(input.phone)) continue;
    const e = must(await db.from("lead_events").select("data").eq("lead_id", lead.id).eq("type", "appointment_booked").gte("created_at", since).limit(5), "their booking") as Array<{ data: { by?: string } }> | null;
    if (e?.some((x) => x.data.by === "web")) return { kind: "booked", texts: false, emailed: false };
  }
  return null;
}
const normalized = (phone: string | null | undefined) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length === 10 ? `+1${digits}` : `+${digits}`;
};

/** No yes to texts, but an email address: they still get the time in writing. A failure here never undoes the visit. */
async function confirmByEmail(org: Organization, leadId: string, input: Omit<EnquiryInput, "source">, slot: Slot): Promise<boolean> {
  const to = normalizeEmail(input.email);
  if (!to) return false;
  const callUs = org.office_phone ?? org.sms_number;
  const from = customerEmailSender(org, env.defaultEmailFrom());
  const subject = `Your visit is booked: ${org.name}`;
  const text = `You're booked with ${org.name} for ${smsWindow(slot, org.timezone)}.\n\nWe'll arrive some time in that window.${callUs ? ` To change or cancel, call ${formatUsPhone(callUs)}.` : ""}\n\n${org.name}`;
  try {
    const res = await sendEmail({ to, from, subject, text });
    await adminDb().from("messages").insert({ org_id: org.id, lead_id: leadId, direction: "outbound", channel: "email", audience: "customer", to_addr: to, from_addr: from, subject, body: text, status: res.status, provider_id: res.providerId, automated: true });
    return true;
  } catch (e) {
    await captureError(e, { kind: "server", route: "book:email", orgId: org.id });
    return false;
  }
}
