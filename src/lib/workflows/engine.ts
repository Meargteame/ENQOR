import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings, type OrgSettings } from "@/lib/settings";
import type {
  Appointment,
  ApptKind,
  ApptStatus,
  Customer,
  DeclineReason,
  Job,
  JobPayload,
  Lead,
  LeadSource,
  LeadStatus,
  Organization,
  Quote,
  QuoteOption,
  ServiceType,
  Task,
  TaskKind,
} from "@/lib/types";
import {
  addBusinessMinutes,
  cleanName,
  formatUsPhone,
  isBareStopKeyword,
  isHelpKeyword,
  isOnlyStopRequest,
  isTextableNumber,
  isWithheldNumber,
  isBusinessOpen,
  nextOpenTime,
  guessServiceType,
  normalizeEmail,
  normalizePhone,
  phoneExtension,
  parseEmailAddress,
  parseOptOut,
  quoteHigh,
  quoteLow,
  scheduledOnCall,
  stripQuotedReply,
  urgentReason,
} from "./rules";
import { sendSms } from "@/lib/integrations/sms";
import { emitIntegrationEvent } from "@/lib/integrations/events";
import { UserError } from "@/lib/errors";
import { env } from "@/lib/env";
import { must } from "@/lib/supabase/must";
import { captureError } from "@/lib/monitoring";
import { orgIdForAdNumber, recordOrigin, type OriginHint } from "@/lib/ad-sources";
import { realCaller } from "./call-screening";
import { handleBookingText, recordReply } from "./booking";
import { handleIntakeText } from "./intake";
import { mediaPlaceholder, savePhotos, type Media } from "./photos";
import { queueReviewRequest } from "./reviews";
import { DANGER_REASON, safetyReply } from "./safety";
import { assertNoOpenPlan, lastPlanReminder, planAnswered, planDeclined, planStopped, planVisitDone } from "./plans";
import { isPlainYes } from "@/lib/winback-rules";
import { isBlocked } from "./spam-calls";
import { isDanger } from "./booking-rules";
import { lastWinback, winbackAnswered, winbackDeclined, winbackStopped } from "./winback";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DUPLICATE_WINDOW_DAYS = 30;

// ---------------------------------------------------------------------------
// Loading and logging
// ---------------------------------------------------------------------------
export async function loadOrg(orgId: string): Promise<Organization> {
  const { data, error } = await adminDb().from("organizations").select("*").eq("id", orgId).single();
  if (error || !data) throw new Error(`Organization ${orgId} not found`);
  return data as Organization;
}

export async function loadOrgByNumber(number: string): Promise<Organization | null> {
  const { data, error } = await adminDb().from("organizations").select("*").eq("sms_number", number).maybeSingle();
  // "Couldn't look" must not read as "no such business": the error makes Twilio use the number's backup.
  if (error) throw new Error(`Could not look up ${number}: ${error.message}`);
  if (data) return data as Organization;
  // Not a main number: maybe one they use for an ad (Integrations → Ad tracking).
  const orgId = await orgIdForAdNumber(number);
  return orgId ? loadOrg(orgId) : null;
}

export async function loadOrgByKey(publicKey: string): Promise<Organization | null> {
  const { data } = await adminDb().from("organizations").select("*").eq("public_key", publicKey).maybeSingle();
  return (data as Organization) ?? null;
}

/** Null only when the lead really isn't there (deleted). Throws when the database can't say. */
export async function loadLead(leadId: string): Promise<Lead | null> {
  return (must(await adminDb().from("leads").select("*").eq("id", leadId).maybeSingle(), "the lead") as Lead) ?? null;
}

export function settingsOf(org: Organization): OrgSettings {
  return resolveSettings(org.settings);
}

export async function logEvent(
  lead: Pick<Lead, "id" | "org_id">,
  type: string,
  data: Record<string, unknown> = {},
  actor: "system" | "user" | "customer" = "system",
  actorUserId: string | null = null,
) {
  const { error } = await adminDb().from("lead_events").insert({
    org_id: lead.org_id,
    lead_id: lead.id,
    type,
    actor,
    actor_user_id: actorUserId,
    data,
  });
  if (error) {
    console.error("logEvent failed", error);
    return;
  }
  // Outgoing webhooks (Zapier, Make, CRMs): queue a delivery for each subscribed endpoint. Never
  // throws; the every-minute cron sends and retries what's queued.
  await emitIntegrationEvent(lead, type, data);
  if (type === "created") await queueCrmPushes(lead);
}

/**
 * R-4: a new lead goes to every CRM the business connected (Housecall Pro, Jobber), 2 minutes later
 * so a voicemail left on the missed call makes it into the notes. See src/lib/integrations/crm.ts.
 */
async function queueCrmPushes(lead: Pick<Lead, "id" | "org_id">) {
  try {
    const { data } = await adminDb().from("integration_credentials").select("provider").eq("org_id", lead.org_id).in("provider", ["housecallpro", "jobber"]);
    for (const { provider } of (data ?? []) as Array<{ provider: "housecallpro" | "jobber" }>) {
      await enqueue({
        orgId: lead.org_id,
        leadId: lead.id,
        kind: "crm_push",
        payload: { provider },
        runAt: new Date(Date.now() + 2 * 60_000),
        dedupeKey: `crm:${provider}:${lead.id}`,
      });
    }
  } catch (e) {
    console.error("couldn't queue CRM push", e);
  }
}

export async function raiseAlert(a: {
  orgId: string;
  leadId?: string | null;
  jobId?: string | null;
  severity?: "info" | "warning" | "error";
  kind: string;
  message: string;
}) {
  await adminDb().from("alerts").insert({
    org_id: a.orgId,
    lead_id: a.leadId ?? null,
    job_id: a.jobId ?? null,
    severity: a.severity ?? "error",
    kind: a.kind,
    message: a.message,
  });
}

// ---------------------------------------------------------------------------
// Job queue
// ---------------------------------------------------------------------------
export async function enqueue(j: {
  orgId: string;
  leadId?: string | null;
  kind: Job["kind"];
  payload: JobPayload;
  runAt?: Date;
  dedupeKey?: string;
}) {
  const row = {
    org_id: j.orgId,
    lead_id: j.leadId ?? null,
    kind: j.kind,
    payload: j.payload,
    run_at: (j.runAt ?? new Date()).toISOString(),
    dedupe_key: j.dedupeKey ?? null,
  };
  // Duplicate webhook deliveries produce the same dedupe key and are ignored.
  const { error } = j.dedupeKey
    ? await adminDb().from("jobs").upsert(row, { onConflict: "dedupe_key", ignoreDuplicates: true })
    : await adminDb().from("jobs").insert(row);
  if (error) throw new Error(`enqueue failed: ${error.message}`);
}

type Purpose = NonNullable<JobPayload["purpose"]>;

/** Cancels pending automated jobs for a lead. */
export async function cancelPendingJobs(
  leadId: string,
  filter: { purposes?: Purpose[]; kinds?: Job["kind"][] },
  reason: string,
) {
  let q = adminDb().from("jobs").select("id, kind, payload").eq("lead_id", leadId).eq("status", "pending");
  if (filter.kinds) q = q.in("kind", filter.kinds);
  const { data } = await q;
  const ids = (data ?? [])
    .filter((j) => !filter.purposes || (j.kind === "customer_message" && filter.purposes.includes(j.payload?.purpose)))
    .map((j) => j.id);
  if (ids.length) {
    await adminDb().from("jobs").update({ status: "cancelled", result: reason }).in("id", ids).eq("status", "pending");
  }
  return ids.length;
}

const FOLLOWUP_PURPOSES: Purpose[] = ["followup", "quote_followup"];

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------
export interface EnquiryInput {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  message?: string | null;
  serviceType?: ServiceType | null;
  source: LeadSource;
  smsConsent?: boolean;
  consentText?: string | null;
  consentSource?: string | null;
  /** How they reached us, to work out which ad it was. */
  origin?: OriginHint;
  /** The team opened this for a customer they already have: use that record, and don't message the customer. */
  customerId?: string;
  byTeam?: string;
}

/**
 * PostgREST "or" filter for "same phone OR same email". Values are quoted so a crafted email can't
 * add conditions of its own and match someone else's lead (FIX-LIST S-5).
 */
function matchPhoneOrEmail(phone: string | null, email: string | null): string {
  const q = (v: string) => `"${v.replace(/["\\]/g, (c) => `\\${c}`)}"`;
  return [phone ? `phone.eq.${q(phone)}` : null, email ? `email.eq.${q(email)}` : null].filter(Boolean).join(",");
}

async function findRecentOpenLead(orgId: string, phone: string | null, email: string | null): Promise<Lead | null> {
  if (!phone && !email) return null;
  const since = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 24 * HOUR).toISOString();
  const ors = matchPhoneOrEmail(phone, email);
  const { data } = await adminDb()
    .from("leads")
    .select("*")
    .eq("org_id", orgId)
    .gte("created_at", since)
    .not("status", "in", "(booked,lost)")
    .or(ors)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0] as Lead) ?? null;
}

/**
 * Finds the customer this contact belongs to (same phone or email in the business), filling in any
 * details the customer record is missing, or creates a new customer. Returns the customer id.
 */
