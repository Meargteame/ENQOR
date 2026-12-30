/**
 * Booking a visit by text. A missed caller (or anyone who texts in) replies BOOK, gets up to three open
 * arrival windows, and picks one with a number. The visit goes on the Schedule, the team is alerted, and
 * the customer is asked for their name and address if ENQOR doesn't have it yet.
 *
 *   BOOK → times → "2" → booked → "Dana Whitfield, 12 Oak St" → saved
 *   MORE shows the next times. CHANGE moves a visit the customer booked themselves.
 *
 * Fixed words only: anything else a customer writes goes to a person, exactly as before.
 *
 * Nothing new in the database: what was offered, what was picked and what picking agreed to live in
 * lead_events.data (like voicemail), and the visit is an ordinary row in appointments.
 */
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { isSimulated } from "@/lib/env";
import type { Appointment, ApptKind, Lead, Organization } from "@/lib/types";
import {
  cancelPendingJobs,
  closeTasksForLead,
  enqueue,
  isOptedOut,
  loadLead,
  logEvent,
  notifyTechnician,
  scheduleAppointmentMessages,
  settingsOf,
  withContactLock,
} from "./engine";
import { cleanName, guessServiceType, urgentReason } from "./rules";
import { safetyLine } from "./safety";
import {
  OFFER_HOURS,
  isDanger,
  offerText,
  openSlots,
  parseDetails,
  parsePick,
  pickOffer,
  smsWindow,
  visitConsentText,
  wantsChange,
  wantsMore,
  wantsToBook,
  type Slot,
} from "./booking-rules";

const HOUR = 3_600_000;
const STATE_EVENTS = ["booking_offered", "appointment_booked", "appointment_moved", "booking_details", "safety_line"];
/** The team's alert waits this long, so the address the customer is typing is usually in it. */
const ALERT_DELAY_MS = 3 * 60_000;

type StateEvent = {
  type: string;
  actor: string;
  created_at: string;
  data: { sid?: string; reply?: string; slots?: Slot[]; shown?: string[]; move?: string | null; appointment?: string; reviews?: boolean; full?: boolean; by?: string };
};

export interface BookingReply {
  reply: string;
  /** True when this message is fully dealt with, so the team doesn't need the usual "customer replied" alert. */
  handled: boolean;
}

const bookingLive = (org: Organization) => {
  const s = settingsOf(org);
  return s.booking.enabled && s.booking.windows.length > 0 && s.texting.live && !org.automation_paused;
};

/** Arrival windows with room, counting every scheduled visit (the team's too). `except` is a visit being moved. */
export async function findOpenSlots(org: Organization, opts: { now?: Date; except?: string | null } = {}): Promise<Slot[]> {
  const now = opts.now ?? new Date();
  const { booking } = settingsOf(org);
  const rows = must(
    await adminDb()
      .from("appointments")
      .select("id, starts_at, ends_at")
      .eq("org_id", org.id)
      .eq("status", "scheduled")
      .gte("ends_at", now.toISOString())
      .lt("starts_at", new Date(now.getTime() + (booking.daysAhead + 2) * 24 * HOUR).toISOString()),
    "the schedule",
  ) as Array<{ id: string; starts_at: string; ends_at: string }> | null;
  return openSlots(now, org.timezone, booking, (rows ?? []).filter((r) => r.id !== opts.except));
}

/** Should texts to this customer invite them to book? Only when there's really a time to pick. */
export async function canInviteToBook(org: Organization, lead: Lead): Promise<boolean> {
  if (!bookingLive(org) || lead.automation === "stopped" || lead.urgency === "emergency" || isDanger(lead.message)) return false;
  return !(await hasScheduledVisit(lead)) && (await findOpenSlots(org)).length > 0;
}

/**
 * Reads a customer's text for booking. Null means "not about booking": the message goes to the team as
 * it always has. Called after opt-outs and HELP are dealt with, so those always win.
 */
