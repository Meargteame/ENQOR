import "server-only";
import { hasFeature } from "@/lib/plan-gates";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { env } from "@/lib/env";
import { sendSms, ProviderError } from "@/lib/integrations/sms";
import { sendEmail } from "@/lib/integrations/email";
import { pushToUser } from "@/lib/integrations/push";
import { pushBody } from "@/lib/integrations/push-rules";
import { exactPrice } from "@/lib/quote-page-rules";
import { APPT_LABEL, DECLINE_LABEL, SERVICE_LABEL, SOURCE_LABEL, TASK_LABEL, type Appointment, type Job, type Lead, type Membership, type Organization, type Quote, type Task } from "@/lib/types";
import type { OrgSettings } from "@/lib/settings";
import { maybeSendWeeklySummaries } from "./summary";
import { enqueue, expireQuotes, isOptedOut, loadLead, loadOrg, logEvent, raiseAlert, settingsOf } from "./engine";
import { customerEmailSender, describeTime, firstName, fmtVisitWindow, formatUsPhone, isBusinessOpen, isTextableNumber, nextAllowedSendTime, nextOpenTime, renderTemplate, scheduledOnCall } from "./rules";
import { captureError, heartbeat } from "@/lib/monitoring";
import { callSummary, findCall, settleCall, visitFromCall } from "./ai-answering";
import { findVoicemail, transcriptLine } from "./voicemail";
import { emitIntegrationEvent } from "@/lib/integrations/events";
import { pushLeadToCrm } from "@/lib/integrations/crm";
import { canInviteToBook, visitTextConsent } from "./booking";
import { intakeSummary } from "./intake";
import { isDanger, withBookingHint } from "./booking-rules";
import { SAFETY_ADVICE } from "./safety";
import { reviewRoute } from "./reviews";

const MINUTE = 60_000;
const BACKOFF_MIN = [1, 5, 25, 60];

type Outcome =
  | { kind: "done"; result: string }
  | { kind: "skipped"; result: string }
  | { kind: "reschedule"; at: Date; result: string };

/** Claims and runs every due job. Safe to call concurrently (jobs are locked). */
export async function runDueJobs(limit = 25): Promise<{ processed: number; failed: number }> {
  await heartbeat("runner");
  await expireQuotes().catch((e) => captureError(e, { kind: "cron", route: "expireQuotes" }));
  await maybeSendWeeklySummaries().catch((e) => captureError(e, { kind: "cron", route: "weeklySummaries" }));
  const { data, error } = await adminDb().rpc("claim_jobs", { p_limit: limit });
  if (error) throw new Error(`claim_jobs failed: ${error.message}`);
  const jobs = (data ?? []) as Job[];
  let failed = 0;
  for (const job of jobs) {
    const ok = await runJob(job);
    if (!ok) failed++;
  }
  return { processed: jobs.length, failed };
}

async function finish(job: Job, status: Job["status"], patch: Record<string, unknown> = {}) {
  await adminDb()
    .from("jobs")
    .update({ status, locked_at: null, ...patch })
    .eq("id", job.id);
}

export async function runJob(job: Job): Promise<boolean> {
  try {
    const org = await loadOrg(job.org_id);
    const outcome = await processJob(job, org);
    if (outcome.kind === "reschedule") {
      // Holding (quiet hours, emergency stop) doesn't use up a retry attempt.
      await finish(job, "pending", { run_at: outcome.at.toISOString(), attempts: job.attempts - 1, result: outcome.result });
    } else {
      await finish(job, outcome.kind, { result: outcome.result, last_error: null });
    }
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const retryable = !(err instanceof ProviderError) || err.retryable;
    if (retryable && job.attempts < job.max_attempts) {
      const wait = BACKOFF_MIN[Math.min(job.attempts - 1, BACKOFF_MIN.length - 1)] * MINUTE;
      await finish(job, "pending", { run_at: new Date(Date.now() + wait).toISOString(), last_error: message });
      return false;
    }
    await finish(job, "failed", { last_error: message });
    // A provider saying no (bad number, rejected email) is the business's alert below; anything else is a bug.
    if (!(err instanceof ProviderError)) await captureError(err, { kind: "job", route: `job:${job.kind}`, orgId: job.org_id });
    await raiseAlert({
      orgId: job.org_id,
      leadId: job.lead_id,
      jobId: job.id,
      kind: `${job.kind}_failed`,
      message: `${describeJob(job)} failed after ${job.attempts} attempt(s): ${message}`,
    });
    if (job.kind === "customer_message" && job.lead_id) {
      // Manual fallback: tell a person so they can contact the customer themselves.
      await enqueue({
        orgId: job.org_id,
        leadId: job.lead_id,
        kind: "staff_notify",
        payload: { reason: "automation_failed" },
        dedupeKey: `notify:failed:${job.id}`,
      }).catch(() => undefined);
    }
    return false;
  }
}