export async function resolveCustomer(
  orgId: string,
  contact: { name?: string | null; phone: string | null; email: string | null; address?: string | null },
): Promise<string> {
  const db = adminDb();
  let match: Customer | null = null;
  if (contact.phone || contact.email) {
    const ors = matchPhoneOrEmail(contact.phone, contact.email);
    const { data } = await db.from("customers").select("*").eq("org_id", orgId).or(ors).order("created_at", { ascending: true }).limit(1);
    match = (data?.[0] as Customer) ?? null;
  }
  if (match) {
    const patch: Partial<Customer> = {};
    if (!match.name && contact.name?.trim()) patch.name = contact.name.trim();
    if (!match.phone && contact.phone) patch.phone = contact.phone;
    if (!match.email && contact.email) patch.email = contact.email;
    if (!match.address && contact.address?.trim()) patch.address = contact.address.trim();
    if (Object.keys(patch).length) await db.from("customers").update(patch).eq("id", match.id);
    return match.id;
  }
  const { data, error } = await db
    .from("customers")
    .insert({ org_id: orgId, name: contact.name?.trim() || null, phone: contact.phone, email: contact.email, address: contact.address?.trim() || null })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not create customer: ${error?.message}`);
  return (data as { id: string }).id;
}

/**
 * Records an enquiry. A repeat enquiry from the same phone/email within 30 days
 * (while the lead is still open) is merged into the existing lead instead of
 * creating a duplicate, and staff are re-notified.
 */
/**
 * Runs fn while holding a short lock on one contact (phone, or email), so two near-simultaneous
 * requests from the same person can't both create a lead (FIX-LIST B-7). The second waits for the
 * first, then finds its lead. Fails open: after ~5 s, or if the database can't answer, fn runs anyway.
 */
export async function withContactLock<T>(orgId: string, contact: string | null, fn: () => Promise<T>): Promise<T> {
  if (!contact) return fn();
  let held = false;
  for (let i = 0; i < 20 && !held; i++) {
    try {
      const { data, error } = await adminDb().rpc("acquire_contact_lock", { p_org: orgId, p_contact: contact, p_seconds: 15 });
      if (error) break;
      held = data === true;
    } catch {
      break;
    }
    if (!held) await new Promise((r) => setTimeout(r, 250));
  }
  try {
    return await fn();
  } finally {
    if (held) {
      await Promise.resolve(adminDb().rpc("release_contact_lock", { p_org: orgId, p_contact: contact })).catch(() => undefined);
    }
  }
}

export async function captureEnquiry(org: Organization, input: EnquiryInput): Promise<{ lead: Lead; isNew: boolean }> {
  const contact = normalizePhone(input.phone) ?? normalizeEmail(input.email);
  const res = await withContactLock(org.id, contact, () => captureEnquiryNow(org, input));
  await recordOrigin(res.lead, input.origin);
  return res;
}

async function captureEnquiryNow(org: Organization, input: EnquiryInput): Promise<{ lead: Lead; isNew: boolean }> {
  input = { ...input, name: cleanName(input.name) };
  // The number is saved without its extension (it couldn't be texted with one), so keep the extension in the message (L-2).
  const ext = phoneExtension(input.phone);
  if (ext) input.message = [input.message, `Phone extension: ${ext}`].filter(Boolean).join("\n");
  const settings = settingsOf(org);
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email);
  const text = [input.message, input.serviceType].filter(Boolean).join(" ");
  const serviceType = input.serviceType ?? guessServiceType(input.message);
  const emergency =
    urgentReason(text, settings.emergencyKeywords) !== null || serviceType === "no_heat" || serviceType === "no_cool";
  const now = new Date().toISOString();

  const existing = await findRecentOpenLead(org.id, phone, email);
  if (existing) {
    const patch: Partial<Lead> = {};
    if (!existing.name && input.name) patch.name = input.name;
    if (!existing.phone && phone) patch.phone = phone;
    if (!existing.email && email) patch.email = email;
    if (!existing.address && input.address) patch.address = input.address;
    // Matched by email but with another number: the lead keeps its number, and the team sees the new one.
    const otherPhone = phone && existing.phone && phone !== existing.phone ? phone : null;
    const said = [input.message, otherPhone ? `Also gave this number: ${formatUsPhone(otherPhone)}` : null].filter(Boolean).join("\n");
    if (said) patch.message = existing.message ? `${existing.message}\n---\n${said}` : said;
    if (emergency && existing.urgency !== "emergency") patch.urgency = "emergency";
    if (!existing.customer_id) {
      patch.customer_id = await resolveCustomer(org.id, { name: input.name ?? existing.name, phone: phone ?? existing.phone, email: email ?? existing.email, address: input.address ?? existing.address });
    }
    // A yes to texts is for the number it was given with, not for the one already on the lead.
    if (input.smsConsent && !existing.sms_consent && !otherPhone) {
      Object.assign(patch, {
        sms_consent: true,
        sms_consent_at: now,
        consent_text: input.consentText ?? null,
        consent_source: input.consentSource ?? input.source,
      });
    }
    const { data } = await adminDb().from("leads").update(patch).eq("id", existing.id).select("*").single();
    const lead = (data as Lead) ?? existing;
    await logEvent(lead, "duplicate_enquiry", { source: input.source, message: input.message ?? null }, "customer");
    if (patch.urgency) await startUrgentClock(lead, { word: urgentReason(text, settings.emergencyKeywords) ?? serviceType, channel: input.source });
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "staff_notify",
      payload: { reason: "new_lead" },
      dedupeKey: `notify:repeat:${lead.id}:${Math.floor(Date.now() / (10 * 60_000))}`,
    });
    return { lead, isNew: false };
  }

  const customerId = input.customerId ?? (await resolveCustomer(org.id, { name: input.name, phone, email, address: input.address }));
  const assignee =
    settings.assignment.mode === "balanced"
      ? await pickAssignee(org, { urgent: emergency, open: isBusinessOpen(new Date(), org.timezone, settings.businessHours) })
      : null;
  const { data, error } = await adminDb()
    .from("leads")
    .insert({
      org_id: org.id,
      customer_id: customerId,
      assigned_to: assignee,
      assigned_at: assignee ? now : null,
      name: input.name?.trim() || null,
      phone,
      email,
      address: input.address?.trim() || null,
      message: input.message?.trim() || null,
      source: input.source,
      service_type: serviceType,
      urgency: emergency ? "emergency" : "normal",
      sms_consent: Boolean(input.smsConsent),
      sms_consent_at: input.smsConsent ? now : null,
      consent_text: input.smsConsent ? input.consentText ?? null : null,
      consent_source: input.smsConsent ? input.consentSource ?? input.source : null,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(`Could not create lead: ${error?.message}`);
  const lead = data as Lead;
  await logEvent(lead, "created", { source: input.source, urgency: lead.urgency }, input.byTeam ? "user" : "customer", input.byTeam);
  if (assignee) await logEvent(lead, "assigned", { to: assignee, auto: true }, "system");
  await scheduleNewLeadWorkflow(org, lead, { skipAck: Boolean(input.byTeam) });
  return { lead, isNew: true };
}

/**
 * An existing lead has just turned urgent (a reply, a voicemail or a repeat enquiry): note why, and if
 * nobody has reached them yet, swap the normal response clock for the 10-minute one. The restarted
 * ladder has its own dedupe keys (FIX-LIST B-2), so calling this twice is harmless.
 */
export async function startUrgentClock(lead: Lead, why: { word: string; channel: string }) {
  await logEvent(lead, "flagged_urgent", why, "system");
  if (lead.status !== "new" || lead.first_human_contact_at || lead.handed_off_at) return;
  await cancelPendingJobs(lead.id, { kinds: ["sla_check"] }, "now urgent: 10-minute target");
  await enqueue({
    orgId: lead.org_id,
    leadId: lead.id,
    kind: "sla_check",
    payload: { level: 1, run: "urgent" },
    runAt: new Date(Date.now() + 10 * 60_000),
    dedupeKey: `sla:urgent:1:${lead.id}`,
  });
}

/** Acknowledgement, staff alert, SLA timer and the follow-up sequence for a new lead. */
export async function scheduleNewLeadWorkflow(org: Organization, lead: Lead, opts: { skipAck?: boolean; assistantCall?: string; noText?: boolean } = {}) {
  const settings = settingsOf(org);
  const created = new Date(lead.created_at);

  await enqueue({
    orgId: org.id,
    leadId: lead.id,
    kind: "staff_notify",
    payload: { reason: lead.source === "missed_call" ? "missed_call" : "new_lead", ...(opts.noText ? { noText: true } : {}), ...holdFor(opts.assistantCall).payload },
    runAt: holdFor(opts.assistantCall).runAt,
    dedupeKey: `notify:new:${lead.id}`,
  });

  if (!opts.skipAck) {
    // SMS acknowledgement: customer texted us, or ticked the SMS consent box.
    if (lead.phone && (lead.sms_consent || lead.source === "sms")) {
      await enqueue({
        orgId: org.id,
        leadId: lead.id,
        kind: "customer_message",
        payload: { channel: "sms", purpose: "ack" },
        dedupeKey: `ack:sms:${lead.id}`,
      });
    }
    if (lead.email) {
      await enqueue({
        orgId: org.id,
        leadId: lead.id,
        kind: "customer_message",
        payload: { channel: "email", purpose: "ack", template: "ack_email" },
        dedupeKey: `ack:email:${lead.id}`,
      });
    }
  }

  // SLA timer only counts business-open minutes; emergencies always get 10 real minutes.
  const slaAt =
    lead.urgency === "emergency"
      ? new Date(created.getTime() + 10 * 60_000)
      : addBusinessMinutes(created, org.timezone, settings.businessHours, settings.slaMinutes);
  await enqueue({
    orgId: org.id,
    leadId: lead.id,
    kind: "sla_check",
    payload: { level: 1 },
    runAt: slaAt,
    dedupeKey: `sla:1:${lead.id}`,
  });

  if (settings.sequences.newLead.enabled) {
    for (const [i, step] of settings.sequences.newLead.steps.entries()) {
      await enqueue({
        orgId: org.id,
        leadId: lead.id,
        kind: "customer_message",
        payload: { channel: step.channel, purpose: "followup", template: step.template, sequence: "newLead", step: i },
        runAt: new Date(created.getTime() + step.afterHours * HOUR),
        dedupeKey: `seq:newLead:${lead.id}:${i}`,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Phone events
// ---------------------------------------------------------------------------
type MissedCall = { callSid: string; from: string; to: string; dialStatus: string; durationS?: number | null; simulated?: boolean; ownLine?: boolean; /** The AI assistant is taking this call, so texts and alerts wait for it. */ assistant?: boolean; /** An older call made a lead by hand: too late for "sorry we missed you". */ noText?: boolean };

/** While the AI assistant is on the phone, the missed-call text and alert wait: the runner asks how it went. */
const holdFor = (callSid: string | undefined) => (callSid ? { payload: { assistantCall: callSid }, runAt: new Date(Date.now() + 60_000) } : { payload: {}, runAt: undefined });

/** `willText`: this call's text-back is on its way, so the caller may be told so. */
type MissedCallResult = { lead: Lead | null; duplicate: boolean; willText: boolean };

export async function recordMissedCall(org: Organization, call: MissedCall): Promise<MissedCallResult> {
  // One of the business's own lines as caller ID says nothing about who called (see realCaller).
  const from = call.simulated ? call.from : realCaller(org, call.from);
  call = { ...call, from, ownLine: Boolean(call.from) && from !== call.from };
  const contact = isWithheldNumber(call.from) ? null : normalizePhone(call.from);
  const res = await withContactLock(org.id, contact, () => recordMissedCallNow(org, call));
  if (res.lead) await recordOrigin(res.lead, { to: call.to });
  return res;
}

async function recordMissedCallNow(org: Organization, call: MissedCall): Promise<MissedCallResult> {
  const from = normalizePhone(call.from) ?? call.from;
  // A call only counts as already handled once it's linked to a lead, which happens last. If an
  // earlier attempt failed part way, Twilio's retry (or the stuck-call sweep) finishes the job
  // instead of being skipped as a duplicate (FIX-LIST B-6).
  const { data: existing } = await adminDb()
    .from("calls")
    .select("id, lead_id, missed, dial_status")
    .eq("call_sid", call.callSid)
    .maybeSingle();
  const prior = existing as { id: string; lead_id: string | null; missed: boolean; dial_status: string | null } | null;
  if (prior?.missed && prior.lead_id) return { lead: null, duplicate: true, willText: false };
  if (prior?.dial_status === LEAD_DELETED) return { lead: null, duplicate: true, willText: false };
  if (prior && !prior.missed && prior.dial_status === "completed") return { lead: null, duplicate: true, willText: false }; // answered
  const { data: inserted, error } = await adminDb()
    .from("calls")
    .upsert(
      {
        org_id: org.id,
        call_sid: call.callSid,
        from_number: from,
        to_number: call.to,
        dial_status: call.dialStatus,
        duration_s: call.durationS ?? null,
        missed: true,
        simulated: Boolean(call.simulated),
      },
      { onConflict: "call_sid" },
    )
    .select("id");
  if (error || !inserted?.length) throw new Error(`Could not record call: ${error?.message ?? "no row"}`);
  const callId = inserted[0].id as string;
  const hold = holdFor(call.assistant ? call.callSid : undefined);

  // Withheld numbers: a fresh lead each time, with no phone, and no text-back (B-5).
  const withheld = isWithheldNumber(call.from);
  let lead = withheld ? null : await findRecentOpenLead(org.id, from, null);
  // A missed-call lead with no call linked to it can only be one this call created on an earlier,
  // failed attempt: it still counts as new, so its new-lead alerts and clock get scheduled.
  let isNew = Boolean(lead && lead.source === "missed_call" && !(await leadHasCalls(lead.id)));
  if (withheld && prior?.missed && !prior.lead_id) {
    // An earlier attempt of this call may already have made its lead.
    const { data: made } = await adminDb().from("leads").select("*").eq("org_id", org.id).eq("source", "missed_call").is("phone", null).gte("created_at", new Date(Date.now() - 2 * HOUR).toISOString()).order("created_at", { ascending: false }).limit(1);
    const candidate = (made?.[0] as Lead) ?? null;
    if (candidate && !(await leadHasCalls(candidate.id))) {
      lead = candidate;
      isNew = true;
    }
  }
  if (!lead) {
    const settings = settingsOf(org);
    const customerId = withheld ? null : await resolveCustomer(org.id, { phone: from, email: null });
    const assignee =
      settings.assignment.mode === "balanced"
        ? await pickAssignee(org, { urgent: false, open: isBusinessOpen(new Date(), org.timezone, settings.businessHours) })
        : null;
    const stamp = new Date().toISOString();
    const { data } = await adminDb()
      .from("leads")
      .insert({
        org_id: org.id,
        phone: withheld ? null : from,
        source: "missed_call",
        service_type: "other",
        customer_id: customerId,
        assigned_to: assignee,
        assigned_at: assignee ? stamp : null,
      })
      .select("*")
      .single();
    if (!data) throw new Error("Could not create the lead for a missed call");
    lead = data as Lead;
    isNew = true;
    await logEvent(lead, "created", { source: "missed_call" }, "customer");
    if (assignee) await logEvent(lead, "assigned", { to: assignee, auto: true }, "system");
  } else if (!lead.customer_id) {
    const customerId = await resolveCustomer(org.id, { phone: from, name: lead.name, email: lead.email });
    if (customerId) {
      await adminDb().from("leads").update({ customer_id: customerId }).eq("id", lead.id);
      lead = { ...lead, customer_id: customerId };
    }
  }
  await ensureCallbackTask(org, lead, callId);
  await logEvent(lead, "missed_call", { dial_status: call.dialStatus, simulated: Boolean(call.simulated), ...(call.ownLine ? { own_line: true } : {}) }, "customer");

  // One text-back per number per 2 hours, however many times they call.
  const bucket = Math.floor(Date.now() / (2 * HOUR));
  // If the opt-out list can't be read right now, queue the text (it's checked again when it's sent)
  // but don't promise it to the caller.
  const optedOut = withheld ? false : await isOptedOut(org.id, from).catch(() => null);
  const blocked = withheld || optedOut === true || Boolean(call.noText);
  const textKey = `missed:${org.id}:${from}:${bucket}`;
  let willText = false;
  if (!blocked) {
    const { data: already } = await adminDb().from("jobs").select("id").eq("dedupe_key", textKey).maybeSingle();
    willText = optedOut === false && !already && canTextNow(org, lead);
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "customer_message",
      payload: { channel: "sms", purpose: "missed_call", template: "missed_call_sms", ...hold.payload },
      runAt: hold.runAt,
      dedupeKey: textKey,
    });
  }
  if (isNew) {
    await scheduleNewLeadWorkflow(org, lead, { skipAck: true, assistantCall: hold.payload.assistantCall, noText: call.noText });
  } else {
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "staff_notify",
      payload: { reason: "missed_call", ...(call.noText ? { noText: true } : {}), ...hold.payload },
      runAt: hold.runAt,
      dedupeKey: `notify:missed:${call.callSid}`,
    });
  }
  // Last: linking the call marks it fully handled (see the duplicate check at the top).
  await adminDb().from("calls").update({ lead_id: lead.id }).eq("call_sid", call.callSid);
  return { lead, duplicate: false, willText };
}

/** Would an automatic text to this lead go out right now? (The runner checks the same things when it sends.) */
function canTextNow(org: Organization, lead: Lead): boolean {
  return settingsOf(org).texting.live && Boolean(org.sms_number) && !org.automation_paused && lead.automation !== "stopped" && isTextableNumber(lead.phone);
}

/**
 * Backstop for calls whose ending never reached ENQOR (FIX-LIST B-11), and for missed calls whose
 * processing failed part way with no Twilio retry (B-6). Run by the every-minute job runner.
 */
export async function sweepUnfinishedCalls(olderThanMinutes = 5): Promise<number> {
  const before = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();
  const dayAgo = new Date(Date.now() - 24 * HOUR).toISOString();
  const db = adminDb();
  const [{ data: ringing }, { data: unlinked }] = await Promise.all([
    db.from("calls").select("*").eq("dial_status", "ringing").lt("created_at", before).gte("created_at", dayAgo).limit(50),
    db.from("calls").select("*").eq("missed", true).is("lead_id", null).lt("created_at", before).gte("created_at", dayAgo).limit(50),
  ]);
  let n = 0;
  for (const c of [...(ringing ?? []), ...(unlinked ?? [])] as Array<{ org_id: string; call_sid: string; from_number: string; to_number: string; dial_status: string | null }>) {
    if (c.dial_status === LEAD_DELETED) continue; // its lead was deleted on purpose
    try {
      const org = await loadOrg(c.org_id);
      if (!org) continue;
      const r = await recordMissedCall(org, {
        callSid: c.call_sid,
        from: c.from_number,
        to: c.to_number,
        dialStatus: c.dial_status === "ringing" ? "no-status-callback" : c.dial_status ?? "unknown",
      });
      if (!r.duplicate) n++;
    } catch (e) {
      console.error("sweepUnfinishedCalls", c.call_sid, e);
    }
  }
  return n;
}

async function leadHasCalls(leadId: string): Promise<boolean> {
  const { data } = await adminDb().from("calls").select("id").eq("lead_id", leadId).limit(1);
  return Boolean(data?.length);
}

// ---------------------------------------------------------------------------
// Inbound SMS and opt-outs
// ---------------------------------------------------------------------------
/** Throws when the list can't be read: never take "couldn't check" for "texts are fine". */
export async function isOptedOut(orgId: string, phone: string): Promise<boolean> {
  const res = await adminDb()
    .from("opt_outs")
    .select("phone")
    .eq("org_id", orgId)
    .eq("phone", phone)
    .eq("channel", "sms")
    .maybeSingle();
  return Boolean(must(res, "the opt-out list"));
}

/**
 * Should a message from this customer join this lead? Open leads, yes. Booked work too, while it's
 * current (a visit coming up, or booked in the last 30 days): "Can we move it to Thursday?" is about
 * the booked job, not a new enquiry (FIX-LIST B-4). Lost leads, or old bookings, start a new lead.
 */
async function isOngoing(lead: Lead): Promise<boolean> {
  if (lead.status === "lost") return false;
  if (lead.status !== "booked") return true;
  if (lead.booked_at && Date.now() - new Date(lead.booked_at).getTime() < 30 * 24 * HOUR) return true;
  return hasUpcomingVisit(lead.id);
}

export async function hasUpcomingVisit(leadId: string): Promise<boolean> {
  const { data } = await adminDb()
    .from("appointments")
    .select("id")
    .eq("lead_id", leadId)
    .eq("status", "scheduled")
    .gte("starts_at", new Date().toISOString())
    .limit(1);
  return Boolean(data?.length);
}

type Teammate = { user_id: string; full_name: string | null; email: string | null; phone: string | null };

async function teammateByPhone(orgId: string, phone: string): Promise<Teammate | null> {
  const { data } = await adminDb().from("memberships").select("user_id, full_name, email, phone").eq("org_id", orgId).eq("phone", phone).limit(1);
  return (data?.[0] as Teammate) ?? null;
}

/**
 * A text from someone on the team, almost always a reply to an ENQOR alert ("on my way"). It is not an
 * enquiry: no lead, no acknowledgement, no customer opt-out. It becomes a team note on the lead their
 * last alert was about, or an alert in the app when there wasn't one in the last week, and they're told
 * the customer hasn't seen it.
 */
async function handleTeamText(org: Organization, who: Teammate, msg: { from: string; body: string }, messageId: string): Promise<{ reply: string | null }> {
  const db = adminDb();
  const name = who.full_name || who.email || "A teammate";
  // Marks the message handled, and keeps it out of customer conversations. Done last, so Twilio's
  // retry finishes a failed attempt.
  const done = (leadId: string | null) => db.from("messages").update({ audience: "staff", lead_id: leadId }).eq("id", messageId);
  // After HELP and STOP, Twilio answers by itself; anything more from us would be blocked or doubled.
  if (isHelpKeyword(msg.body)) {
    await done(null);
    return { reply: null };
  }
  if (isBareStopKeyword(msg.body)) {
    await db.from("memberships").update({ notify_sms: false, ...(who.email ? { notify_email: true } : {}) }).eq("org_id", org.id).eq("user_id", who.user_id);
    await raiseAlert({ orgId: org.id, severity: "warning", kind: "staff_opted_out", message: `${name} texted STOP, so ENQOR can't text them alerts any more.${who.email ? " They now get alerts by email." : " They have no email address, so they get no alerts."}` });
    await done(null);
    return { reply: null };
  }
  if (parseOptOut(msg.body) === "start") {
    await db.from("memberships").update({ notify_sms: true }).eq("org_id", org.id).eq("user_id", who.user_id);
    await done(null);
    return { reply: null };
  }
  const { data: last } = await db
    .from("messages")
    .select("lead_id")
    .eq("org_id", org.id)
    .eq("audience", "staff")
    .eq("direction", "outbound")
    .eq("to_addr", msg.from)
    .not("lead_id", "is", null)
    .gte("created_at", new Date(Date.now() - 7 * DAY).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  const leadId = (last?.[0] as { lead_id: string } | undefined)?.lead_id;
  const lead = leadId ? await loadLead(leadId) : null;
  if (lead) await logEvent(lead, "note", { note: msg.body, via: "sms" }, "user", who.user_id);
  else await raiseAlert({ orgId: org.id, severity: "info", kind: "staff_text", message: `${name} texted the ENQOR number: "${msg.body.slice(0, 300)}"` });
  await done(lead?.id ?? null);
  if (!settingsOf(org).texting.live) return { reply: null };
  return {
    reply: lead
      ? `ENQOR: saved as a team note on ${lead.name || (lead.phone && formatUsPhone(lead.phone)) || "the lead"}. The customer hasn't seen it. To reach them, open the lead: ${env.baseUrl()}/leads/${lead.id}`
      : "ENQOR: this number is for customers. Your text was saved as an alert for your team. No customer has seen it.",
  };
}

