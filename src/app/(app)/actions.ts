"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { ORG_COOKIE, requireLead, requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { isSimulated } from "@/lib/env";
import { resolveSettings, type Day, type EscalationStep, type OrgSettings, type Sequence, type Window } from "@/lib/settings";
import {
  APPT_KINDS,
  DECLINE_REASONS,
  LEAD_STATUSES,
  SERVICE_TYPES,
  TASK_KINDS,
  type Appointment,
  type ApptKind,
  type DeclineReason,
  type LeadStatus,
  type Quote,
  type QuoteOption,
  type ServiceType,
  type Task,
  type TaskKind,
} from "@/lib/types";
import {
  acceptQuote,
  addNote,
  assignLead,
  captureEnquiry,
  changeStatus,
  claimLead,
  completeTask,
  createTask,
  declineQuote,
  deleteDraftQuote,
  handleInboundEmail,
  handleInboundSms,
  logContactAttempt,
  logEvent,
  recordCallStarted,
  recordMissedCall,
  rescheduleTask,
  reassignAppointment,
  saveQuote,
  sendQuote,
  rescheduleAppointment,
  scheduleAppointment,
  setAppointmentStatus,
  sendManualSms,
  setAutomation,
} from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { actorOf, diff, logAudit } from "@/lib/audit";
import { assertCan, canSeeLead, PERMISSIONS, type Perms } from "@/lib/permissions";
import { deliverSummary, renderWeeklySummary, weekStats } from "@/lib/workflows/summary";
import { cleanKeywords, normalizePhone, zonedInputToDate } from "@/lib/workflows/rules";
import { UserError } from "@/lib/errors";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  const n = v ? Number(v.replace(/[^0-9.]/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const kick = () => after(() => runDueJobs().catch(console.error));

type MemberCtx = Awaited<ReturnType<typeof requireMember>>;

/**
 * Settings as people think of them, for the audit diff: follow-up steps become "step 1: wait, channel,
 * message" (not internal template keys), and the per-step templates aren't listed twice.
 */
function auditView(s: OrgSettings) {
  const steps = (seq: Sequence) =>
    Object.fromEntries(
      seq.steps.map((st, i) => [
        String(i + 1),
        {
          wait: `${st.afterHours} h`,
          channel: st.channel === "email" ? "email" : "text",
          message: st.channel === "email" ? (s.templates[`${st.template}_body`] ?? "") : (s.templates[st.template] ?? ""),
        },
      ]),
    );
  const templates = Object.fromEntries(Object.entries(s.templates).filter(([k]) => !k.startsWith("seq_")));
  return {
    ...s,
    templates,
    sequences: {
      newLead: { enabled: s.sequences.newLead.enabled, steps: steps(s.sequences.newLead) },
      quoteSent: { enabled: s.sequences.quoteSent.enabled, steps: steps(s.sequences.quoteSent) },
    },
  };
}

/**
 * Saves a change to the business (name, number, settings…) and records it in the audit log with a
 * field-by-field before/after. Settings are compared after defaults are applied, so only real
 * changes show up.
 */
async function auditedOrgUpdate(ctx: MemberCtx, area: string, patch: Record<string, unknown>, summary = `Changed ${area}`) {
  const { org } = ctx;
  const { error } = await adminDb().from("organizations").update(patch).eq("id", org.id);
  if (error) throw new Error(`Couldn't save: ${error.message}`);
  const view = (src: Record<string, unknown>) =>
    Object.fromEntries(Object.keys(patch).map((k) => [k, k === "settings" ? auditView(resolveSettings(src.settings as OrgSettings)) : src[k]]));
  const changes = diff(view(org as unknown as Record<string, unknown>), view({ ...(org as unknown as Record<string, unknown>), ...patch }));
  if (!Object.keys(changes).length) return;
  await logAudit({ orgId: org.id, actor: actorOf(ctx.user, ctx.membership), action: "settings.changed", targetType: "settings", targetId: area, summary, changes });
}

// ---------------------------------------------------------------------------
// Organization
// ---------------------------------------------------------------------------
export async function switchOrg(formData: FormData) {
  const id = str(formData, "org_id");
  const { orgs } = await requireMember();
  if (id && orgs.some((o) => o.org_id === id)) {
    (await cookies()).set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/" });
  }
  redirect("/leads");
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------
export async function createLeadManually(formData: FormData) {
  const { org, user } = await requireMember();
  const service = str(formData, "service_type") as ServiceType | null;
  const { lead } = await captureEnquiry(org, {
    name: str(formData, "name"),
    phone: str(formData, "phone"),
    email: str(formData, "email"),
    message: str(formData, "message"),
    serviceType: service && SERVICE_TYPES.includes(service) ? service : null,
    source: "manual",
    smsConsent: formData.get("sms_consent") === "on",
    consentText: formData.get("sms_consent") === "on" ? "Verbal consent recorded by staff" : null,
    consentSource: formData.get("sms_consent") === "on" ? `staff:${user.id}` : null,
  });
  kick();
  redirect(`/leads/${lead.id}`);
}

export async function claimLeadAction(leadId: string) {
  const { lead, user } = await requireLead(leadId);
  await claimLead(lead, user.id);
  revalidatePath(`/leads/${leadId}`);
}

export async function assignLeadAction(leadId: string, formData: FormData) {
  const { lead, user } = await requireLead(leadId);
  await assignLead(lead, str(formData, "assignee"), user.id);
  kick();
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
}

export async function changeStatusAction(leadId: string, formData: FormData) {
  const { lead, user, org, perms } = await requireLead(leadId);
  const status = str(formData, "status") as LeadStatus;
  if (!LEAD_STATUSES.includes(status)) throw new UserError("Invalid status");
  if ([status, lead.status].some((s) => s === "booked" || s === "lost")) assertCan(perms, "closeLeads");
  await changeStatus(org, lead, status, user.id, {
    lostReason: str(formData, "lost_reason"),
    quoteAmount: num(formData, "quote_amount"),
    jobValue: num(formData, "job_value"),
  });
  revalidatePath(`/leads/${leadId}`);
}

export async function logAttemptAction(leadId: string, formData: FormData) {
  const { lead, user } = await requireLead(leadId);
  const outcome = str(formData, "outcome") as "reached" | "voicemail" | "no_answer";
  if (!["reached", "voicemail", "no_answer"].includes(outcome)) throw new UserError("Invalid outcome");
  await logContactAttempt(lead, user.id, outcome, str(formData, "note") ?? undefined);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
  revalidatePath("/leads");
}

/** Tapped "Call": remember it so the lead page can ask how it went. */
export async function startCallAction(leadId: string) {
  const { lead, user } = await requireLead(leadId);
  await recordCallStarted(lead, user.id);
  revalidatePath(`/leads/${leadId}`);
}

export async function addNoteAction(leadId: string, formData: FormData) {
  const { lead, user } = await requireLead(leadId);
  const note = str(formData, "note");
  if (note) await addNote(lead, user.id, note);
  revalidatePath(`/leads/${leadId}`);
}

export async function sendSmsAction(leadId: string, formData: FormData) {
  const { lead, user, org } = await requireLead(leadId);
  const body = str(formData, "body");
  if (!body) return;
  await sendManualSms(org, lead, user.id, body);
  revalidatePath(`/leads/${leadId}`);
}

export async function setAutomationAction(leadId: string, state: "active" | "paused") {
  const { lead, user } = await requireLead(leadId);
  await setAutomation(lead, state, user.id);
  revalidatePath(`/leads/${leadId}`);
}

export async function updateLeadDetails(leadId: string, formData: FormData) {
  const { lead, user } = await requireLead(leadId);
  const service = str(formData, "service_type") as ServiceType | null;
  const patch = {
    name: str(formData, "name"),
    phone: normalizePhone(str(formData, "phone")) ?? lead.phone,
    email: str(formData, "email")?.toLowerCase() ?? null,
    address: str(formData, "address"),
    service_type: service && SERVICE_TYPES.includes(service) ? service : lead.service_type,
    urgency: formData.get("urgency") === "emergency" ? "emergency" : "normal",
  };
  await adminDb().from("leads").update(patch).eq("id", lead.id);
  await logEvent(lead, "details_updated", {}, "user", user.id);
  revalidatePath(`/leads/${leadId}`);
}

/** Permanent deletion (data-deletion requests). Owners/admins, or staff if the business allows it. */
export async function deleteLeadAction(leadId: string) {
  const { lead, org, user, membership } = await requireLead(leadId, { can: "deleteLeads" });
  await adminDb().from("leads").delete().eq("id", lead.id);
  // The lead's own history goes with it, so keep a short record of what was deleted (no contact details).
  await logAudit({
    orgId: org.id,
    actor: actorOf(user, membership),
    action: "lead.deleted",
    targetType: "lead",
    targetId: lead.id,
    summary: `Deleted the lead ${lead.name ? `"${lead.name}"` : "with no name"} (${lead.source.replace(/_/g, " ")}, ${lead.status.replace(/_/g, " ")}, received ${lead.created_at.slice(0, 10)})`,
  });
  redirect("/leads");
}

// ---------------------------------------------------------------------------
// Reliability
// ---------------------------------------------------------------------------
export async function toggleEmergencyStop() {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  await auditedOrgUpdate(ctx, "the emergency stop", { automation_paused: !org.automation_paused }, org.automation_paused ? "Turned off the emergency stop: automation resumed" : "Turned on the emergency stop: all automatic customer messages held");
  revalidatePath("/", "layout");
}

export async function retryJob(jobId: string) {
  const { org } = await requireMember();
  await adminDb()
    .from("jobs")
    .update({ status: "pending", run_at: new Date().toISOString(), attempts: 0, last_error: null })
    .eq("id", jobId)
    .eq("org_id", org.id)
    .eq("status", "failed");
  kick();
  revalidatePath("/activity");
}

export async function resolveAlert(alertId: number) {
  const { org } = await requireMember();
  await adminDb().from("alerts").update({ resolved_at: new Date().toISOString() }).eq("id", alertId).eq("org_id", org.id);
  revalidatePath("/activity");
}

export async function runQueueNow() {
  await requireMember();
  await runDueJobs();
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
const DAYS: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function parseWindows(input: string | null): Window[] {
  if (!input) return [];
  return input
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^(\d{1,2}):?(\d{2})\s*-\s*(\d{1,2}):?(\d{2})$/);
      if (!m) throw new UserError(`Couldn't read hours "${s}". Use 08:00-17:00.`);
      const pad = (h: string) => h.padStart(2, "0");
      return [`${pad(m[1])}:${m[2]}`, `${pad(m[3])}:${m[4]}`] as Window;
    });
}

export async function saveBusinessSettings(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  const current = resolveSettings(org.settings);
  const businessHours = { ...current.businessHours };
  for (const d of DAYS) businessHours[d] = parseWindows(str(formData, `hours_${d}`));
  // An invalid time zone or quiet-hours value would break every date on screen and every job,
  // so reject it here instead of saving it.
  const timezone = str(formData, "timezone") ?? org.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    throw new UserError(`"${timezone}" isn't a time zone we recognise.`);
  }
  const hhmm = (k: string, fallback: string) => {
    const v = str(formData, k) ?? fallback;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new UserError(`Quiet hours must be a time like 20:00 (got "${v}").`);
    return v;
  };
  const settings: Partial<OrgSettings> = {
    ...org.settings,
    businessHours,
    quietHours: { start: hhmm("quiet_start", "20:00"), end: hhmm("quiet_end", "08:00") },
    noSundayFollowups: formData.get("no_sunday") === "on",
    slaMinutes: num(formData, "sla_minutes") ?? current.slaMinutes,
    escalationMinutes: num(formData, "escalation_minutes") ?? current.escalationMinutes,
    maxFollowupSmsPerDay: num(formData, "max_sms_day") ?? current.maxFollowupSmsPerDay,
    assignment: { mode: str(formData, "assignment_mode") === "balanced" ? "balanced" : "off" },
  };
  await auditedOrgUpdate(ctx, "business details, hours and response rules", {
      name: str(formData, "name") ?? org.name,
      timezone,
      office_phone: normalizePhone(str(formData, "office_phone")),
      sms_number: normalizePhone(str(formData, "sms_number")),
      email_from: str(formData, "email_from"),
      settings,
    });
  revalidatePath("/settings");
}