export function describeJob(job: Pick<Job, "kind" | "payload">): string {
  if (job.kind === "customer_message") return `Customer ${job.payload.channel ?? ""} (${job.payload.purpose ?? "message"})`;
  if (job.kind === "staff_notify") return `Staff alert (${job.payload.reason ?? "notice"})`;
  if (job.kind === "crm_push") return `Sending the lead to ${job.payload.provider === "jobber" ? "Jobber" : "Housecall Pro"}`;
  return `Response-time check (level ${job.payload.level ?? 1})`;
}

async function processJob(job: Job, org: Organization): Promise<Outcome> {
  const settings = settingsOf(org);
  const lead = job.lead_id ? await loadLead(job.lead_id) : null;
  switch (job.kind) {
    case "customer_message":
      if (org.automation_paused) {
        return { kind: "reschedule", at: new Date(Date.now() + 15 * MINUTE), result: "held: emergency stop is on" };
      }
      if (!lead) return { kind: "skipped", result: "lead deleted" };
      return customerMessage(job, org, settings, lead);
    case "staff_notify":
      if (!lead) return { kind: "skipped", result: "lead deleted" };
      return staffNotify(job, org, settings, lead);
    case "sla_check":
      if (!lead) return { kind: "skipped", result: "lead deleted" };
      return slaCheck(job, org, settings, lead);
    case "crm_push":
      if (!lead) return { kind: "skipped", result: "lead deleted" };
      if (!job.payload.provider) return { kind: "skipped", result: "no CRM named" };
      if (!hasFeature(org, "fieldCrm")) return { kind: "skipped", result: "not on their plan" };
      return pushLeadToCrm(lead, job.payload.provider);
    default:
      return { kind: "skipped", result: `unknown job kind ${job.kind}` };
  }
}

// ---------------------------------------------------------------------------
/** Loads the visit a job refers to; null when it was cancelled, finished or moved since the job was queued. */
async function liveAppointment(job: Job): Promise<Appointment | null> {
  if (!job.payload.appointmentId) return null;
  const appt = (must(await adminDb().from("appointments").select("*").eq("id", job.payload.appointmentId).maybeSingle(), "the visit") as Appointment) ?? null;
  if (!appt || appt.status !== "scheduled") return null;
  if (job.payload.startsAt && new Date(appt.starts_at).getTime() !== new Date(job.payload.startsAt).getTime()) return null;
  return appt;
}

/** Who told this customer "on my way" in the last few hours, while that visit is still open. */
async function technicianOnTheWay(lead: Lead): Promise<string | null> {
  const sent = must(
    await adminDb().from("lead_events").select("data").eq("lead_id", lead.id).eq("type", "on_my_way").gte("created_at", new Date(Date.now() - 3 * 60 * MINUTE).toISOString()).order("created_at", { ascending: false }).limit(1),
    "the on-my-way text",
  ) as Array<{ data: { appointment?: string } }> | null;
  if (!sent?.[0]?.data.appointment) return null;
  const visit = must(await adminDb().from("appointments").select("status, technician_id").eq("id", sent[0].data.appointment).maybeSingle(), "the visit") as Pick<Appointment, "status" | "technician_id"> | null;
  return visit?.status === "scheduled" ? visit.technician_id : null;
}

function visitVars(appt: Appointment | null, tz: string): Record<string, string> {
  return appt ? { visit: fmtVisitWindow(appt.starts_at, appt.ends_at, tz), visit_kind: APPT_LABEL[appt.kind] } : {};
}

// ---------------------------------------------------------------------------
function templateVars(org: Organization, settings: OrgSettings, lead: Lead, extra: Record<string, string | number> = {}) {
  const now = new Date();
  const open = isBusinessOpen(now, org.timezone, settings.businessHours);
  const next = open ? now : nextOpenTime(now, org.timezone, settings.businessHours);
  const nextOpen = next ? describeTime(next, now, org.timezone) : "as soon as we can";
  return {
    company: org.name,
    first_name: firstName(lead.name),
    name: lead.name || (lead.phone && formatUsPhone(lead.phone)) || lead.email || "Unknown caller",
    name_suffix: lead.name ? ` (${lead.name})` : "",
    phone: lead.phone ? formatUsPhone(lead.phone) : lead.source === "missed_call" ? "a withheld number" : "",
    service: SERVICE_LABEL[lead.service_type] ?? lead.service_type,
    source: SOURCE_LABEL[lead.source] ?? lead.source,
    urgency_word: lead.urgency === "emergency" ? "URGENT " : "",
    next_open: nextOpen,
    when: open ? "shortly" : nextOpen,
    link: `${env.baseUrl()}/leads/${lead.id}`,
    ...extra,
  };
}