/** A text arrived. Photos sent with it go on the lead it ended up on. */
export async function handleInboundSms(
  org: Organization,
  msg: { from: string; to: string; body: string; sid: string; media?: Media[] },
): Promise<{ reply: string | null }> {
  const { media = [], ...text } = msg;
  if (!media.length) return handleInboundText(org, text);
  const photoOnly = !msg.body.trim();
  const res = await handleInboundText(org, photoOnly ? { ...text, body: mediaPlaceholder(media), photoOnly } : text);
  // After the text itself is dealt with, and never in its way: a failure here must not cost the customer their answer.
  const attach = async () => {
    const row = must(await adminDb().from("messages").select("lead_id, audience, from_addr").eq("provider_id", msg.sid).maybeSingle(), "the text") as { lead_id: string | null; audience: string; from_addr: string } | null;
    if (row?.lead_id) {
      const teammate = row.audience === "staff" ? await teammateByPhone(org.id, row.from_addr) : null;
      await savePhotos({ id: row.lead_id, org_id: org.id }, msg.sid, media, teammate ? "user" : "customer", teammate?.user_id);
    }
  };
  await attach().catch(attach).catch((e) => captureError(e, { kind: "server", route: "sms:photos", orgId: org.id }));
  return res;
}

async function handleInboundText(
  org: Organization,
  msg: { from: string; to: string; body: string; sid: string; photoOnly?: boolean },
): Promise<{ reply: string | null }> {
  const from = normalizePhone(msg.from) ?? msg.from;

  // Idempotency: Twilio may deliver the same webhook twice. A message only counts as handled once
  // it's linked to its lead (done last), so a retry after a failure part way finishes the job (B-6).
  const { data: seen } = await adminDb().from("messages").select("id, lead_id, audience").eq("provider_id", msg.sid).maybeSingle();
  const prior = seen as { lead_id: string | null; audience?: string } | null;
  if (prior?.lead_id || prior?.audience === "staff") return { reply: null };
  let messageId = (seen as { id: string } | null)?.id;
  if (!messageId) {
    const { data: inserted, error } = await adminDb()
      .from("messages")
      .upsert(
        {
          org_id: org.id,
          direction: "inbound",
          channel: "sms",
          to_addr: msg.to,
          from_addr: from,
          body: msg.body,
          status: "received",
          provider_id: msg.sid,
        },
        { onConflict: "provider_id", ignoreDuplicates: true },
      )
      .select("id");
    if (error) throw new Error(`Could not record text: ${error.message}`);
    if (!inserted?.length) return { reply: null }; // a simultaneous delivery got there first
    messageId = inserted[0].id as string;
  }

  const teammate = await teammateByPhone(org.id, from);
  if (teammate) return handleTeamText(org, teammate, { ...msg, from }, messageId);
  // A blocked number's text is kept, but makes no lead, alert or answer. STOP still counts, and gas or
  // carbon monoxide always gets through.
  const ignored = !isDanger(msg.body) && (await isBlocked(org.id, from));

  const { data: leads } = await adminDb()
    .from("leads")
    .select("*")
    .eq("org_id", org.id)
    .eq("phone", from)
    .order("created_at", { ascending: false });
  let lead = (leads?.[0] as Lead) ?? null;

  if (isHelpKeyword(msg.body)) {
    // Twilio sends the help reply. Keep the message on the customer's lead if they have one.
    if (lead) {
      await adminDb().from("messages").update({ lead_id: lead.id }).eq("id", messageId);
      await logEvent(lead, "asked_for_help", { text: msg.body }, "customer");
    }
    return { reply: null };
  }

  const optOut = parseOptOut(msg.body);
  if (optOut === "stop") {
    // The one write that must not be lost quietly: try twice, and if it still fails, tell people.
    const save = () =>
      adminDb()
        .from("opt_outs")
        .upsert({ org_id: org.id, phone: from, channel: "sms", source: msg.body.slice(0, 160) }, { onConflict: "org_id,phone,channel" });
    let { error: notSaved } = await save();
    if (notSaved) ({ error: notSaved } = await save());
    if (notSaved) {
      await captureError(new Error(`Could not save an opt-out: ${notSaved.message}`), { kind: "server", route: "sms:opt-out", orgId: org.id });
      await raiseAlert({
        orgId: org.id,
        leadId: lead?.id,
        severity: "error",
        kind: "opt_out_not_saved",
        message: `${formatUsPhone(from)} asked not to be texted, but it couldn't be added to the opt-out list. Texts on their current leads are stopped. Contact ENQOR support so it's added before they call again.`,
      });
    }
    await winbackStopped(org.id, from);
    await planStopped(org.id, from);
    for (const l of (leads ?? []) as Lead[]) {
      await adminDb().from("leads").update({ automation: "stopped" }).eq("id", l.id);
      await cancelPendingJobs(l.id, { kinds: ["customer_message"] }, "customer opted out");
      await logEvent(l, "opted_out", { text: msg.body }, "customer");
    }
    if (ignored) return { reply: null };
    // Opting out is about texts, not about the job (FIX-LIST B-1). "No heat, don't text, call me"
    // is still an enquiry, and "CANCEL" the day before a visit may mean the visit. So unless the
    // message is a bare keyword with nothing open, the team sees exactly what they wrote.
    const bare = isBareStopKeyword(msg.body);
    // "Please stop" or "wrong number, stop" has nothing else to read either, but Twilio doesn't answer it.
    const nothingElse = isOnlyStopRequest(msg.body);
    const openLead = lead && lead.status !== "booked" && lead.status !== "lost" ? lead : null;
    if (!nothingElse && !openLead) {
      // A new enquiry. The opt-out is already on record, so no acknowledgement text goes out.
      const { lead: created } = await captureEnquiry(org, { phone: from, message: msg.body, source: "sms", origin: { to: msg.to } });
      await adminDb().from("leads").update({ automation: "stopped" }).eq("id", created.id);
      await logEvent(created, "opted_out", { text: msg.body }, "customer");
      lead = { ...created, automation: "stopped" };
    }
    if (lead) {
      await adminDb().from("leads").update({ last_inbound_at: new Date().toISOString() }).eq("id", lead.id);
      if (!nothingElse || openLead || (await hasUpcomingVisit(lead.id))) {
        await enqueue({
          orgId: org.id,
          leadId: lead.id,
          kind: "staff_notify",
          payload: { reason: "opted_out" },
          dedupeKey: `notify:optout:${messageId}`,
        });
      }
      // Last, so a failure before this point is finished by Twilio's retry.
      await adminDb().from("messages").update({ lead_id: lead.id }).eq("id", messageId);
    }
    // Carriers and Twilio answer the standard keywords themselves; plain-language opt-outs get one
    // confirmation, with the number to call since we can't text them any more.
    if (bare) return { reply: null };
    const callUs = org.office_phone ?? org.sms_number;
    return {
      reply: `${org.name}: you've been unsubscribed and won't get any more texts from us.${callUs ? ` To reach us, call ${formatUsPhone(callUs)}.` : ""}`,
    };
  }
  if (optOut === "start") {
    await adminDb().from("opt_outs").delete().eq("org_id", org.id).eq("phone", from).eq("channel", "sms");
    // Opting out stopped automation on every lead for this number. Undo that (FIX-LIST B-3), as
    // "paused": replies, missed-call text-backs and visit texts work again; cancelled follow-up
    // sequences don't restart on their own.
    for (const l of (leads ?? []) as Lead[]) {
      if (l.automation === "stopped") await adminDb().from("leads").update({ automation: "paused" }).eq("id", l.id);
    }
    if (lead) await logEvent(lead, "opted_in", { text: msg.body }, "customer");
    return { reply: null };
  }

  if (ignored) return { reply: null };

  // Booking by text (off unless the business turned it on). It only answers messages about picking a time;
  // null means a person should read it, which is what happens below.
  let booking: Awaited<ReturnType<typeof handleBookingText>> = null;
  // Questions by text (also off unless turned on) reads whatever booking left alone, with the same rule.
  let intake: Awaited<ReturnType<typeof handleIntakeText>> = null;
  // Gas or carbon monoxide gets the safety line even when both are off or left the message alone.
  let safety: string | null = null;
  const tuneUp = await lastPlanReminder(org.id, from);
  if (!lead || !(await isOngoing(lead))) {
    if (await planDeclined(org.id, tuneUp, msg.body)) return { reply: null };
    const offer = tuneUp ? null : await lastWinback(org.id, from);
    if (await winbackDeclined(org.id, from, offer, msg.body)) return { reply: null };
    const known = tuneUp ?? offer;
    const { lead: created, isNew } = await captureEnquiry(org, { phone: from, name: known?.name, address: known?.address, message: msg.body, serviceType: tuneUp && isPlainYes(msg.body) ? "maintenance" : null, source: "sms", origin: { to: msg.to } });
    lead = created;
    // "YES" to a win-back text or a tune-up reminder needs a call, not questions: the usual "someone will call you" goes out.
    const justYes = (await planAnswered(lead, tuneUp, msg.body)) || (await winbackAnswered(lead, offer, msg.body));
    if (!justYes) booking = await handleBookingText(org, lead.id, msg, isNew);
    if (!booking && !justYes) intake = await handleIntakeText(org, lead.id, msg, isNew);
    if (!booking && !intake) safety = await safetyReply(org, lead, msg);
    // Our reply takes the place of "someone will call you shortly", which would be a second text.
    if (booking) await cancelPendingJobs(lead.id, { purposes: ["ack"] }, "answered with visit times");
    if (intake) await cancelPendingJobs(lead.id, { purposes: ["ack"] }, "asked for details instead");
    if (safety) await cancelPendingJobs(lead.id, { purposes: ["ack"] }, "answered with the safety line");
  } else {
    await planAnswered(lead, tuneUp, msg.body);
    booking = await handleBookingText(org, lead.id, msg, false);
    if (!booking) intake = await handleIntakeText(org, lead.id, msg, false);
    if (!booking && !intake) safety = await safetyReply(org, lead, msg);
    if (booking?.handled || (intake && !intake.first)) await adminDb().from("leads").update({ last_inbound_at: new Date().toISOString() }).eq("id", lead.id);
    else await onCustomerReply(org, lead, msg.body, "sms", msg.sid, { urgent: intake?.urgent ?? (safety ? DANGER_REASON : null), alertLater: Boolean(intake && !intake.urgent) });
  }
  const reply = booking?.reply ?? intake?.reply ?? safety;
  if (reply) await recordReply(org, lead, msg.sid, reply);
  if (intake || safety) await adminDb().from("leads").update({ first_response_at: new Date().toISOString() }).eq("id", lead.id).is("first_response_at", null);
  await adminDb().from("messages").update({ lead_id: lead.id }).eq("id", messageId);
  // Mark a missed call as recovered once the caller engages.
  await adminDb().from("calls").update({ recovered_at: new Date().toISOString() }).eq("lead_id", lead.id).is("recovered_at", null);
  return { reply };
}