export async function saveTemplates(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  const current = resolveSettings(org.settings);
  const templates: Record<string, string> = {};
  for (const key of Object.keys(current.templates)) {
    const v = formData.get(`tpl_${key}`);
    if (typeof v === "string" && v.trim() && v.trim() !== current.templates[key]) templates[key] = v.trim();
  }
  await auditedOrgUpdate(ctx, "message templates", { settings: { ...org.settings, templates: { ...(org.settings.templates ?? {}), ...templates } } });
  revalidatePath("/settings");
}

export async function saveMember(userId: string, formData: FormData) {
  const { org, user, membership } = await requireMember();
  const isAdmin = membership.role !== "staff";
  if (!isAdmin && userId !== user.id) throw new UserError("You can only edit your own alert settings.");
  const patch: Record<string, unknown> = {
    full_name: str(formData, "full_name"),
    phone: normalizePhone(str(formData, "phone")),
    notify_sms: formData.get("notify_sms") === "on",
    notify_email: formData.get("notify_email") === "on",
    on_call: formData.get("on_call") === "on",
    in_rotation: formData.get("in_rotation") === "on",
  };
  if (isAdmin && str(formData, "role") && userId !== user.id) patch.role = str(formData, "role");
  const { data: before } = await adminDb().from("memberships").select("*").eq("org_id", org.id).eq("user_id", userId).maybeSingle();
  await adminDb().from("memberships").update(patch).eq("org_id", org.id).eq("user_id", userId);
  if (before) {
    const changes = diff(Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]])), patch);
    if (Object.keys(changes).length) {
      const who = before.full_name || before.email || "a teammate";
      await logAudit({
        orgId: org.id,
        actor: actorOf(user, membership),
        action: "team.updated",
        targetType: "member",
        targetId: userId,
        summary: userId === user.id ? "Changed their own alert settings" : `Changed ${who}'s settings`,
        changes,
      });
    }
  }
  revalidatePath("/settings");
}