/**
 * Follow-up texts (new-lead and quote sequences) sent to this lead in the last 24 hours.
 * Instant replies, missed-call text-backs and visit confirmations don't count toward the daily limit.
 */
async function automatedSmsInLast24h(leadId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * MINUTE).toISOString();
  const sent = must(
    await adminDb()
      .from("messages")
      .select("job_id")
      .eq("lead_id", leadId)
      .eq("direction", "outbound")
      .eq("channel", "sms")
      .eq("audience", "customer")
      .eq("automated", true)
      .gte("created_at", since),
    "the daily text limit",
  );
  const ids = (sent ?? []).map((m) => m.job_id as string | null).filter((x): x is string => Boolean(x));
  if (!ids.length) return 0;
  const js = must(await adminDb().from("jobs").select("id, payload").in("id", ids), "the daily text limit");
  return (js ?? []).filter((j) => ["followup", "quote_followup"].includes((j.payload as { purpose?: string } | null)?.purpose ?? "")).length;
}

async function customerMessage(job: Job, org: Organization, settings: OrgSettings, lead: Lead): Promise<Outcome> {
  const { purpose = "followup" } = job.payload;
  let { channel = "sms" } = job.payload;
  let template = job.payload.template;
  if (job.payload.assistantCall) {
    const call = await settleCall(org, lead, job.payload.assistantCall);
    if (call?.live) return { kind: "reschedule", at: new Date(Date.now() + MINUTE / 2), result: "held: the assistant is on the phone with them" };
    if (call?.data.outcome === "danger") return { kind: "skipped", result: "told to leave the home and call 911" };
    if (call?.data.appointment) return { kind: "skipped", result: "booked a visit on the call" };
    if (call?.spoke) template = "ai_call_sms";
  }
  const isFollowup = purpose === "followup" || purpose === "quote_followup";

  // --- stop conditions -----------------------------------------------------
  if (lead.automation === "stopped") return { kind: "skipped", result: "contact opted out" };
  // Visit confirmations/reminders are for booked work; everything else stops once a lead is booked or lost.
  let appt: Appointment | null = null;
  if (purpose === "appointment") {
    if (lead.status === "lost") return { kind: "skipped", result: "lead lost" };
    appt = await liveAppointment(job);
    if (!appt) return { kind: "skipped", result: "visit cancelled or moved" };
  } else if (purpose === "review") {
    if (lead.status === "lost") return { kind: "skipped", result: "lead lost" };
    if (job.payload.appointmentId) {
      const v = must(await adminDb().from("appointments").select("status").eq("id", job.payload.appointmentId).maybeSingle(), "the visit") as { status: string } | null;
      if (v?.status !== "completed") return { kind: "skipped", result: "visit no longer marked done" };
    }
    const route = await reviewRoute(org, lead, job.payload.appointmentId ?? null);
    if ("skip" in route) return { kind: "skipped", result: route.skip };
    channel = route.channel;
  } else if (lead.status === "lost" || (lead.status === "booked" && !(purpose === "quote_followup" && job.payload.quoteId))) {
    return { kind: "skipped", result: `lead ${lead.status}` };
  }
  if (isFollowup && lead.automation !== "active") return { kind: "skipped", result: "automation paused (handed off)" };
  if (purpose === "followup") {
    const engaged =
      lead.status !== "new" ||
      lead.first_human_contact_at ||
      (lead.last_inbound_at && lead.last_inbound_at > lead.created_at);
    if (engaged) return { kind: "skipped", result: "lead already engaged" };
  }
  if (purpose === "quote_followup") {
    // Booked with a quote still open: it was sent after the booking. Quotes from before it were settled then.
    if (lead.status !== "quote_sent" && lead.status !== "booked") return { kind: "skipped", result: "lead no longer at quote stage" };
    if (job.payload.quoteId) {
      const q = must(await adminDb().from("quotes").select("status, responded_at").eq("id", job.payload.quoteId).maybeSingle(), "the quote");
      if (!q) return { kind: "skipped", result: "quote deleted" };
      if (q.status !== "sent") return { kind: "skipped", result: `quote ${q.status}` };
      if (q.responded_at) return { kind: "skipped", result: "customer answered the quote" };
    }
    if (lead.last_inbound_at && lead.quote_sent_at && lead.last_inbound_at > lead.quote_sent_at) {
      return { kind: "skipped", result: "customer replied after quote" };
    }
  }

  // --- channel checks --------------------------------------------------------
  if (channel === "sms") {
    if (!settings.texting.live) return { kind: "skipped", result: "texting not approved yet (A2P pending)" };
    if (!lead.phone) return { kind: "skipped", result: "no phone number" };
    if (await isOptedOut(org.id, lead.phone)) return { kind: "skipped", result: "phone opted out" };
    // Replies to someone who just called or texted us are allowed; everything else needs consent.
    const customerInitiated = purpose === "missed_call" || (purpose === "ack" && lead.source === "sms");
    // Booking a visit by text agrees to texts about that visit only. (Review requests were checked above.)
    const agreed = lead.sms_consent || purpose === "review" || (appt !== null && (await visitTextConsent(lead.id, appt.id)).visit);
    if (!customerInitiated && !agreed) return { kind: "skipped", result: "no SMS consent on record" };
  } else if (!lead.email) {
    return { kind: "skipped", result: "no email address" };
  }

  // --- timing: quiet hours, Sundays, daily cap -------------------------------
  const now = new Date();
  if (channel === "sms") {
    // An instant reply to someone who contacted us minutes ago is expected even late
    // in the evening; anything else waits for the quiet-hours window to end.
    const instantReply = (purpose === "ack" || purpose === "missed_call") && now.getTime() - new Date(job.created_at).getTime() < 15 * MINUTE;
    const allowedAt = instantReply ? now : nextAllowedSendTime(now, org.timezone, settings, { followup: isFollowup || purpose === "review" });
    if (allowedAt.getTime() - now.getTime() > MINUTE) {
      return { kind: "reschedule", at: allowedAt, result: "held for quiet hours" };
    }
    if (isFollowup && (await automatedSmsInLast24h(lead.id)) >= settings.maxFollowupSmsPerDay) {
      return { kind: "reschedule", at: new Date(now.getTime() + 24 * 60 * MINUTE), result: "held: daily SMS cap reached" };
    }
  } else if (isFollowup || purpose === "review") {
    // Follow-up emails keep the same quiet hours and no-Sunday rule as texts (FIX-LIST B-9).
    // Replies to someone who just wrote in still go straight away.
    const allowedAt = nextAllowedSendTime(now, org.timezone, settings, { followup: true });
    if (allowedAt.getTime() - now.getTime() > MINUTE) {
      return { kind: "reschedule", at: allowedAt, result: "held for quiet hours" };
    }
  }

  // --- render and send -------------------------------------------------------
  const vars = templateVars(org, settings, lead, { ...visitVars(appt, org.timezone), ...(purpose === "review" ? { review_link: settings.reviews.url ?? "" } : {}) });
  let templateKey = template ?? (purpose === "review" ? (channel === "sms" ? "review_sms" : "review_email") : undefined);
  if (!templateKey && purpose === "ack") {
    templateKey =
      lead.urgency === "emergency"
        ? "ack_sms_emergency"
        : isBusinessOpen(now, org.timezone, settings.businessHours)
          ? "ack_sms_open"
          : "ack_sms_closed";
  }
  if (!templateKey) return { kind: "skipped", result: "no template" };

  let subject: string | null = null;
  let body: string;
  let res;
  if (channel === "sms") {
    body = renderTemplate(settings.templates[templateKey] ?? "", vars);
    if (!body) return { kind: "skipped", result: `template ${templateKey} is empty` };
    // An edited template may have lost the link, and a review request without one is only noise.
    if (purpose === "review" && !body.includes(settings.reviews.url!)) body = `${body} ${settings.reviews.url}`;
    if (["missed_call_sms", "ai_call_sms", "ack_sms_open", "ack_sms_closed"].includes(templateKey) && (await canInviteToBook(org, lead))) body = withBookingHint(body);
    res = await sendSms({ to: lead.phone!, from: org.sms_number, body, orgId: org.id });
  } else {
    subject = renderTemplate(settings.templates[`${templateKey}_subject`] ?? `Message from ${org.name}`, vars);
    body = renderTemplate(settings.templates[`${templateKey}_body`] ?? "", vars);
    if (!body) return { kind: "skipped", result: `template ${templateKey}_body is empty` };
    if (purpose === "review" && !body.includes(settings.reviews.url!)) body = `${body}\n\n${settings.reviews.url}`;
    // First thing they read, whatever the business's own template says.
    if (purpose === "ack" && isDanger(lead.message)) body = `${SAFETY_ADVICE}\n\n${body}`;
    res = await sendEmail({ to: lead.email!, from: customerEmailSender(org, env.defaultEmailFrom()), subject, text: body });
  }

  await adminDb().from("messages").insert({
    org_id: org.id,
    lead_id: lead.id,
    direction: "outbound",
    channel,
    audience: "customer",
    to_addr: channel === "sms" ? lead.phone : lead.email,
    from_addr: channel === "sms" ? org.sms_number : customerEmailSender(org, env.defaultEmailFrom()),
    subject,
    body,
    status: res.status,
    provider_id: res.providerId,
    automated: true,
    job_id: job.id,
  });
  if (!lead.first_response_at) {
    await adminDb().from("leads").update({ first_response_at: now.toISOString() }).eq("id", lead.id);
  }
  await logEvent(lead, "auto_message_sent", { channel, purpose, template: templateKey });
  if (purpose === "review") await logEvent(lead, "review_requested", { channel, appointment: job.payload.appointmentId ?? null });
  return { kind: "done", result: `${channel} ${res.status}` };
}