/**
 * A customer on an open lead wrote back (text or email): a person should take it from here.
 * Follow-ups stop, the team (or the assignee) is told, and if the reply sounds urgent the lead is
 * flagged urgent and, if nobody has reached them yet, put on the 10-minute clock.
 */
export async function onCustomerReply(
  org: Organization,
  lead: Lead,
  text: string,
  channel: "sms" | "email",
  replyId: string,
  /** Questions by text: why it's urgent, and whether its own alert (with the answers) replaces this one. */
  opts: { urgent?: string | null; alertLater?: boolean } = {},
) {
  const now = new Date();
  const settings = settingsOf(org);
  const word = lead.urgency === "emergency" ? null : urgentReason(text, settings.emergencyKeywords) ?? opts.urgent ?? null;
  await adminDb()
    .from("leads")
    .update({
      last_inbound_at: now.toISOString(),
      automation: lead.automation === "stopped" ? "stopped" : "paused",
      ...(word ? { urgency: "emergency" } : {}),
    })
    .eq("id", lead.id);
  await cancelPendingJobs(lead.id, { purposes: FOLLOWUP_PURPOSES }, "customer replied");
  await adminDb().from("quotes").update({ responded_at: now.toISOString() }).eq("lead_id", lead.id).eq("status", "sent").is("responded_at", null);
  await logEvent(lead, "customer_replied", { text: text.slice(0, 2000), channel }, "customer");
  if (word) await startUrgentClock(lead, { word, channel });
  if (!opts.alertLater) {
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "staff_notify",
      payload: { reason: "customer_reply" },
      dedupeKey: `notify:reply:${replyId}`,
    });
  }
  // Important conversations: if nobody answers the reply in time, walk the escalation ladder.
  if (settings.escalation.replies.enabled) {
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "sla_check",
      payload: { level: 1, chain: "reply", since: now.toISOString() },
      runAt: new Date(now.getTime() + settings.escalation.replies.minutes * 60_000),
      dedupeKey: `sla:reply:1:${lead.id}:${now.toISOString()}`,
    });
  }
}

/**
 * An email arrived (from the inbound email webhook). Replies from a known customer thread onto their
 * open lead; anything else becomes a new enquiry. Quoted earlier conversation is stripped.
 */