export async function handleBookingText(org: Organization, leadId: string, msg: { body: string; sid: string }, isNew: boolean): Promise<BookingReply | null> {
  if (!bookingLive(org)) return null;
  const lead = await loadLead(leadId);
  if (!lead?.phone || lead.automation === "stopped" || lead.status === "lost" || (await isOptedOut(org.id, lead.phone))) return null;

  // Gas or carbon monoxide: no booking for a day, just the safety line. The team is alerted as usual.
  if (isDanger(msg.body)) {
    await logEvent(lead, "safety_line", { sid: msg.sid }, "customer");
    return { reply: safetyLine(org), handled: false };
  }

  const all = ((must(
    await adminDb().from("lead_events").select("type, actor, created_at, data").eq("lead_id", lead.id).in("type", STATE_EVENTS).order("created_at", { ascending: false }).limit(20),
    "the booking so far",
  ) ?? []) as StateEvent[]).filter((e) => e.actor === "customer");

  // Twilio sent the same message again: give the same answer, change nothing.
  const again = all.find((e) => e.data.sid === msg.sid && e.data.reply);
  if (again) return { reply: again.data.reply!, handled: true };

  if (all.some((e) => e.type === "safety_line" && Date.now() - new Date(e.created_at).getTime() < 24 * HOUR)) return null;
  const events = all.filter((e) => e.type !== "safety_line");
  const last = events[0];
  const age = last ? Date.now() - new Date(last.created_at).getTime() : Infinity;
  const offer = last?.type === "booking_offered" && age < 7 * 24 * HOUR ? last : null;
  const visit = await upcomingOwnVisit(lead, events);
  if (!visit && (await hasScheduledVisit(lead))) return null; // the team booked it, or it's on an earlier enquiry: a person handles changes

  if (offer) {
    const n = parsePick(msg.body, offer.data.slots?.length ?? 0);
    if (n) {
      if (age > OFFER_HOURS * HOUR) return makeOffer(org, lead, msg, { lead: "those times have passed. These are open now:", move: offer.data.move, again: true });
      return pick(org, lead, msg, offer.data.slots![n - 1]!, offer.data.move ?? null, reviewsPromised(events));
    }
    if (wantsMore(msg.body)) return makeOffer(org, lead, msg, { lead: "more times:", shown: offer.data.shown, move: offer.data.move, again: true });
  }

  if (visit) {
    if (wantsChange(msg.body)) return makeOffer(org, lead, msg, { lead: `your visit is ${smsWindow({ startsAt: visit.starts_at, endsAt: visit.ends_at }, org.timezone)}. To move it, pick a new time:`, move: visit.id, again: true });
    if (!lead.address && last?.type !== "booking_details" && age < OFFER_HOURS * HOUR) return saveDetails(org, lead, msg, visit);
    return null;
  }
  if (isDanger(lead.message)) return null;

  // A missed call says nothing about the job, so the first text that does decides which visit gets booked:
  // "a quote for a new furnace" is an estimate, not a service call.
  const about = guessServiceType(msg.body);
  if (lead.service_type === "other" && about !== "other") {
    must(await adminDb().from("leads").update({ service_type: about }).eq("id", lead.id), "the kind of job");
    lead.service_type = about;
  }
  if (wantsToBook(msg.body)) return makeOffer(org, lead, msg, { lead: "pick a visit time." });

  // They described a job a visit would fix, and nobody has picked the conversation up yet: offer times once,
  // on top of the usual alert. Urgent messages are left to the on-call person.
  const { emergencyKeywords } = settingsOf(org);
  const describesJob = ["repair", "replacement", "maintenance"].includes(about);
  const untouched = lead.status === "new" && !lead.first_human_contact_at && !lead.handed_off_at && lead.urgency !== "emergency";
  if (describesJob && untouched && !events.length && !urgentReason(msg.body, emergencyKeywords) && !(await askingQuestions(lead.id))) {
    const r = await makeOffer(org, lead, msg, { lead: "thanks, we've got your message. Want to pick a visit time now?", quietIfFull: true });
    // Their own words still go to the team, so this one isn't "handled". A brand-new lead has its own alert.
    return r && { ...r, handled: isNew };
  }
  return null;
}

/** Questions by text (intake.ts) has started, so this may be an answer. Its last text invites them to book. */
async function askingQuestions(leadId: string): Promise<boolean> {
  const rows = must(await adminDb().from("lead_events").select("type").eq("lead_id", leadId).eq("type", "intake_asked").limit(1), "the questions so far") as unknown[] | null;
  return Boolean(rows?.length);
}