// ---------------------------------------------------------------------------
async function recipients(org: Organization, opts: { adminsOnly?: boolean; onCallOnly?: boolean }) {
  let q = adminDb().from("memberships").select("*").eq("org_id", org.id);
  if (opts.adminsOnly) q = q.in("role", ["owner", "admin"]);
  let people = (must(await q, "the team") ?? []) as Membership[];
  if (opts.onCallOnly) {
    // The weekly schedule wins when it's on; otherwise the per-person "on call" switch.
    const scheduled = scheduledOnCall(new Date(), org.timezone, settingsOf(org).onCall);
    people = scheduled === undefined ? people.filter((m) => m.on_call) : people.filter((m) => m.user_id === scheduled);
  }
  return people;
}

/** Who an escalation step means, for this lead, right now. */
async function resolveTarget(org: Organization, lead: Lead, to: string, open: boolean): Promise<Membership[]> {
  const all = await recipients(org, {});
  if (to === "assignee") {
    if (lead.assigned_to) return all.filter((m) => m.user_id === lead.assigned_to);
    if (!open && lead.urgency === "emergency") return recipients(org, { onCallOnly: true });
    return all;
  }
  if (to === "on_call") return recipients(org, { onCallOnly: true });
  if (to === "admins") return recipients(org, { adminsOnly: true });
  if (to.startsWith("person:")) return all.filter((m) => m.user_id === to.slice("person:".length));
  return all;
}