export async function handleInboundEmail(
  org: Organization,
  mail: { from: string; to?: string | null; subject?: string | null; text: string; messageId: string },
): Promise<{ lead: Lead | null; duplicate: boolean }> {
  const { email, name } = parseEmailAddress(mail.from);
  if (!email) return { lead: null, duplicate: false };
  const body = stripQuotedReply(mail.text) || (mail.subject ?? "").trim();
  const { data: inserted, error } = await adminDb()
    .from("messages")
    .upsert(
      {
        org_id: org.id,
        direction: "inbound",
        channel: "email",
        audience: "customer",
        to_addr: mail.to ?? org.email_from ?? org.name, // never empty: some providers don't say who it was sent to
        from_addr: email,
        subject: mail.subject?.slice(0, 300) ?? null,
        body: body.slice(0, 10_000),
        status: "received",
        provider_id: mail.messageId,
      },
      { onConflict: "provider_id", ignoreDuplicates: true },
    )
    .select("id");
  // Not a repeat, just not saved: fail, so the provider sends it again instead of the email being lost.
  if (error) throw new Error(`Could not record email: ${error.message}`);
  if (!inserted?.length) return { lead: null, duplicate: true }; // provider retry
  const messageId = inserted[0].id as string;

  const { data: leads } = await adminDb().from("leads").select("*").eq("org_id", org.id).eq("email", email).order("created_at", { ascending: false });
  let lead = (leads?.[0] as Lead) ?? null;
  if (!lead || !(await isOngoing(lead))) {
    const { lead: created } = await captureEnquiry(org, { email, name, message: body, source: "email" });
    lead = created;
  } else {
    await onCustomerReply(org, lead, body, "email", mail.messageId);
  }
  await adminDb().from("messages").update({ lead_id: lead.id }).eq("id", messageId);
  return { lead, duplicate: false };
}

// ---------------------------------------------------------------------------
// Staff actions (handoff, status, contact attempts)
// ---------------------------------------------------------------------------
export async function claimLead(lead: Lead, userId: string) {
  const now = new Date().toISOString();
  await adminDb()
    .from("leads")
    .update({
      assigned_to: userId,
      assigned_at: lead.assigned_to === userId ? lead.assigned_at ?? now : now,
      handed_off_at: lead.handed_off_at ?? now,
      automation: lead.automation === "stopped" ? "stopped" : "paused",
    })
    .eq("id", lead.id);
  const n = await cancelPendingJobs(lead.id, { purposes: FOLLOWUP_PURPOSES }, "handed off to staff");
  await cancelPendingJobs(lead.id, { kinds: ["sla_check"] }, "handed off to staff");
  await logEvent(lead, "claimed", { cancelled_jobs: n }, "user", userId);
}

/**
 * Makes a teammate responsible for a lead (or clears it with null). Unlike claiming, this does not
 * stop the response clock: the assignee still has to reach the customer, and from now on reminders
 * and customer replies go to them instead of the whole team. They get a "you've been assigned" alert
 * unless they assigned themselves.
 */
export async function assignLead(lead: Lead, assigneeId: string | null, byUserId: string) {
  if ((lead.assigned_to ?? null) === assigneeId) return;
  if (assigneeId) {
    const { data: m } = await adminDb().from("memberships").select("user_id").eq("org_id", lead.org_id).eq("user_id", assigneeId).maybeSingle();
    if (!m) throw new UserError("That person isn't on this team.");
  }
  const now = new Date().toISOString();
  await adminDb()
    .from("leads")
    .update({ assigned_to: assigneeId, assigned_at: assigneeId ? now : null })
    .eq("id", lead.id);
  await logEvent(lead, assigneeId ? "assigned" : "unassigned", { to: assigneeId, from: lead.assigned_to }, "user", byUserId);
  if (assigneeId && assigneeId !== byUserId) {
    await enqueue({
      orgId: lead.org_id,
      leadId: lead.id,
      kind: "staff_notify",
      payload: { reason: "assigned", assigner: byUserId },
      dedupeKey: `notify:assigned:${lead.id}:${assigneeId}:${now}`,
    });
  }
}

/**
 * Picks who gets a new lead when automatic assignment is on: the teammate in the rotation with the
 * fewest open leads (ties go to whoever was assigned least recently). After hours, urgent leads go
 * to an on-call teammate in the rotation when there is one.
 */
export async function pickAssignee(org: Organization, opts: { urgent: boolean; open: boolean }): Promise<string | null> {
  const { data: members } = await adminDb().from("memberships").select("user_id, on_call, in_rotation").eq("org_id", org.id);
  let pool = ((members ?? []) as Array<{ user_id: string; on_call: boolean; in_rotation: boolean }>).filter((m) => m.in_rotation);
  if (!pool.length) return null;
  if (opts.urgent && !opts.open) {
    const scheduled = scheduledOnCall(new Date(), org.timezone, settingsOf(org).onCall);
    const onCall = scheduled === undefined ? pool.filter((m) => m.on_call) : pool.filter((m) => m.user_id === scheduled);
    if (onCall.length) pool = onCall;
  }
  const { data: openLeads } = await adminDb()
    .from("leads")
    .select("assigned_to, assigned_at")
    .eq("org_id", org.id)
    .not("status", "in", "(booked,lost)")
    .not("assigned_to", "is", null);
  const load = new Map<string, { n: number; last: string }>();
  for (const l of (openLeads ?? []) as Array<{ assigned_to: string; assigned_at: string | null }>) {
    const cur = load.get(l.assigned_to) ?? { n: 0, last: "" };
    cur.n += 1;
    if ((l.assigned_at ?? "") > cur.last) cur.last = l.assigned_at ?? "";
    load.set(l.assigned_to, cur);
  }
  pool.sort((a, b) => {
    const la = load.get(a.user_id) ?? { n: 0, last: "" };
    const lb = load.get(b.user_id) ?? { n: 0, last: "" };
    return la.n - lb.n || la.last.localeCompare(lb.last) || a.user_id.localeCompare(b.user_id);
  });
  return pool[0]!.user_id;
}

export async function setAutomation(lead: Lead, state: "active" | "paused", userId: string) {
  if (lead.automation === "stopped") throw new UserError("This contact opted out; automation can't be resumed.");
  await adminDb().from("leads").update({ automation: state }).eq("id", lead.id);
  if (state === "paused") await cancelPendingJobs(lead.id, { purposes: FOLLOWUP_PURPOSES }, "paused by staff");
  const restarted = state === "active" && lead.automation !== "active" ? await restartFollowups(lead) : 0;
  await logEvent(lead, state === "active" ? "automation_resumed" : "automation_paused", restarted ? { restarted } : {}, "user", userId);
}

/** Reasons a follow-up gets cancelled when automation pauses; resuming brings these back (L-1). */
const PAUSE_REASONS = ["paused by staff", "customer replied", "handed off to staff"];

/**
 * Resuming a paused lead re-queues the follow-up steps that were cancelled by the pause and never
 * sent. Steps keep their spacing; if the first one is already overdue, the rest shift so it goes out
 * in an hour instead of all of them at once. The runner still skips any that no longer apply (the
 * customer replied, the quote was answered, the lead was booked).
 */
async function restartFollowups(lead: Lead): Promise<number> {
  const { data } = await adminDb()
    .from("jobs")
    .select("id, org_id, payload, run_at, status, result")
    .eq("lead_id", lead.id)
    .eq("kind", "customer_message");
  const jobs = ((data ?? []) as Array<Pick<Job, "id" | "org_id" | "payload" | "run_at" | "status"> & { result: string | null }>).filter((j) =>
    FOLLOWUP_PURPOSES.includes(j.payload?.purpose as Purpose),
  );
  const idOf = (j: (typeof jobs)[number]) => `${j.payload.sequence}:${j.payload.quoteId ?? ""}:${j.payload.step}`;
  const settled = new Set(jobs.filter((j) => j.status !== "cancelled").map(idOf));
  const todo = new Map<string, (typeof jobs)[number]>();
  for (const j of jobs) {
    if (j.status !== "cancelled" || !PAUSE_REASONS.includes(j.result ?? "") || settled.has(idOf(j))) continue;
    const seen = todo.get(idOf(j));
    if (!seen || j.run_at < seen.run_at) todo.set(idOf(j), j);
  }
  const steps = [...todo.values()].sort((a, b) => a.run_at.localeCompare(b.run_at));
  if (!steps.length) return 0;
  const earliest = Date.now() + HOUR;
  const shift = Math.max(0, earliest - new Date(steps[0]!.run_at).getTime());
  const stamp = crypto.randomUUID(); // each resume gets new keys; the cancelled ones keep theirs forever
  for (const j of steps) {
    await enqueue({
      orgId: j.org_id,
      leadId: lead.id,
      kind: "customer_message",
      payload: j.payload,
      runAt: new Date(new Date(j.run_at).getTime() + shift),
      dedupeKey: `${idOf(j)}:${lead.id}:resume:${stamp}`,
    });
  }
  return steps.length;
}

export async function changeStatus(
  org: Organization,
  lead: Lead,
  status: LeadStatus,
  /** Null: the customer did it themselves, on their quote's page. */
  userId: string | null,
  extra: { lostReason?: string | null; quoteAmount?: number | null; jobValue?: number | null; quote?: Quote } = {},
) {
  const { quote: fromQuote, ...info } = extra;
  const now = new Date();
  const patch: Record<string, unknown> = { status };
  if (status !== "new" && userId) {
    patch.first_human_contact_at = lead.first_human_contact_at ?? now.toISOString();
    patch.first_response_at = lead.first_response_at ?? now.toISOString();
  }
  if (status === "quote_sent") {
    patch.quote_sent_at = now.toISOString();
    if (extra.quoteAmount != null) patch.quote_amount = extra.quoteAmount;
    if (lead.automation !== "stopped") patch.automation = "active";
  }
  if (status === "booked") {
    patch.booked_at = now.toISOString();
    if (extra.jobValue != null) patch.job_value = extra.jobValue;
  }
  if (status === "lost") patch.lost_reason = extra.lostReason ?? "other";

  await adminDb().from("leads").update(patch).eq("id", lead.id);
  await logEvent(lead, "status_changed", { from: lead.status, to: status, ...info }, userId ? "user" : "customer", userId);

  if (status !== "new") await cancelPendingJobs(lead.id, { kinds: ["sla_check"] }, "lead contacted");
  if (status !== "new") await cancelPendingJobs(lead.id, { purposes: ["followup"] }, `status ${status}`);
  if (status === "booked" || status === "lost") {
    await cancelPendingJobs(lead.id, { purposes: ["ack", "missed_call", "followup", "quote_followup"] }, `status ${status}`);
    await closeTasksForLead(lead, userId);
    if (status === "lost") await cancelAppointmentsForLead(lead, userId);
    if (status === "booked") {
      await adminDb().from("calls").update({ recovered_at: now.toISOString() }).eq("lead_id", lead.id).is("recovered_at", null);
    }
  }

  if (status === "quote_sent") {
    // Marking "Quote sent" without building a quote still creates a record, so every quote is tracked.
    const quote = fromQuote ?? (userId && (await insertQuickQuote(org, lead, userId, extra.quoteAmount ?? null, now)));
    if (quote) await startQuoteFollowups(org, lead, quote);
  }
  if (status === "booked" || status === "lost") await closeOpenQuotes(lead, status, userId, extra);
}

// ---------------------------------------------------------------------------
// Quotes (Module 5)
// ---------------------------------------------------------------------------
const CLOSABLE_QUOTE: Quote["status"][] = ["draft", "sent", "expired"];