/** The next visit this customer booked themselves by text, if it's still ahead. */
async function upcomingOwnVisit(lead: Lead, events: StateEvent[]): Promise<Appointment | null> {
  const ids = events.filter((e) => e.type === "appointment_booked").map((e) => e.data.appointment).filter((x): x is string => Boolean(x));
  if (!ids.length) return null;
  const rows = must(
    await adminDb().from("appointments").select("*").in("id", ids).eq("lead_id", lead.id).eq("status", "scheduled").gte("starts_at", new Date().toISOString()).order("starts_at", { ascending: true }).limit(1),
    "their visit",
  ) as Appointment[] | null;
  return rows?.[0] ?? null;
}

/** Any visit still ahead for this customer, whoever booked it and on whichever of their enquiries. */
export async function hasScheduledVisit(lead: Lead): Promise<boolean> {
  const q = adminDb().from("appointments").select("id").eq("org_id", lead.org_id).eq("status", "scheduled").gte("starts_at", new Date().toISOString());
  const rows = must(await (lead.customer_id ? q.eq("customer_id", lead.customer_id) : q.eq("lead_id", lead.id)).limit(1), "their visits") as unknown[] | null;
  return Boolean(rows?.length);
}

async function makeOffer(
  org: Organization,
  lead: Lead,
  msg: { sid: string },
  o: { lead: string; shown?: string[]; move?: string | null; quietIfFull?: boolean; again?: boolean },
): Promise<BookingReply | null> {
  const { booking, reviews } = settingsOf(org);
  const open = await findOpenSlots(org, { except: o.move });
  const slots = pickOffer(open, o.shown ?? [], org.timezone);
  if (!slots.length) {
    if (o.quietIfFull) return null;
    // Nothing (more) to pick: a person takes over, so this counts as an ordinary reply to the team.
    return { reply: `${org.name}: ${o.shown?.length ? "those are all the times we can offer by text." : "we have no open times to offer by text right now."} Tell us what day suits you and we'll get back to you.`, handled: false };
  }
  const reply = offerText({ company: org.name, slots, tz: org.timezone, feeNote: booking.feeNote, lead: o.lead, reviews: reviews.enabled, again: o.again });
  await logEvent(lead, "booking_offered", { sid: msg.sid, reply, slots, shown: [...(o.shown ?? []), ...slots.map((s) => s.startsAt)], move: o.move ?? null, full: !o.again, reviews: reviews.enabled }, "customer");
  return { reply, handled: true };
}

/** Did the list they first got say they'd also be asked how it went? Only that wording counts as a yes to it. */
const reviewsPromised = (events: StateEvent[]) => Boolean(events.find((e) => e.type === "booking_offered" && e.data.full)?.data.reviews);

export const VISIT_KIND: Partial<Record<Lead["service_type"], ApptKind>> = { replacement: "estimate", maintenance: "maintenance" };

/** Puts the picked time on the schedule, unless someone else got it first. One booking at a time per business. */
async function pick(org: Organization, lead: Lead, msg: { sid: string }, slot: Slot, move: string | null, promised: boolean): Promise<BookingReply | null> {
  return withContactLock(org.id, "visit-times", async () => {
    const db = adminDb();
    // A retry after a failure part way: the visit may already be there.
    const mine = must(await db.from("appointments").select("*").eq("lead_id", lead.id).eq("status", "scheduled").eq("starts_at", slot.startsAt).limit(1), "their visits") as Appointment[] | null;
    let appt = mine?.[0] ?? null;
    if (!appt) {
      const free = (await findOpenSlots(org, { except: move })).some((s) => s.startsAt === slot.startsAt && s.endsAt === slot.endsAt);
      if (!free) return makeOffer(org, lead, msg, { lead: "sorry, that time has just gone. These are open:", move, again: true });
    }

    if (move) return moveVisit(org, lead, msg, slot, move);

    const kind = VISIT_KIND[lead.service_type] ?? "service";
    if (!appt) {
      const { data, error } = await db
        .from("appointments")
        .insert({
          org_id: org.id,
          lead_id: lead.id,
          customer_id: lead.customer_id ?? null,
          kind,
          starts_at: slot.startsAt,
          ends_at: slot.endsAt,
          note: "Booked by text",
          notify_customer: true,
        })
        .select("*")
        .single();
      if (error || !data) throw new Error(`Could not book the visit: ${error?.message}`);
      appt = data as Appointment;
    }
    const when = smsWindow(slot, org.timezone);
    const reply = lead.address
      ? `${org.name}: you're booked for ${when}. Reply CHANGE to move it.`
      : `${org.name}: you're booked for ${when}. What name and address should we come to?`;
    await logEvent(
      lead,
      "appointment_booked",
      { appointment: appt.id, kind: appt.kind, starts_at: appt.starts_at, by: "text", sid: msg.sid, reply, consent_text: visitConsentText(promised), reviews: promised },
      "customer",
    );
    await afterBooking(lead, kind);
    await alertTeam(org, lead, appt, "visit_booked");
    await scheduleAppointmentMessages(appt, { confirm: false });
    return { reply, handled: true };
  });
}