/** Did someone on the team act on this lead after `since` (called, texted, changed status, took it, booked a visit)? */
async function staffActedSince(leadId: string, since: string): Promise<boolean> {
  const data = must(
    await adminDb()
      .from("lead_events")
      .select("type")
      .eq("lead_id", leadId)
      .eq("actor", "user")
      .gte("created_at", since)
      .in("type", ["contact_attempt", "manual_sms", "status_changed", "claimed", "appointment_booked"])
      .limit(1),
    "whether someone answered",
  );
  return Boolean(data?.length);
}

/**
 * What happened to the caller's text-back, for the team's missed-call alert (FIX-LIST B-8). Worked
 * out when the alert goes out: the alert used to say "Text-back sent" even when it wasn't.
 */
async function textbackNote(org: Organization, settings: OrgSettings, lead: Lead): Promise<string> {
  if (!lead.phone) return "No text-back: their number was withheld.";
  if (await isOptedOut(org.id, lead.phone)) return "No text-back: they opted out of texts.";
  if (!settings.texting.live) return "No text-back: texting isn't approved for your number yet.";
  if (org.automation_paused) return "No text-back: the emergency stop is on.";
  if (!isTextableNumber(lead.phone)) return "No text-back: not a US or Canadian number.";
  return "Text-back sent.";
}

/** Why a text didn't arrive, in plain words, from the "Twilio 30006" saved with it. */
export function deliveryProblem(error: string | null): string {
  switch (error?.match(/\d{5}/)?.[0]) {
    case "30006":
      return "that number can't get texts, it's probably a landline";
    case "30003":
      return "their phone was off or out of reach";
    case "30004":
    case "21610":
      return "their number blocks texts from you";
    case "30005":
      return "the number isn't in use";
    case "30007":
      return "the phone company filtered it as spam";
    case "30034":
      return "your number isn't approved for texting yet";
    default:
      return `the phone company refused it${error ? ` (${error})` : ""}`;
  }
}

/** Corrects the fixed "Text-back sent." line in templates written before {{textback}} existed. */
function withTextbackLine(body: string, note: string): string {
  return body.replace("Text-back sent.", note);
}