export async function inviteMember(formData: FormData) {
  const { org, user: me, membership } = await requireMember({ admin: true });
  const email = str(formData, "email")?.toLowerCase();
  if (!email) return;
  const role = str(formData, "role") === "admin" ? "admin" : "staff";
  const admin = adminDb();
  // Reuse an existing account (e.g. agency staff on several clients) or send an invite.
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  let userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id;
  if (!userId) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${process.env.PUBLIC_BASE_URL ?? ""}/auth/callback`,
    });
    if (error) throw new Error(error.message);
    userId = data.user.id;
  }
  await admin
    .from("memberships")
    .upsert({ org_id: org.id, user_id: userId, role, email, full_name: str(formData, "full_name") }, { onConflict: "org_id,user_id" });
  await logAudit({
    orgId: org.id,
    actor: actorOf(me, membership),
    action: "team.invited",
    targetType: "member",
    targetId: userId,
    summary: `Added ${email} as ${role === "admin" ? "an admin" : "staff"}`,
    changes: { role: [null, role] },
  });
  revalidatePath("/settings");
}

export async function removeMember(userId: string) {
  const { org, user, membership } = await requireMember({ admin: true });
  if (userId === user.id) throw new UserError("You can't remove yourself.");
  const { data: gone } = await adminDb().from("memberships").select("full_name, email, role").eq("org_id", org.id).eq("user_id", userId).maybeSingle();
  await adminDb().from("memberships").delete().eq("org_id", org.id).eq("user_id", userId);
  if (gone) {
    await logAudit({
      orgId: org.id,
      actor: actorOf(user, membership),
      action: "team.removed",
      targetType: "member",
      targetId: userId,
      summary: `Removed ${gone.full_name || gone.email || "a teammate"} (${gone.role}) from the team`,
    });
  }
  revalidatePath("/settings");
}

// ---------------------------------------------------------------------------
// Demo tools (only when SMS_PROVIDER=simulated). Clearly labelled as simulations.
// ---------------------------------------------------------------------------
export async function simulateMissedCall(formData: FormData) {
  if (!isSimulated()) throw new UserError("Demo tools are only available in simulated mode.");
  const { org } = await requireMember();
  const from = normalizePhone(str(formData, "from")) ?? "+15125550100";
  await recordMissedCall(org, {
    callSid: `SIMCALL-${crypto.randomUUID()}`,
    from,
    to: org.sms_number ?? "+15550000000",
    dialStatus: "no-answer",
    simulated: true,
  });
  await runDueJobs();
  revalidatePath("/", "layout");
  redirect("/leads");
}

export async function simulateInboundSms(formData: FormData) {
  if (!isSimulated()) throw new UserError("Demo tools are only available in simulated mode.");
  const { org } = await requireMember();
  const from = normalizePhone(str(formData, "from")) ?? "+15125550100";
  await handleInboundSms(org, {
    from,
    to: org.sms_number ?? "+15550000000",
    body: str(formData, "body") ?? "Hi, is anyone available today?",
    sid: `SIMSMS-${crypto.randomUUID()}`,
  });
  await runDueJobs();
  revalidatePath("/", "layout");
  redirect("/leads");
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
export async function saveCustomer(customerId: string, formData: FormData) {
  const { org, user, membership } = await requireMember({ can: "editCustomers" });
  const email = str(formData, "email")?.toLowerCase() ?? null;
  const patch = {
    name: str(formData, "name"),
    phone: normalizePhone(str(formData, "phone")),
    email,
    address: str(formData, "address"),
    equipment: str(formData, "equipment"),
    notes: str(formData, "notes"),
  };
  const { data: before } = await adminDb().from("customers").select("*").eq("id", customerId).eq("org_id", org.id).maybeSingle();
  const { error } = await adminDb().from("customers").update(patch).eq("id", customerId).eq("org_id", org.id);
  if (error) throw new Error(`Could not save customer: ${error.message}`);
  if (before) {
    const changes = diff(Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]])), patch);
    if (Object.keys(changes).length) {
      await logAudit({
        orgId: org.id,
        actor: actorOf(user, membership),
        action: "customer.updated",
        targetType: "customer",
        targetId: customerId,
        summary: `Edited the customer record for ${patch.name || before.name || "a customer"}`,
        changes,
      });
    }
  }
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
}

// ---------------------------------------------------------------------------
// Follow-up tasks
// ---------------------------------------------------------------------------
/** For staff limited to their own leads: may they see this lead? */
async function leadVisible(ctx: { org: { id: string }; user: { id: string }; perms: Perms }, leadId: string) {
  const { data } = await adminDb().from("leads").select("assigned_to").eq("id", leadId).eq("org_id", ctx.org.id).maybeSingle();
  return !!data && canSeeLead(ctx.perms, ctx.user.id, data);
}

async function requireTask(taskId: string) {
  const ctx = await requireMember();
  const { data } = await adminDb().from("tasks").select("*").eq("id", taskId).eq("org_id", ctx.org.id).maybeSingle();
  if (!data) throw new UserError("Follow-up not found");
  if (!ctx.perms.allLeads && data.assigned_to !== ctx.user.id && !(await leadVisible(ctx, data.lead_id))) throw new UserError("Follow-up not found");
  return { ...ctx, task: data as Task };
}

export async function addTaskAction(leadId: string, formData: FormData) {
  const { lead, user, org } = await requireLead(leadId);
  const kind = str(formData, "kind") as TaskKind | null;
  const dueAt = zonedInputToDate(str(formData, "due"), org.timezone);
  if (!dueAt) throw new UserError("Pick when the follow-up is due.");
  await createTask(
    lead,
    { kind: kind && TASK_KINDS.includes(kind) ? kind : "call_back", dueAt, note: str(formData, "note"), assignedTo: str(formData, "assignee") },
    user.id,
  );
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
  revalidatePath("/leads");
}

export async function completeTaskAction(taskId: string) {
  const { task, user } = await requireTask(taskId);
  await completeTask(task, user.id);
  revalidatePath(`/leads/${task.lead_id}`);
  revalidatePath("/tasks");
  revalidatePath("/leads");
}

export async function rescheduleTaskAction(taskId: string, formData: FormData) {
  const { task, user, org } = await requireTask(taskId);
  const dueAt = zonedInputToDate(str(formData, "due"), org.timezone);
  if (!dueAt) throw new UserError("Pick a new time.");
  await rescheduleTask(task, dueAt, user.id);
  revalidatePath(`/leads/${task.lead_id}`);
  revalidatePath("/tasks");
  revalidatePath("/leads");
}

// ---------------------------------------------------------------------------
// Appointments
// ---------------------------------------------------------------------------
async function requireAppt(apptId: string) {
  const ctx = await requireMember();
  const { data } = await adminDb().from("appointments").select("*").eq("id", apptId).eq("org_id", ctx.org.id).maybeSingle();
  if (!data) throw new UserError("Visit not found");
  if (!ctx.perms.allLeads && data.technician_id !== ctx.user.id && !(await leadVisible(ctx, data.lead_id))) throw new UserError("Visit not found");
  return { ...ctx, appt: data as Appointment };
}

/** "2026-12-04" + "08:00" in the business time zone. */
function visitWindow(formData: FormData, tz: string) {
  const date = str(formData, "date");
  let start = str(formData, "start");
  let end = str(formData, "end");
  const win = str(formData, "window");
  if (win && /^\d\d:\d\d-\d\d:\d\d$/.test(win)) [start, end] = win.split("-");
  if (!date || !/^\d{4}-\d\d-\d\d$/.test(date) || !start || !end) throw new UserError("Pick a day and an arrival window.");
  const startsAt = zonedInputToDate(`${date}T${start}`, tz);
  const endsAt = zonedInputToDate(`${date}T${end}`, tz);
  if (!startsAt || !endsAt) throw new UserError("Pick a day and an arrival window.");
  return { startsAt, endsAt };
}

const revalidateVisits = (leadId: string) => {
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/schedule");
  revalidatePath("/leads");
};

export async function addAppointmentAction(leadId: string, formData: FormData) {
  const { lead, user, org } = await requireLead(leadId);
  const kind = str(formData, "kind") as ApptKind | null;
  const { startsAt, endsAt } = visitWindow(formData, org.timezone);
  await scheduleAppointment(
    lead,
    {
      kind: kind && APPT_KINDS.includes(kind) ? kind : "service",
      startsAt,
      endsAt,
      technicianId: str(formData, "tech"),
      note: str(formData, "note"),
      notifyCustomer: formData.get("notify") === "on",
    },
    user.id,
  );
  kick();
  revalidateVisits(leadId);
}

export async function moveAppointmentAction(apptId: string, formData: FormData) {
  const { appt, user, org } = await requireAppt(apptId);
  const { startsAt, endsAt } = visitWindow(formData, org.timezone);
  await rescheduleAppointment(appt, startsAt, endsAt, user.id);
  kick();
  revalidateVisits(appt.lead_id);
}

export async function reassignAppointmentAction(apptId: string, formData: FormData) {
  const { appt, user } = await requireAppt(apptId);
  await reassignAppointment(appt, str(formData, "tech"), user.id);
  kick();
  revalidateVisits(appt.lead_id);
}

export async function appointmentStatusAction(apptId: string, status: string) {
  const { appt, user } = await requireAppt(apptId);
  if (status !== "completed" && status !== "cancelled" && status !== "no_show") throw new UserError("Unknown outcome");
  await setAppointmentStatus(appt, status, user.id);
  revalidateVisits(appt.lead_id);
}

// ---------------------------------------------------------------------------
// Follow-up sequences and urgent words (Settings)
// ---------------------------------------------------------------------------
const SEQUENCE_NAMES = ["newLead", "quoteSent"] as const;

/**
 * Saves both follow-up sequences. Each step's message is stored as its own template
 * (seq_<name>_<n>_sms, or seq_<name>_<n>_email_subject/_body). Steps are kept in time order.
 */
export async function saveSequences(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  const current = resolveSettings(org.settings);
  const templates: Record<string, string> = { ...(org.settings.templates ?? {}) };
  const sequences = { ...current.sequences };
  for (const name of SEQUENCE_NAMES) {
    const raw = str(formData, `seq_${name}`);
    if (!raw) continue;
    let parsed: { enabled?: unknown; steps?: unknown };
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new UserError("Couldn't read the follow-up steps. Reload and try again.");
    }
    const steps = (Array.isArray(parsed.steps) ? parsed.steps : [])
      .slice(0, 6)
      .map((s: { afterHours?: unknown; channel?: unknown; text?: unknown; subject?: unknown }) => ({
        afterHours: Math.round(Number(s.afterHours)),
        channel: s.channel === "email" ? ("email" as const) : ("sms" as const),
        text: typeof s.text === "string" ? s.text.trim() : "",
        subject: typeof s.subject === "string" ? s.subject.trim() : "",
      }))
      .filter((s) => Number.isFinite(s.afterHours))
      .sort((a, b) => a.afterHours - b.afterHours);
    for (const s of steps) {
      if (s.afterHours < 1 || s.afterHours > 2160) throw new UserError("Each step must wait between 1 hour and 90 days.");
      if (!s.text) throw new UserError("Every follow-up step needs a message.");
      if (s.channel === "email" && !s.subject) throw new UserError("Email steps need a subject.");
      if (s.channel === "sms" && s.text.length > 640) throw new UserError("Texts can be at most 640 characters.");
    }
    const seq: Sequence = {
      enabled: parsed.enabled === true && steps.length > 0,
      steps: steps.map((s, i) => {
        const key = `seq_${name}_${i + 1}_${s.channel}`;
        if (s.channel === "sms") {
          templates[key] = /\bstop\b/i.test(s.text) ? s.text : `${s.text} Reply STOP to opt out.`;
        } else {
          templates[`${key}_subject`] = s.subject.slice(0, 200);
          templates[`${key}_body`] = s.text.slice(0, 5000);
        }
        return { afterHours: s.afterHours, channel: s.channel, template: key };
      }),
    };
    sequences[name] = seq;
  }
  const days = (k: string, fallback: number, max: number) => {
    const n = num(formData, k);
    return n == null ? fallback : Math.min(max, Math.max(1, Math.round(n)));
  };
  const quotes = {
    validDays: days("quote_valid_days", current.quotes.validDays, 365),
    nudgeDays: days("quote_nudge_days", current.quotes.nudgeDays, 60),
  };
  await auditedOrgUpdate(ctx, "follow-ups", { settings: { ...org.settings, templates, sequences, quotes } });
  revalidatePath("/quotes");
  revalidatePath("/settings");
}

export async function saveUrgentWords(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  let words: unknown;
  try {
    words = JSON.parse(str(formData, "keywords") ?? "[]");
  } catch {
    throw new UserError("Couldn't read the word list. Reload and try again.");
  }
  const list = cleanKeywords(Array.isArray(words) ? words.filter((w): w is string => typeof w === "string") : []);
  await auditedOrgUpdate(ctx, "urgent words", { settings: { ...org.settings, emergencyKeywords: list } });
  revalidatePath("/settings");
}

export async function simulateInboundEmail(formData: FormData) {
  if (!isSimulated()) throw new UserError("Demo tools are only available in simulated mode.");
  const { org } = await requireMember();
  const from = str(formData, "from") ?? "Dana Whitfield <dana@example.com>";
  const body = str(formData, "body") ?? "Hi, is anyone available today?";
  const { lead } = await handleInboundEmail(org, {
    from,
    subject: str(formData, "subject") ?? "Re: We've received your request",
    text: `${body}\n\nOn Mon, Dec 1, 2026 at 9:00 AM ${org.name} wrote:\n> Thanks for contacting us.`,
    messageId: `SIMEMAIL-${crypto.randomUUID()}`,
  });
  await runDueJobs();
  revalidatePath("/", "layout");
  redirect(lead ? `/leads/${lead.id}` : "/leads");
}

/** What staff may do (Settings → Team). Owners and admins always can do everything. */
export async function saveStaffPermissions(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const staff = Object.fromEntries(PERMISSIONS.map((p) => [p.key, formData.get(`perm_${p.key}`) === "on"])) as Perms;
  await auditedOrgUpdate(ctx, "what staff can do", { settings: { ...ctx.org.settings, staff } });
  revalidatePath("/", "layout");
}

/** Saves the on-call schedule and the escalation ladder (Settings → On call & escalation). */
export async function saveEscalation(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  const current = resolveSettings(org.settings);
  const { data: members } = await adminDb().from("memberships").select("user_id").eq("org_id", org.id);
  const ids = new Set((members ?? []).map((m) => m.user_id as string));
  const read = (k: string) => {
    try {
      return JSON.parse(str(formData, k) ?? "null");
    } catch {
      throw new UserError("Couldn't read the form. Reload and try again.");
    }
  };

  const oc = read("on_call") as { useSchedule?: unknown; days?: Record<string, unknown> } | null;
  const days = { ...current.onCall.days };
  for (const d of DAYS) {
    const v = oc?.days?.[d];
    days[d] = typeof v === "string" && ids.has(v) ? v : null;
  }
  const onCall = { useSchedule: oc?.useSchedule === true, days };

  const esc = read("escalation") as { steps?: unknown; replies?: { enabled?: unknown; minutes?: unknown } } | null;
  const valid = (to: unknown): to is EscalationStep["to"] =>
    typeof to === "string" && (["assignee", "team", "on_call", "admins"].includes(to) || (to.startsWith("person:") && ids.has(to.slice(7))));
  const steps: EscalationStep[] = (Array.isArray(esc?.steps) ? esc.steps : [])
    .slice(0, 4)
    .map((s: { afterMinutes?: unknown; to?: unknown }, i: number) => ({ afterMinutes: i === 0 ? 0 : Math.round(Number(s.afterMinutes)), to: s.to }))
    .filter((s): s is EscalationStep => Number.isFinite(s.afterMinutes) && s.afterMinutes >= 0 && s.afterMinutes <= 1440 && valid(s.to));
  if (!steps.length) throw new UserError("Keep at least the first step, so somebody hears about a missed lead.");
  steps.sort((a, b) => a.afterMinutes - b.afterMinutes);
  const minutes = Math.round(Number(esc?.replies?.minutes));
  const escalation = {
    steps,
    replies: { enabled: esc?.replies?.enabled === true, minutes: Number.isFinite(minutes) ? Math.min(720, Math.max(5, minutes)) : 30 },
  };
  await auditedOrgUpdate(ctx, "on call & escalation", { settings: { ...org.settings, onCall, escalation } });
  revalidatePath("/settings");
}

// ---------------------------------------------------------------------------
// Quotes (Module 5)
// ---------------------------------------------------------------------------
async function requireQuote(leadId: string, quoteId: string) {
  const ctx = await requireLead(leadId);
  const { data } = await adminDb().from("quotes").select("*").eq("id", quoteId).eq("lead_id", ctx.lead.id).maybeSingle();
  if (!data) throw new UserError("That quote no longer exists.");
  return { ...ctx, quote: data as Quote };
}

function revalidateQuotes(leadId: string) {
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/quotes");
  revalidatePath("/leads");
}

/** New quote or edited draft. The submit button decides: intent=send marks it sent, intent=draft keeps it. */
export async function saveQuoteAction(leadId: string, formData: FormData) {
  const { lead, user, org } = await requireLead(leadId);
  const options: QuoteOption[] = [0, 1, 2].map((i) => ({
    label: str(formData, `opt_label_${i}`) ?? "",
    amount: num(formData, `opt_amount_${i}`),
    note: str(formData, `opt_note_${i}`),
  }));
  await saveQuote(org, lead, user.id, {
    quoteId: str(formData, "quote_id"),
    title: str(formData, "title") ?? "",
    options,
    send: str(formData, "intent") === "send",
    validDays: num(formData, "valid_days"),
  });
  kick();
  revalidateQuotes(leadId);
}

export async function sendQuoteAction(leadId: string, quoteId: string, formData: FormData) {
  const { lead, user, org, quote } = await requireQuote(leadId, quoteId);
  await sendQuote(org, lead, quote, user.id, num(formData, "valid_days"));
  kick();
  revalidateQuotes(leadId);
}

export async function acceptQuoteAction(leadId: string, quoteId: string, formData: FormData) {
  const { lead, user, org, quote, perms } = await requireQuote(leadId, quoteId);
  assertCan(perms, "closeLeads");
  const option = Number(str(formData, "option") ?? (quote.options.length === 1 ? "0" : ""));
  if (!Number.isInteger(option)) throw new UserError("Pick the option they chose.");
  await acceptQuote(org, lead, quote, option, user.id);
  kick();
  revalidateQuotes(leadId);
}

export async function declineQuoteAction(leadId: string, quoteId: string, formData: FormData) {
  const { lead, user, org, quote, perms } = await requireQuote(leadId, quoteId);
  assertCan(perms, "closeLeads");
  const r = str(formData, "reason") as DeclineReason | null;
  const reason: DeclineReason = r && (DECLINE_REASONS as readonly string[]).includes(r) ? r : "other";
  await declineQuote(org, lead, quote, reason, formData.get("mark_lost") === "on", user.id);
  kick();
  revalidateQuotes(leadId);
}

export async function deleteQuoteAction(leadId: string, quoteId: string) {
  const { lead, user, quote } = await requireQuote(leadId, quoteId);
  await deleteDraftQuote(lead, quote, user.id);
  revalidateQuotes(leadId);
}

// ---------------------------------------------------------------------------
// Reports (Module 6)
// ---------------------------------------------------------------------------
/** What the business pays for ENQOR per month (ROI card). Empty clears it. */
export async function saveRoiCostAction(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  const n = num(formData, "monthly_cost");
  const monthlyCost = n == null ? null : Math.min(1_000_000, Math.max(0, Math.round(n * 100) / 100));
  await auditedOrgUpdate(ctx, "what you pay for ENQOR", { settings: { ...org.settings, roi: { monthlyCost } } });
  revalidatePath("/reports");
}

export async function setWeeklySummaryAction(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const { org } = ctx;
  await auditedOrgUpdate(ctx, "the weekly email", { settings: { ...org.settings, weeklySummary: { enabled: str(formData, "enabled") === "on" } } });
  revalidatePath("/reports");
}

/** Sends this week's summary so far (last 7 days) to the person who asked. */
export async function previewWeeklySummaryAction() {
  const { org, user } = await requireMember({ admin: true });
  if (!user.email) throw new UserError("Your account has no email address.");
  const now = new Date();
  const stats = await weekStats(org, new Date(now.getTime() - 7 * 86_400_000), now, now);
  const mail = renderWeeklySummary(org, stats);
  await deliverSummary(org, user.email, { subject: `Preview: ${mail.subject}`, text: mail.text });
  revalidatePath("/reports");
}