async function insertQuickQuote(org: Organization, lead: Lead, userId: string, amount: number | null, now: Date): Promise<Quote> {
  const { data, error } = await adminDb()
    .from("quotes")
    .insert({
      org_id: lead.org_id,
      lead_id: lead.id,
      customer_id: lead.customer_id,
      title: "Quote",
      options: [{ label: "Quote", amount }],
      status: "sent",
      sent_at: now.toISOString(),
      expires_at: new Date(now.getTime() + settingsOf(org).quotes.validDays * DAY).toISOString(),
      created_by: userId,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(`Could not record the quote: ${error?.message}`);
  const quote = data as Quote;
  await logEvent(lead, "quote_sent", { quoteId: quote.id, title: quote.title, low: amount, high: amount, options: 1 }, "user", userId);
  return quote;
}

/** Schedules the quote follow-up sequence for this quote (replacing any earlier quote's nudges). */
async function startQuoteFollowups(org: Organization, lead: Lead, quote: Quote) {
  await cancelPendingJobs(lead.id, { purposes: ["quote_followup"] }, "a newer quote went out");
  const seq = settingsOf(org).sequences.quoteSent;
  if (!seq.enabled || lead.automation === "stopped" || !quote.sent_at) return;
  const from = new Date(quote.sent_at).getTime();
  for (const [i, step] of seq.steps.entries()) {
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "customer_message",
      payload: { channel: step.channel, purpose: "quote_followup", template: step.template, sequence: "quoteSent", step: i, quoteId: quote.id },
      runAt: new Date(from + step.afterHours * HOUR),
      dedupeKey: `seq:quote:${quote.id}:${i}`,
    });
  }
}

/**
 * The lead was booked or lost some other way (status picker): settle its open quotes. Booked: if no
 * quote was accepted yet, the latest one sent is the one they took; the rest were replaced. Lost:
 * open quotes are declined with the lost reason.
 */
async function closeOpenQuotes(lead: Lead, status: "booked" | "lost", userId: string | null, extra: { lostReason?: string | null; jobValue?: number | null }) {
  const { data } = await adminDb().from("quotes").select("*").eq("lead_id", lead.id).order("sent_at", { ascending: false });
  const all = (data ?? []) as Quote[];
  const open = all.filter((q) => q.status === "sent" || q.status === "expired");
  if (!open.length) return;
  const now = new Date().toISOString();
  let rest = open;
  if (status === "booked" && !all.some((q) => q.status === "accepted")) {
    const won = open[0]!;
    const pick = won.options.findIndex((o) => extra.jobValue != null && o.amount === extra.jobValue);
    const chosen = pick >= 0 ? pick : won.options.length === 1 ? 0 : null;
    await adminDb().from("quotes").update({ status: "accepted", chosen_option: chosen, decided_at: now }).eq("id", won.id);
    await logEvent(lead, "quote_accepted", { quoteId: won.id, title: won.title, option: chosen != null ? won.options[chosen]?.label : null, amount: chosen != null ? won.options[chosen]?.amount : null }, userId ? "user" : "customer", userId);
    rest = open.slice(1);
  }
  const reason: DeclineReason = status === "booked" ? "replaced" : declineReasonOf(extra.lostReason);
  for (const q of rest) {
    await adminDb().from("quotes").update({ status: "declined", decline_reason: reason, decided_at: now }).eq("id", q.id);
  }
}

function declineReasonOf(lost: string | null | undefined): DeclineReason {
  return (["price", "went_elsewhere", "timing", "not_a_fit", "no_response"] as const).find((r) => r === lost) ?? "other";
}

function cleanOptions(options: QuoteOption[]): QuoteOption[] {
  return options
    .map((o) => ({
      label: (o.label ?? "").trim().slice(0, 40),
      amount: o.amount != null && Number.isFinite(Number(o.amount)) && Number(o.amount) >= 0 ? Math.round(Number(o.amount) * 100) / 100 : null,
      note: o.note?.trim().slice(0, 200) || null,
    }))
    .filter((o) => o.label || o.amount != null)
    .map((o, i) => ({ ...o, label: o.label || `Option ${i + 1}` }))
    .slice(0, 3);
}

/** Creates or edits a quote (drafts only), and optionally marks it sent. */
export async function saveQuote(
  org: Organization,
  lead: Lead,
  userId: string,
  input: { quoteId?: string | null; title: string; options: QuoteOption[]; send: boolean; validDays?: number | null; details?: string | null },
): Promise<Quote> {
  const options = cleanOptions(input.options);
  if (!options.length) throw new UserError("Add at least one option.");
  const title = input.title.trim().slice(0, 80) || "Quote";
  // Left out until the quote pages migration has run: the column isn't there yet.
  const more = input.details === undefined ? {} : { details: input.details?.trim().slice(0, 2000) || null };
  let quote: Quote;
  if (input.quoteId) {
    const { data } = await adminDb().from("quotes").select("*").eq("id", input.quoteId).eq("lead_id", lead.id).maybeSingle();
    if (!data) throw new UserError("That quote no longer exists.");
    if ((data as Quote).status !== "draft") throw new UserError("Only drafts can be edited. Send a revised quote instead.");
    await adminDb().from("quotes").update({ title, options, ...more }).eq("id", input.quoteId);
    quote = { ...(data as Quote), title, options, ...more };
  } else {
    const { data, error } = await adminDb()
      .from("quotes")
      .insert({ org_id: lead.org_id, lead_id: lead.id, customer_id: lead.customer_id, title, options, ...more, status: "draft", created_by: userId })
      .select("*")
      .single();
    if (error || !data) throw new Error(`Could not save the quote: ${error?.message}`);
    quote = data as Quote;
    if (!input.send) await logEvent(lead, "quote_drafted", { quoteId: quote.id, title }, "user", userId);
  }
  if (input.send) quote = await sendQuote(org, lead, quote, userId, input.validDays ?? null);
  return quote;
}

/** Marks a draft as sent: starts its expiry clock and its follow-up nudges, and moves the lead to "Quote sent". A booked lead stays booked. */
export async function sendQuote(org: Organization, lead: Lead, quote: Quote, userId: string, validDays: number | null = null): Promise<Quote> {
  if (quote.status !== "draft") throw new UserError("This quote has already gone out.");
  const now = new Date();
  const days = Math.min(365, Math.max(1, Math.round(validDays ?? settingsOf(org).quotes.validDays)));
  const patch = { status: "sent" as const, sent_at: now.toISOString(), expires_at: new Date(now.getTime() + days * DAY).toISOString(), responded_at: null };
  await adminDb().from("quotes").update(patch).eq("id", quote.id);
  const sent: Quote = { ...quote, ...patch };
  const low = quoteLow(sent.options);
  await logEvent(lead, "quote_sent", { quoteId: sent.id, title: sent.title, low, high: quoteHigh(sent.options), options: sent.options.length }, "user", userId);
  if (lead.status !== "quote_sent" && lead.status !== "booked") {
    await changeStatus(org, lead, "quote_sent", userId, { quoteAmount: low, quote: sent });
  } else {
    // A revised quote on a lead that's already at the quote stage, or more work found on a booked visit:
    // the status stays, and the clock starts on the new quote.
    const automation = lead.automation === "stopped" ? "stopped" : "active";
    await adminDb().from("leads").update({ quote_sent_at: sent.sent_at, quote_amount: low, automation }).eq("id", lead.id);
    await startQuoteFollowups(org, { ...lead, automation }, sent);
  }
  return sent;
}

/**
 * The customer said yes to one of the options: the quote is won and the lead is booked at that price.
 * userId is null when they accepted it themselves online, with the name they typed.
 */
export async function acceptQuote(org: Organization, lead: Lead, quote: Quote, option: number, userId: string | null, acceptedName?: string) {
  if (!CLOSABLE_QUOTE.includes(quote.status)) throw new UserError("This quote is already closed.");
  const opt = quote.options[option];
  if (!opt) throw new UserError("Pick the option they chose.");
  const now = new Date().toISOString();
  // Checked again while saving: the customer and the team can answer the same quote at the same moment.
  const won = must(
    await adminDb()
      .from("quotes")
      .update({ status: "accepted", chosen_option: option, decided_at: now, sent_at: quote.sent_at ?? now, ...(acceptedName ? { accepted_name: acceptedName } : {}) })
      .eq("id", quote.id)
      .in("status", CLOSABLE_QUOTE)
      .select("id"),
    "the quote",
  );
  if (!won?.length) throw new UserError("This quote is already closed.");
  await logEvent(lead, "quote_accepted", { quoteId: quote.id, title: quote.title, option: opt.label, amount: opt.amount, ...(acceptedName ? { by: "web", name: acceptedName } : {}) }, userId ? "user" : "customer", userId);
  if (lead.status !== "booked") {
    await changeStatus(org, lead, "booked", userId, { jobValue: opt.amount });
  } else {
    await adminDb().from("leads").update({ job_value: opt.amount ?? lead.job_value }).eq("id", lead.id);
    await closeOpenQuotes(lead, "booked", userId, {});
  }
}

/**
 * The customer said no. Their nudges stop; if this was the last open quote and `markLost` is set,
 * the lead is closed as lost with the same reason.
 */
export async function declineQuote(org: Organization, lead: Lead, quote: Quote, reason: DeclineReason, markLost: boolean, userId: string | null) {
  if (!CLOSABLE_QUOTE.includes(quote.status)) throw new UserError("This quote is already closed.");
  const now = new Date().toISOString();
  const lost = must(await adminDb().from("quotes").update({ status: "declined", decline_reason: reason, decided_at: now }).eq("id", quote.id).in("status", CLOSABLE_QUOTE).select("id"), "the quote");
  if (!lost?.length) throw new UserError("This quote is already closed.");
  await logEvent(lead, "quote_declined", { quoteId: quote.id, title: quote.title, reason, ...(userId ? {} : { by: "web" }) }, userId ? "user" : "customer", userId);
  const { data: open } = await adminDb().from("quotes").select("id").eq("lead_id", lead.id).eq("status", "sent");
  if ((open ?? []).length) return;
  await cancelPendingJobs(lead.id, { purposes: ["quote_followup"] }, "quote declined");
  if (markLost && lead.status !== "lost" && lead.status !== "booked") {
    await changeStatus(org, lead, "lost", userId, { lostReason: reason === "replaced" ? "other" : reason });
  }
}

/** Deletes a draft that never went out. */
export async function deleteDraftQuote(lead: Lead, quote: Quote, userId: string) {
  if (quote.status !== "draft") throw new UserError("Only drafts can be deleted.");
  await adminDb().from("quotes").delete().eq("id", quote.id);
  await logEvent(lead, "quote_deleted", { quoteId: quote.id, title: quote.title }, "user", userId);
}

/** Sent quotes past their expiry date become "expired" (runs with the job queue). Their nudges stop. */
export async function expireQuotes(now = new Date()): Promise<number> {
  const { data } = await adminDb().from("quotes").select("*").eq("status", "sent").lte("expires_at", now.toISOString()).limit(200);
  const due = (data ?? []) as Quote[];
  for (const q of due) {
    await adminDb().from("quotes").update({ status: "expired", decided_at: now.toISOString() }).eq("id", q.id).eq("status", "sent");
    await logEvent({ id: q.lead_id, org_id: q.org_id }, "quote_expired", { quoteId: q.id, title: q.title });
  }
  return due.length;
}