async function staffNotify(job: Job, org: Organization, settings: OrgSettings, lead: Lead): Promise<Outcome> {
  const reason = job.payload.reason ?? "new_lead";
  if (job.payload.assistantCall) {
    const call = await settleCall(org, lead, job.payload.assistantCall);
    if (call?.live) return { kind: "reschedule", at: new Date(Date.now() + MINUTE / 2), result: "held: the assistant is on the phone with them" };
    if (call?.spoke) return { kind: "skipped", result: "the assistant's own summary covers this call" };
  }
  const aiCall = reason === "ai_call" ? (await findCall(lead.id, job.payload.callSid ?? ""))?.data ?? null : null;
  if (reason === "ai_call" && !aiCall) return { kind: "skipped", result: "call not found" };
  const aiVisit = aiCall ? await visitFromCall(aiCall) : null;
  const intake = reason === "intake" ? await intakeSummary(lead) : null;
  if (reason === "intake" && !intake) return { kind: "skipped", result: "no answers by text" };
  const minutes = Math.round((Date.now() - new Date(lead.created_at).getTime()) / MINUTE);
  const { data: lastReply } = await adminDb()
    .from("messages")
    .select("body")
    .eq("lead_id", lead.id)
    .eq("direction", "inbound")
    .eq("audience", "customer")
    .order("created_at", { ascending: false })
    .limit(1);
  const { data: lastFail } = await adminDb()
    .from("jobs")
    .select("last_error")
    .eq("lead_id", lead.id)
    .eq("status", "failed")
    .order("updated_at", { ascending: false })
    .limit(1);
  // Task reminders: skip if the task was done, deleted or moved since this reminder was scheduled.
  let task: Task | null = null;
  if (reason === "task_due") {
    task = job.payload.taskId ? ((must(await adminDb().from("tasks").select("*").eq("id", job.payload.taskId).maybeSingle(), "the task") as Task) ?? null) : null;
    if (!task || task.done_at) return { kind: "skipped", result: "task already done" };
    // A brand-new missed call is already on the response clock (new-lead + "not contacted yet" alerts).
    if (task.source === "missed_call" && !task.attempts && lead.status === "new" && !lead.first_human_contact_at) {
      return { kind: "skipped", result: "response clock is chasing this call back" };
    }
    if (job.payload.dueAt && task.due_at !== job.payload.dueAt && new Date(task.due_at).getTime() !== new Date(job.payload.dueAt).getTime()) {
      return { kind: "skipped", result: "task was rescheduled" };
    }
  }
  let appt: Appointment | null = null;
  if (reason === "appointment" || reason === "visit_booked" || reason === "visit_moved") {
    appt = await liveAppointment(job);
    if (!appt) return { kind: "skipped", result: "visit cancelled or moved" };
  }
  const voicemail = reason === "voicemail" ? (await findVoicemail(lead.id, job.payload.callSid ?? ""))?.data ?? null : null;
  if (reason === "voicemail" && !voicemail) return { kind: "skipped", result: "voicemail not found" };
  let undelivered: { error: string | null } | null = null;
  if (reason === "undelivered") {
    const { data: m } = await adminDb().from("messages").select("error").eq("provider_id", job.payload.messageSid ?? "").maybeSingle();
    undelivered = (m as { error: string | null } | null) ?? { error: null };
  }
  const quote = reason === "quote_accepted" || reason === "quote_declined" ? (must(await adminDb().from("quotes").select("*").eq("id", job.payload.quoteId ?? "").maybeSingle(), "the quote") as Quote | null) : null;
  if (!quote && (reason === "quote_accepted" || reason === "quote_declined")) return { kind: "skipped", result: "quote deleted" };
  const choice = quote?.chosen_option != null ? quote.options[quote.chosen_option] : null;
  let assigner = "Someone";
  if (job.payload.assigner) {
    const { data: a } = await adminDb().from("memberships").select("full_name, email").eq("org_id", org.id).eq("user_id", job.payload.assigner).maybeSingle();
    assigner = (a as { full_name: string | null; email: string | null } | null)?.full_name || (a as { email: string | null } | null)?.email || assigner;
  }
  const vars = templateVars(org, settings, lead, {
    task: task ? (task.note ? `${TASK_LABEL[task.kind]}: ${task.note}` : TASK_LABEL[task.kind]) : "",
    attempt: task?.attempts ? ` (try ${task.attempts + 1}, last: ${task.last_outcome === "voicemail" ? "voicemail" : "no answer"})` : "",
    assigner,
    minutes,
    reply: (lastReply?.[0]?.body ?? "").slice(0, 140),
    error: undelivered ? deliveryProblem(undelivered.error) : lastFail?.[0]?.last_error ?? "provider error",
    waited: job.payload.since ? Math.max(1, Math.round((Date.now() - new Date(job.payload.since).getTime()) / MINUTE)) : minutes,
    ...visitVars(appt, org.timezone),
    quote: quote?.title ?? "",
    quote_choice: choice ? `${choice.label}${choice.amount != null ? ` at ${exactPrice(choice.amount)}` : ""}` : "",
    quote_reason: quote?.decline_reason ? DECLINE_LABEL[quote.decline_reason].toLowerCase() : "",
    seconds: String(voicemail?.seconds ?? ""),
    transcript: transcriptLine(voicemail),
    address: lead.address ? `Address: ${lead.address}.` : "No address yet.",
    ...(intake?.name ? { name: intake.name } : {}),
    ...(intake?.address ? { address: `Address: ${intake.address}.` } : {}),
    summary: intake ? intake.summary : aiCall ? callSummary(aiCall, lead, aiVisit ? `${APPT_LABEL[aiVisit.kind]}, ${fmtVisitWindow(aiVisit.starts_at, aiVisit.ends_at, org.timezone)}` : null, aiCall.callback && aiCall.callback !== lead.phone ? formatUsPhone(aiCall.callback) : null) : "",
  });
  const templateKey = {
    new_lead: "staff_new_lead",
    missed_call: "staff_missed_call",
    unanswered: "staff_unanswered",
    escalation: "staff_escalation",
    customer_reply: "staff_customer_reply",
    automation_failed: "staff_automation_failed",
    assigned: "staff_assigned",
    task_due: "staff_task_due",
    appointment: "staff_appointment",
    reply_unanswered: "staff_reply_unanswered",
    opted_out: "staff_opted_out",
    voicemail: "staff_voicemail",
    undelivered: "staff_undelivered",
    visit_booked: "staff_visit_booked",
    visit_moved: "staff_visit_moved",
    ai_call: "staff_ai_call",
    intake: "staff_intake",
    quote_accepted: "staff_quote_accepted",
    quote_declined: "staff_quote_declined",
  }[reason];
  const textback = reason !== "missed_call" ? "" : job.payload.noText ? "ENQOR had stopped this call and didn't text them." : await textbackNote(org, settings, lead);
  let body = renderTemplate(settings.templates[templateKey] ?? "", { ...vars, textback });
  if (textback) body = withTextbackLine(body, textback);
  if (reason === "visit_booked" && appt?.note?.startsWith("Booked online")) body = body.replace("Booked by text", "Booked online");

  // Assigned leads: the assignee gets the alerts about their lead (not the whole team).
  // Otherwise: after hours, urgent leads go to on-call staff; escalations go to owners/admins.
  const open = isBusinessOpen(new Date(), org.timezone, settings.businessHours);
  const toAssignee = lead.assigned_to && ["new_lead", "missed_call", "unanswered", "customer_reply", "assigned", "opted_out", "voicemail", "undelivered", "visit_booked", "visit_moved", "ai_call", "intake", "quote_accepted", "quote_declined"].includes(reason);
  let people: Membership[];
  const taskOwner = task?.assigned_to ?? lead.assigned_to;
  if (job.payload.to) people = await resolveTarget(org, lead, job.payload.to, open);
  else if (reason === "appointment" && appt?.technician_id) people = (await recipients(org, {})).filter((m) => m.user_id === appt.technician_id);
  else if (reason === "task_due" && taskOwner) people = (await recipients(org, {})).filter((m) => m.user_id === taskOwner);
  else if (toAssignee) people = (await recipients(org, {})).filter((m) => m.user_id === lead.assigned_to);
  else if (reason === "escalation") people = await recipients(org, { adminsOnly: true });
  else if (!open && lead.urgency === "emergency") people = await recipients(org, { onCallOnly: true });
  else people = await recipients(org, {});
  // "The gate code is 4411" has to reach the technician who is driving there, whoever owns the lead.
  if (reason === "customer_reply") {
    const driving = await technicianOnTheWay(lead);
    if (driving && !people.some((m) => m.user_id === driving)) people = [...people, ...(await recipients(org, {})).filter((m) => m.user_id === driving)];
  }
  if (!people.length) people = await recipients(org, { adminsOnly: true });
  if (!people.length) {
    await raiseAlert({ orgId: org.id, leadId: lead.id, jobId: job.id, severity: "warning", kind: "no_recipients", message: "No staff are set up to receive alerts." });
    return { kind: "skipped", result: "no recipients" };
  }

  let sent = 0;
  let pushed = 0;
  const errors: string[] = [];
  const note = { title: org.name, body: pushBody(body), url: `/leads/${lead.id}`, tag: `lead-${lead.id}` };
  // Until carriers approve the number for texting, staff texts would bounce: email them instead.
  const smsLive = settings.texting.live;
  for (const p of people) {
    const sends: Array<Promise<void>> = [];
    if (smsLive && p.notify_sms && p.phone) {
      sends.push(
        sendSms({ to: p.phone, from: org.sms_number, body, orgId: org.id }).then(async (r) => {
          await adminDb().from("messages").insert({
            org_id: org.id, lead_id: lead.id, direction: "outbound", channel: "sms", audience: "staff",
            to_addr: p.phone, from_addr: org.sms_number, body, status: r.status, provider_id: r.providerId, automated: true, job_id: job.id,
          });
          sent++;
        }),
      );
    }
    if ((p.notify_email || (!smsLive && p.notify_sms)) && p.email) {
      const subject = body.length > 80 ? `${body.slice(0, 77)}...` : body;
      sends.push(
        sendEmail({ to: p.email, subject: `[ENQOR] ${subject}`, text: body }).then(async (r) => {
          await adminDb().from("messages").insert({
            org_id: org.id, lead_id: lead.id, direction: "outbound", channel: "email", audience: "staff",
            to_addr: p.email, subject, body, status: r.status, provider_id: r.providerId, automated: true, job_id: job.id,
          });
          sent++;
        }),
      );
    }
    // On top of texts and emails, to each device where this person turned alerts on.
    sends.push(pushToUser(p.user_id, note).then((n) => void (pushed += n)));
    const results = await Promise.allSettled(sends);
    results.forEach((r) => r.status === "rejected" && errors.push(String((r.reason as Error)?.message ?? r.reason)));
  }
  if (!sent && !pushed && errors.length) throw new Error(`All staff alerts failed: ${errors[0]}`);
  if (errors.length) {
    await raiseAlert({ orgId: org.id, leadId: lead.id, jobId: job.id, severity: "warning", kind: "partial_notify", message: `Some staff alerts failed: ${errors[0]}` });
  }
  await logEvent(lead, "staff_notified", { reason, recipients: sent, ...(pushed ? { devices: pushed } : {}) });
  // Webhooks get the voicemail once, at this point, when the transcript has (usually) arrived.
  if (voicemail) {
    await emitIntegrationEvent(lead, "voicemail_ready", {
      call_sid: voicemail.call_sid,
      seconds: voicemail.seconds,
      transcript: voicemail.transcript,
      transcript_status: voicemail.transcript_status,
    });
  }
  return { kind: "done", result: `notified ${sent}${pushed ? `, ${pushed} on phones` : ""}` };
}