/**
 * The lead moves on by itself: booked, or "qualified" when the visit is only to give a quote. Nobody spoke
 * to them, so "first person to reach them" stays empty and Reports don't count it as the team's speed.
 * An urgent lead keeps its 10-minute clock: a visit on Thursday doesn't replace a call tonight.
 */
export async function afterBooking(lead: Lead, kind: ApptKind, by: "text" | "phone" | "web" = "text") {
  if (lead.urgency === "emergency" || !["new", "contacted", "qualified"].includes(lead.status)) return;
  const status = kind === "estimate" ? "qualified" : "booked";
  if (lead.status !== status) {
    await adminDb().from("leads").update({ status, ...(status === "booked" ? { booked_at: new Date().toISOString() } : {}) }).eq("id", lead.id);
    await logEvent(lead, "status_changed", { from: lead.status, to: status, by }, "customer");
  }
  await cancelPendingJobs(lead.id, { kinds: ["sla_check"] }, `booked a visit by ${by}`);
  await cancelPendingJobs(lead.id, { purposes: ["ack", "missed_call", "followup"] }, `booked a visit by ${by}`);
  await closeTasksForLead(lead, null);
}

async function moveVisit(org: Organization, lead: Lead, msg: { sid: string }, slot: Slot, visitId: string): Promise<BookingReply | null> {
  const appt = must(await adminDb().from("appointments").select("*").eq("id", visitId).eq("lead_id", lead.id).maybeSingle(), "their visit") as Appointment | null;
  if (!appt || appt.status !== "scheduled") return null; // the team changed it meanwhile: a person answers
  const next: Appointment = { ...appt, starts_at: slot.startsAt, ends_at: slot.endsAt };
  must(await adminDb().from("appointments").update({ starts_at: next.starts_at, ends_at: next.ends_at }).eq("id", appt.id), "their visit");
  // As in rescheduleAppointment: nothing queued for the old time may survive a move away and back.
  await adminDb().from("jobs").update({ status: "cancelled", result: "visit moved" }).eq("lead_id", lead.id).eq("status", "pending").eq("payload->>appointmentId", appt.id);
  const reply = `${org.name}: done, your visit is now ${smsWindow(slot, org.timezone)}. Reply CHANGE to move it.`;
  await logEvent(lead, "appointment_moved", { appointment: appt.id, from: appt.starts_at, to: next.starts_at, by: "text", sid: msg.sid, reply }, "customer");
  await alertTeam(org, lead, next, "visit_moved", msg.sid);
  await notifyTechnician(next, null, msg.sid);
  await scheduleAppointmentMessages(next, { confirm: false, move: msg.sid });
  return { reply, handled: true };
}

export async function alertTeam(org: Organization, lead: Lead, appt: Appointment, reason: "visit_booked" | "visit_moved", move = "") {
  await enqueue({
    orgId: org.id,
    leadId: lead.id,
    kind: "staff_notify",
    payload: { reason, appointmentId: appt.id, startsAt: appt.starts_at },
    runAt: new Date(Date.now() + (reason === "visit_booked" && lead.urgency !== "emergency" && !lead.address ? ALERT_DELAY_MS : 0)),
    dedupeKey: `notify:${reason}:${appt.id}:${move || appt.starts_at}`,
  });
}

/** The reply to "What name and address?". A question or anything that isn't an address goes to a person. */
async function saveDetails(org: Organization, lead: Lead, msg: { body: string; sid: string }, visit: Appointment): Promise<BookingReply | null> {
  const got = parseDetails(msg.body);
  if (!got) return null;
  const name = lead.name ? null : cleanName(got.name);
  must(await adminDb().from("leads").update({ address: got.address, ...(name ? { name } : {}) }).eq("id", lead.id), "their address");
  if (lead.customer_id) {
    const c = must(await adminDb().from("customers").select("name, address").eq("id", lead.customer_id).maybeSingle(), "their record") as { name: string | null; address: string | null } | null;
    const patch = { ...(c && !c.address ? { address: got.address } : {}), ...(c && !c.name && name ? { name } : {}) };
    if (Object.keys(patch).length) must(await adminDb().from("customers").update(patch).eq("id", lead.customer_id), "their record");
  }
  const reply = `${org.name}: thank you. See you ${smsWindow({ startsAt: visit.starts_at, endsAt: visit.ends_at }, org.timezone)}. Reply CHANGE to move it.`;
  await logEvent(lead, "booking_details", { sid: msg.sid, reply, appointment: visit.id }, "customer");
  return { reply, handled: true };
}