export async function logContactAttempt(lead: Lead, userId: string | null, outcome: "reached" | "voicemail" | "no_answer", note?: string) {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { first_response_at: lead.first_response_at ?? now };
  if (outcome === "reached") {
    patch.first_human_contact_at = lead.first_human_contact_at ?? now;
    if (lead.status === "new") patch.status = "contacted";
  }
  await adminDb().from("leads").update(patch).eq("id", lead.id);
  await cancelPendingJobs(lead.id, { kinds: ["sla_check"] }, "staff attempted contact");
  if (outcome === "reached") {
    await cancelPendingJobs(lead.id, { purposes: ["followup"] }, "customer reached");
    await adminDb().from("calls").update({ recovered_at: now }).eq("lead_id", lead.id).is("recovered_at", null);
  }
  await logEvent(lead, "contact_attempt", { outcome, note: note ?? null }, "user", userId);
  await trackCallback(lead, userId, outcome);
}

/**
 * "forwarded" mode: a customer we texted rang the texting number back and a person took the call
 * (pressed 1). That is the customer reached: stop the clock and the follow-ups on their open lead.
 */
export async function recordReturnedCall(org: Organization, from: string, answeredBy: string | null) {
  const phone = isWithheldNumber(from) ? null : normalizePhone(from);
  const lead = await findRecentOpenLead(org.id, phone, null);
  if (!lead) return;
  const who = answeredBy ? await teammateByPhone(org.id, answeredBy) : null;
  await logContactAttempt(lead, who?.user_id ?? null, "reached", "They called the texting number back and the call was answered.");
}

export async function addNote(lead: Lead, userId: string, note: string) {
  await logEvent(lead, "note", { note }, "user", userId);
}

export const VERBAL_CONSENT = "The customer told a team member that texts about their request are OK.";
/** consent_source of a yes that a person on the team recorded: "staff:<their user id>". */
export const staffConsent = (source: string | null | undefined) => (source?.startsWith("staff:") ? source.slice("staff:".length) : null);

/**
 * The customer told someone on the team that texts are OK. Follow-up and visit texts are skipped without
 * a recorded yes (checked again at every send), so this is what lets them go out to a missed caller.
 * Steps already skipped stay skipped; steps still to come will go. It never overrides an opt-out.
 */
export async function recordTextConsent(lead: Lead, userId: string) {
  if (!lead.phone) throw new UserError("Add their phone number first.");
  if (lead.automation === "stopped" || (await isOptedOut(lead.org_id, lead.phone))) {
    throw new UserError("They opted out of texts, so only they can change that, by texting START to your number.");
  }
  if (lead.sms_consent) return;
  const { error } = await adminDb()
    .from("leads")
    .update({ sms_consent: true, sms_consent_at: new Date().toISOString(), consent_text: VERBAL_CONSENT, consent_source: `staff:${userId}` })
    .eq("id", lead.id);
  if (error) throw new Error(`Could not record the consent: ${error.message}`);
  await logEvent(lead, "consent_recorded", { by: "staff" }, "user", userId);
}

/** Takes back a yes that was recorded by mistake, or for a number that has since changed. */
export async function clearTextConsent(lead: Lead, userId: string, reason: "undone" | "number_changed") {
  if (!lead.sms_consent) return;
  const { error } = await adminDb()
    .from("leads")
    .update({ sms_consent: false, sms_consent_at: null, consent_text: null, consent_source: null })
    .eq("id", lead.id);
  if (error) throw new Error(`Could not clear the consent: ${error.message}`);
  await logEvent(lead, "consent_cleared", { reason }, "user", userId);
}

// ---------------------------------------------------------------------------
// Deleting a lead (data-deletion requests)
// ---------------------------------------------------------------------------
/** dial_status of a missed call whose lead was deleted, so the stuck-call sweep doesn't bring it back. */
export const LEAD_DELETED = "lead-deleted";

/**
 * Deletes a lead with everything attached to it (the database cascades to messages, events, jobs, visits,
 * quotes and tasks). When it was this customer's only enquiry, their details go too: the customer record,
 * the number on their calls, loose texts, and queued webhooks. With other enquiries still open the customer
 * stays, and goes with the last one.
 *
 * The opt-out entry is always kept, or a deleted person could be texted again; only the number stays in it.
 * Not reached from here: copies already sent to a CRM or webhook, recordings in the business's Twilio
 * account, and the audit log. Every step can be repeated, so a failure part way is finished by trying again.
 */
export async function eraseLead(lead: Lead): Promise<{ customerErased: boolean }> {
  const db = adminDb();
  const others = lead.customer_id
    ? (must(await db.from("leads").select("id").eq("org_id", lead.org_id).eq("customer_id", lead.customer_id).neq("id", lead.id).limit(1), "their other enquiries") as unknown[])
    : [];
  const samePhone = lead.phone
    ? (must(await db.from("leads").select("id").eq("org_id", lead.org_id).eq("phone", lead.phone).neq("id", lead.id).limit(1), "their other enquiries") as unknown[])
    : [];
  const lastOne = !others?.length && !samePhone?.length;
  if (lastOne && lead.customer_id) await assertNoOpenPlan(lead.org_id, lead.customer_id);

  must(await db.from("calls").update({ dial_status: LEAD_DELETED, ...(lastOne ? { from_number: "deleted" } : {}) }).eq("org_id", lead.org_id).eq("lead_id", lead.id).eq("missed", true), "their calls");
  must(await db.from("webhook_deliveries").delete().eq("org_id", lead.org_id).eq("payload->lead->>id", lead.id), "queued webhooks");
  if (lastOne) {
    if (lead.phone) {
      must(await db.from("calls").update({ from_number: "deleted" }).eq("org_id", lead.org_id).eq("from_number", lead.phone), "their calls");
      must(await db.from("messages").delete().eq("org_id", lead.org_id).is("lead_id", null).eq("from_addr", lead.phone), "their texts");
      must(await db.from("messages").delete().eq("org_id", lead.org_id).is("lead_id", null).eq("audience", "customer").eq("to_addr", lead.phone), "texts to them");
      must(await db.from("opt_outs").update({ source: "opted out" }).eq("org_id", lead.org_id).eq("phone", lead.phone), "the opt-out list");
    }
    if (lead.customer_id) must(await db.from("customers").delete().eq("id", lead.customer_id).eq("org_id", lead.org_id), "the customer record");
  }
  must(await db.from("leads").delete().eq("id", lead.id).eq("org_id", lead.org_id), "the lead");
  return { customerErased: Boolean(lastOne && lead.customer_id) };
}

/** A staff member texts the customer from the dashboard. */
export async function sendManualSms(org: Organization, lead: Lead, userId: string, body: string) {
  if (!lead.phone) throw new UserError("This lead has no phone number.");
  if (await isOptedOut(org.id, lead.phone)) throw new UserError("This contact has opted out of texts.");
  if (!settingsOf(org).texting.live) {
    throw new UserError("Texting isn't approved for your number yet (A2P registration), so carriers would block this text. Call them instead, and switch texting on in Settings → Calls once Twilio approves it.");
  }
  const res = await sendSms({ to: lead.phone, from: org.sms_number, body, orgId: org.id });
  const now = new Date().toISOString();
  await adminDb().from("messages").insert({
    org_id: org.id,
    lead_id: lead.id,
    direction: "outbound",
    channel: "sms",
    to_addr: lead.phone,
    from_addr: org.sms_number,
    body,
    status: res.status,
    provider_id: res.providerId,
    automated: false,
  });
  await adminDb()
    .from("leads")
    .update({
      first_response_at: lead.first_response_at ?? now,
      first_human_contact_at: lead.first_human_contact_at ?? now,
      status: lead.status === "new" ? "contacted" : lead.status,
    })
    .eq("id", lead.id);
  await cancelPendingJobs(lead.id, { kinds: ["sla_check"] }, "staff texted customer");
  await cancelPendingJobs(lead.id, { purposes: ["followup"] }, "staff texted customer");
  await logEvent(lead, "manual_sms", {}, "user", userId);
}

// ---------------------------------------------------------------------------
// Follow-up tasks
// ---------------------------------------------------------------------------
async function scheduleTaskReminder(task: Task) {
  await enqueue({
    orgId: task.org_id,
    leadId: task.lead_id,
    kind: "staff_notify",
    payload: { reason: "task_due", taskId: task.id, dueAt: task.due_at },
    runAt: new Date(task.due_at),
    dedupeKey: `notify:task:${task.id}:${task.due_at}`,
  });
}

/**
 * Adds a dated follow-up to a lead. Defaults to the lead's assignee, else the person creating it.
 * Whoever it's for gets an alert when it falls due.
 */