// ---------------------------------------------------------------------------
async function slaCheck(job: Job, org: Organization, settings: OrgSettings, lead: Lead): Promise<Outcome> {
  const chain = job.payload.chain ?? "new";
  const since = job.payload.since;
  if (chain === "new") {
    const handled = lead.status !== "new" || lead.handed_off_at || lead.first_human_contact_at;
    if (handled) return { kind: "skipped", result: "lead already handled" };
  } else {
    if (lead.status === "booked" || lead.status === "lost") return { kind: "skipped", result: `lead ${lead.status}` };
    if (since && (await staffActedSince(lead.id, since))) return { kind: "skipped", result: "someone answered" };
  }
  const steps = settings.escalation.steps.length ? settings.escalation.steps : [{ afterMinutes: 0, to: "assignee" as const }];
  const level = job.payload.level ?? 1;
  const step = steps[level - 1];
  if (!step) return { kind: "skipped", result: "end of the escalation ladder" };

  const reason = chain === "reply" ? "reply_unanswered" : level === 1 ? "unanswered" : "escalation";
  // A restarted ladder (e.g. after an urgent reply) needs its own keys: dedupe keys are unique
  // forever, so reusing the first ladder's keys would silently drop every alert (FIX-LIST B-2).
  const run = job.payload.run ? `${job.payload.run}:` : "";
  await enqueue({
    orgId: org.id,
    leadId: lead.id,
    kind: "staff_notify",
    payload: { reason, to: step.to, since },
    dedupeKey: chain === "new" ? (level === 1 ? `notify:unanswered:${run}${lead.id}` : `notify:escalation:${level}:${run}${lead.id}`) : `notify:reply:${level}:${lead.id}:${since}`,
  });
  const next = steps[level];
  if (next) {
    await enqueue({
      orgId: org.id,
      leadId: lead.id,
      kind: "sla_check",
      payload: { level: level + 1, chain, since, ...(job.payload.run ? { run: job.payload.run } : {}) },
      runAt: new Date(Date.now() + Math.max(1, next.afterMinutes - step.afterMinutes) * MINUTE),
      dedupeKey: chain === "new" ? `sla:${level + 1}:${run}${lead.id}` : `sla:reply:${level + 1}:${lead.id}:${since}`,
    });
  }
  if (level > 1) {
    await raiseAlert({
      orgId: org.id,
      leadId: lead.id,
      severity: "warning",
      kind: chain === "reply" ? "reply_escalation" : "sla_escalation",
      message: chain === "reply" ? `${lead.name || (lead.phone && formatUsPhone(lead.phone)) || "A customer"} replied and hasn't had an answer.` : `${lead.name || (lead.phone && formatUsPhone(lead.phone)) || "A lead"} has not been contacted.`,
    });
  }
  await logEvent(lead, chain === "reply" ? "reply_unanswered" : level === 1 ? "sla_missed" : "sla_escalated", { level, to: step.to });
  return { kind: "done", result: `step ${level}: told ${step.to}` };
}