/**
 * What a customer agreed to by picking a time: texts about that one visit (and, when the offer said so, one
 * message about how it went). It never covers follow-ups, quotes or anything else.
 */
export async function visitTextConsent(leadId: string, appointmentId: string): Promise<{ visit: boolean; review: boolean }> {
  const rows = (must(await adminDb().from("lead_events").select("type, actor, data").eq("lead_id", leadId).in("type", ["appointment_booked", "visit_texts_agreed"]), "what they agreed to") ?? []) as StateEvent[];
  const mine = rows.filter((e) => e.actor === "customer" && e.data.appointment === appointmentId);
  const own = mine.find((e) => e.type === "appointment_booked");
  // Booking on a call or on the web page says nothing about texts: that takes its own yes, asked out loud or ticked.
  const agreed = own?.data.by === "phone" || own?.data.by === "web" ? mine.some((e) => e.type === "visit_texts_agreed") : Boolean(own);
  return { visit: agreed, review: Boolean(own?.data.reviews) };
}

/**
 * Books a time the caller said yes to on the phone (AI answering). Null when someone else got it first.
 * The team hears about it in the call's own summary, and no text goes out until allowVisitTexts.
 */
export async function bookByPhone(org: Organization, lead: Lead, slot: Slot, callSid: string): Promise<Appointment | null> {
  return withContactLock(org.id, "visit-times", async () => {
    const db = adminDb();
    const mine = must(await db.from("appointments").select("*").eq("lead_id", lead.id).eq("status", "scheduled").eq("starts_at", slot.startsAt).limit(1), "their visits") as Appointment[] | null;
    if (mine?.[0]) return mine[0];
    if (!(await findOpenSlots(org)).some((s) => s.startsAt === slot.startsAt && s.endsAt === slot.endsAt)) return null;
    const kind = VISIT_KIND[lead.service_type] ?? "service";
    const { data, error } = await db
      .from("appointments")
      .insert({ org_id: org.id, lead_id: lead.id, customer_id: lead.customer_id ?? null, kind, starts_at: slot.startsAt, ends_at: slot.endsAt, note: "Booked on a call with the AI assistant", notify_customer: true })
      .select("*")
      .single();
    if (error || !data) throw new Error(`Could not book the visit: ${error?.message}`);
    const appt = data as Appointment;
    await logEvent(lead, "appointment_booked", { appointment: appt.id, kind: appt.kind, starts_at: appt.starts_at, by: "phone", call_sid: callSid }, "customer");
    await afterBooking(lead, kind, "phone");
    return appt;
  });
}

/** The caller said yes to texts about their visit: keeps the exact question they answered, then sends them. */
export async function allowVisitTexts(lead: Lead, appointmentId: string, question: string) {
  await logEvent(lead, "visit_texts_agreed", { appointment: appointmentId, consent_text: question, by: "phone" }, "customer");
  const appt = must(await adminDb().from("appointments").select("*").eq("id", appointmentId).eq("lead_id", lead.id).maybeSingle(), "their visit") as Appointment | null;
  if (appt) await scheduleAppointmentMessages(appt, { confirm: true });
}

/** Saves the answer Twilio is about to deliver, so the conversation shows both sides. Safe to repeat. */
export async function recordReply(org: Organization, lead: Pick<Lead, "id" | "phone">, sid: string, body: string) {
  const { error } = await adminDb()
    .from("messages")
    .upsert(
      { org_id: org.id, lead_id: lead.id, direction: "outbound", channel: "sms", audience: "customer", to_addr: lead.phone, from_addr: org.sms_number, body, status: isSimulated() ? "simulated" : "sent", provider_id: `reply:${sid}`, automated: true },
      { onConflict: "provider_id", ignoreDuplicates: true },
    );
  if (error) console.error("booking reply not recorded", error);
}