export async function createTask(
  lead: Lead,
  input: { kind: TaskKind; dueAt: Date; note?: string | null; assignedTo?: string | null },
  byUserId: string,
): Promise<Task> {
  const assignee = input.assignedTo === undefined ? (lead.assigned_to ?? byUserId) : input.assignedTo;
  const { data, error } = await adminDb()
    .from("tasks")
    .insert({
      org_id: lead.org_id,
      lead_id: lead.id,
      kind: input.kind,
      note: input.note?.trim() || null,
      due_at: input.dueAt.toISOString(),
      assigned_to: assignee,
      created_by: byUserId,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(`Could not add follow-up: ${error?.message}`);
  const task = data as Task;
  await logEvent(lead, "task_added", { task: task.id, kind: task.kind, due_at: task.due_at, to: assignee }, "user", byUserId);
  await scheduleTaskReminder(task);
  return task;
}

/** Moves a follow-up to a new time. The old reminder becomes stale and a new one is scheduled. */
export async function rescheduleTask(task: Task, dueAt: Date, byUserId: string) {
  if (task.done_at) return;
  const due = dueAt.toISOString();
  await adminDb().from("tasks").update({ due_at: due }).eq("id", task.id);
  await logEvent({ id: task.lead_id, org_id: task.org_id }, "task_rescheduled", { task: task.id, from: task.due_at, to: due }, "user", byUserId);
  await scheduleTaskReminder({ ...task, due_at: due });
}

export async function completeTask(task: Task, byUserId: string) {
  if (task.done_at) return;
  await adminDb().from("tasks").update({ done_at: new Date().toISOString(), done_by: byUserId, outcome: "done" }).eq("id", task.id);
  await logEvent({ id: task.lead_id, org_id: task.org_id }, "task_done", { task: task.id, kind: task.kind }, "user", byUserId);
}

/** Booked or lost: any open follow-ups on the lead are closed so nobody gets chased for them. */
export async function closeTasksForLead(lead: Pick<Lead, "id" | "org_id">, byUserId: string | null) {
  const { data } = await adminDb().from("tasks").select("id").eq("lead_id", lead.id).is("done_at", null);
  if (!data?.length) return;
  await adminDb()
    .from("tasks")
    .update({ done_at: new Date().toISOString(), done_by: byUserId, outcome: "cancelled" })
    .eq("lead_id", lead.id)
    .is("done_at", null);
  await logEvent(lead, "tasks_closed", { count: data.length }, byUserId ? "user" : "system", byUserId);
}

// ---------------------------------------------------------------------------
// Appointments (site visits)
// ---------------------------------------------------------------------------
const DAY_BEFORE_MS = 24 * HOUR;

/** Customer texts for a visit: a confirmation now and a reminder the day before (if that's still ahead). */
export async function scheduleAppointmentMessages(appt: Appointment, opts: { confirm: boolean; move?: string }) {
  if (!appt.notify_customer || appt.status !== "scheduled") return;
  // Each move gets its own keys, so moving a visit away and back still confirms the time again (L-3).
  const move = opts.move ? `:moved:${opts.move}` : "";
  const now = Date.now();
  const start = new Date(appt.starts_at).getTime();
  if (opts.confirm) {
    await enqueue({
      orgId: appt.org_id,
      leadId: appt.lead_id,
      kind: "customer_message",
      payload: { channel: "sms", purpose: "appointment", template: "appt_confirm_sms", appointmentId: appt.id, startsAt: appt.starts_at },
      runAt: new Date(now),
      dedupeKey: `appt:${appt.id}:confirm:${appt.starts_at}${move}`,
    });
  }
  const remindAt = start - DAY_BEFORE_MS;
  // Booked for tomorrow morning? The confirmation is enough; a reminder hours later is noise.
  if (remindAt > now + 12 * HOUR) {
    await enqueue({
      orgId: appt.org_id,
      leadId: appt.lead_id,
      kind: "customer_message",
      payload: { channel: "sms", purpose: "appointment", template: "appt_reminder_sms", appointmentId: appt.id, startsAt: appt.starts_at },
      runAt: new Date(remindAt),
      dedupeKey: `appt:${appt.id}:remind:${appt.starts_at}${move}`,
    });
  }
}

export async function notifyTechnician(appt: Appointment, byUserId: string | null, move?: string) {
  if (!appt.technician_id || appt.technician_id === byUserId) return;
  await enqueue({
    orgId: appt.org_id,
    leadId: appt.lead_id,
    kind: "staff_notify",
    payload: { reason: "appointment", appointmentId: appt.id, startsAt: appt.starts_at, ...(byUserId ? { assigner: byUserId } : {}) },
    runAt: new Date(),
    dedupeKey: `notify:appt:${appt.id}:${appt.technician_id}:${appt.starts_at}${move ? `:moved:${move}` : ""}`,
  });
}

/**
 * Puts a visit on the calendar for a lead. The technician gets an alert (unless they booked it
 * themselves); with notifyCustomer the customer gets a confirmation and a day-before reminder.
 */
export async function scheduleAppointment(
  lead: Lead,
  input: { kind: ApptKind; startsAt: Date; endsAt: Date; technicianId?: string | null; note?: string | null; notifyCustomer?: boolean },
  byUserId: string,
): Promise<Appointment> {
  if (input.endsAt.getTime() <= input.startsAt.getTime()) throw new UserError("The window must end after it starts.");
  if (input.technicianId) {
    const { data: m } = await adminDb().from("memberships").select("user_id").eq("org_id", lead.org_id).eq("user_id", input.technicianId).maybeSingle();
    if (!m) throw new UserError("That person isn't on this team.");
  }
  const { data, error } = await adminDb()
    .from("appointments")
    .insert({
      org_id: lead.org_id,
      lead_id: lead.id,
      customer_id: lead.customer_id ?? null,
      kind: input.kind,
      starts_at: input.startsAt.toISOString(),
      ends_at: input.endsAt.toISOString(),
      technician_id: input.technicianId ?? null,
      note: input.note?.trim() || null,
      notify_customer: Boolean(input.notifyCustomer && lead.phone && lead.sms_consent && lead.automation !== "stopped"),
      created_by: byUserId,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(`Could not book the visit: ${error?.message}`);
  const appt = data as Appointment;
  // Booking a visit means someone spoke to the customer: a new lead counts as contacted (stops the response clock).
  if (lead.status === "new") {
    const org = await loadOrg(lead.org_id);
    if (org) await changeStatus(org, lead, "contacted", byUserId);
  }
  await logEvent(lead, "appointment_booked", { appointment: appt.id, kind: appt.kind, starts_at: appt.starts_at, technician: appt.technician_id }, "user", byUserId);
  await notifyTechnician(appt, byUserId);
  await scheduleAppointmentMessages(appt, { confirm: true });
  return appt;
}

/** Moves a visit. Old texts/alerts become stale (they carry the old start time) and new ones are queued. */
export async function rescheduleAppointment(appt: Appointment, startsAt: Date, endsAt: Date, byUserId: string) {
  if (appt.status !== "scheduled") return;
  if (endsAt.getTime() <= startsAt.getTime()) throw new UserError("The window must end after it starts.");
  const next = { ...appt, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString() };
  if (next.starts_at === appt.starts_at && next.ends_at === appt.ends_at) return; // nothing moved (or a double submit)
  await adminDb().from("appointments").update({ starts_at: next.starts_at, ends_at: next.ends_at }).eq("id", appt.id);
  // Drop what was queued for the old time. The runner would skip most of it, but not after a move away
  // and back: the first round then matches the time again, and everyone hears twice.
  await adminDb()
    .from("jobs")
    .update({ status: "cancelled", result: "visit moved" })
    .eq("lead_id", appt.lead_id)
    .eq("status", "pending")
    .eq("payload->>appointmentId", appt.id);
  await logEvent({ id: appt.lead_id, org_id: appt.org_id }, "appointment_moved", { appointment: appt.id, from: appt.starts_at, to: next.starts_at }, "user", byUserId);
  await notifyTechnician(next, byUserId, appt.updated_at);
  await scheduleAppointmentMessages(next, { confirm: true, move: appt.updated_at });
}

/** Changes who's going. The new technician gets an alert. */
export async function reassignAppointment(appt: Appointment, technicianId: string | null, byUserId: string) {
  if (appt.status !== "scheduled" || appt.technician_id === technicianId) return;
  if (technicianId) {
    const { data: m } = await adminDb().from("memberships").select("user_id").eq("org_id", appt.org_id).eq("user_id", technicianId).maybeSingle();
    if (!m) throw new UserError("That person isn't on this team.");
  }
  await adminDb().from("appointments").update({ technician_id: technicianId }).eq("id", appt.id);
  await logEvent({ id: appt.lead_id, org_id: appt.org_id }, "appointment_reassigned", { appointment: appt.id, from: appt.technician_id, to: technicianId }, "user", byUserId);
  await notifyTechnician({ ...appt, technician_id: technicianId }, byUserId);
}

/** Done / cancelled / no one home. Pending texts for the visit are skipped by the runner. */
export async function setAppointmentStatus(appt: Appointment, status: Exclude<ApptStatus, "scheduled">, byUserId: string) {
  if (appt.status === status) return;
  await adminDb().from("appointments").update({ status }).eq("id", appt.id);
  await logEvent({ id: appt.lead_id, org_id: appt.org_id }, `appointment_${status}`, { appointment: appt.id, kind: appt.kind }, "user", byUserId);
  if (status !== "completed") return;
  const org = await loadOrg(appt.org_id);
  await planVisitDone(org, appt);
  await queueReviewRequest(org, appt);
}

/** A lost lead's upcoming visits are cancelled so nobody drives out. */
export async function cancelAppointmentsForLead(lead: Pick<Lead, "id" | "org_id">, byUserId: string | null) {
  const { data } = await adminDb().from("appointments").select("id").eq("lead_id", lead.id).eq("status", "scheduled");
  if (!data?.length) return;
  await adminDb().from("appointments").update({ status: "cancelled" }).eq("lead_id", lead.id).eq("status", "scheduled");
  await logEvent(lead, "appointments_cancelled", { count: data.length }, byUserId ? "user" : "system", byUserId);
}

// ---------------------------------------------------------------------------
// Missed-call recovery: callback tasks
// ---------------------------------------------------------------------------
const RETRY_AFTER_HOURS = [1, 3]; // after the 1st and 2nd failed attempt; then next business morning

/** When a callback should happen: within the response target if open, else when the business next opens. */
function callbackDue(org: Organization, from: Date, afterMs: number): Date {
  const settings = settingsOf(org);
  const at = new Date(from.getTime() + afterMs);
  if (isBusinessOpen(at, org.timezone, settings.businessHours)) return at;
  return nextOpenTime(at, org.timezone, settings.businessHours) ?? at;
}

/**
 * Every missed call needs a call back. Creates one "Call back" task per lead (a second missed call
 * from the same person doesn't add another), owned by the lead's assignee or the whole team.
 */
export async function ensureCallbackTask(org: Organization, lead: Lead, callId: string): Promise<Task | null> {
  const { data: open } = await adminDb().from("tasks").select("*").eq("lead_id", lead.id).eq("kind", "call_back").is("done_at", null).limit(1);
  if (open?.length) {
    const t = open[0] as Task;
    if (!t.call_id) await adminDb().from("tasks").update({ call_id: callId }).eq("id", t.id);
    await logEvent(lead, "callback_task_kept", { task: t.id }, "system");
    return t;
  }
  const settings = settingsOf(org);
  const due = callbackDue(org, new Date(), settings.slaMinutes * 60_000);
  const { data, error } = await adminDb()
    .from("tasks")
    .insert({
      org_id: org.id,
      lead_id: lead.id,
      kind: "call_back",
      note: "Missed call",
      due_at: due.toISOString(),
      assigned_to: lead.assigned_to ?? null,
      created_by: null,
      source: "missed_call",
      call_id: callId,
    })
    .select("*")
    .single();
  if (error || !data) return null;
  const task = data as Task;
  await logEvent(lead, "task_added", { task: task.id, kind: "call_back", due_at: task.due_at, to: task.assigned_to, auto: true }, "system");
  await scheduleTaskReminder(task);
  return task;
}

/**
 * A call attempt was logged. Reached: open call-backs are done and the missed calls count as recovered.
 * Voicemail / no answer: the call-back moves to the next try (in 1 hour, then 3 hours, then the next
 * business morning) and its owner is reminded then.
 */
async function trackCallback(lead: Lead, userId: string | null, outcome: "reached" | "voicemail" | "no_answer") {
  const now = new Date();
  const iso = now.toISOString();
  const { data: calls } = await adminDb().from("calls").select("id, first_callback_at, callback_attempts").eq("lead_id", lead.id).eq("missed", true);
  for (const c of (calls ?? []) as Array<{ id: string; first_callback_at: string | null; callback_attempts: number }>) {
    await adminDb()
      .from("calls")
      .update({ first_callback_at: c.first_callback_at ?? iso, callback_attempts: (c.callback_attempts ?? 0) + 1 })
      .eq("id", c.id);
  }

  const { data: open } = await adminDb().from("tasks").select("*").eq("lead_id", lead.id).eq("kind", "call_back").is("done_at", null);
  for (const t of (open ?? []) as Task[]) {
    const attempts = (t.attempts ?? 0) + 1;
    if (outcome === "reached") {
      await adminDb()
        .from("tasks")
        .update({ attempts, last_attempt_at: iso, last_outcome: outcome, done_at: iso, done_by: userId, outcome: "done" })
        .eq("id", t.id);
      await logEvent(lead, "task_done", { task: t.id, kind: t.kind, attempts }, "user", userId);
      continue;
    }
    const org = await loadOrg(lead.org_id);
    const wait = RETRY_AFTER_HOURS[attempts - 1];
    let due: Date;
    if (wait != null) {
      due = callbackDue(org, now, wait * HOUR);
    } else {
      // Third miss: try again first thing next business morning.
      const tomorrow = new Date(now.getTime() + 12 * HOUR);
      const settings = settingsOf(org);
      due = nextOpenTime(isBusinessOpen(tomorrow, org.timezone, settings.businessHours) ? new Date(now.getTime() + 18 * HOUR) : tomorrow, org.timezone, settings.businessHours) ?? new Date(now.getTime() + 24 * HOUR);
    }
    const dueIso = due.toISOString();
    await adminDb()
      .from("tasks")
      .update({ attempts, last_attempt_at: iso, last_outcome: outcome, due_at: dueIso, assigned_to: t.assigned_to ?? userId })
      .eq("id", t.id);
    await logEvent(lead, "callback_retry", { task: t.id, attempts, outcome, next: dueIso }, "user", userId);
    await scheduleTaskReminder({ ...t, due_at: dueIso });
  }
}

/** Someone tapped "Call" in the app. Logged so we can ask how it went. */
export async function recordCallStarted(lead: Lead, userId: string) {
  await logEvent(lead, "call_started", {}, "user", userId);
}
