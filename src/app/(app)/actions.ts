"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { ORG_COOKIE, requireLead, requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { baseUrlProblem, env, isProduction, isSimulated } from "@/lib/env";
import { backupUrlFor, backupUrlProblem, saveBackupToTwilio } from "@/lib/integrations/twilio-account";
import { sendEmail } from "@/lib/integrations/email";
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
  clearTextConsent,
  completeTask,
  createTask,
  declineQuote,
  deleteDraftQuote,
  eraseLead,
  handleInboundEmail,
  handleInboundSms,
  isOptedOut,
  logContactAttempt,
  logEvent,
  recordCallStarted,
  recordMissedCall,
  recordTextConsent,
  staffConsent,
  rescheduleTask,
  loadLead,
  reassignAppointment,
  saveQuote,
  sendQuote,
  rescheduleAppointment,
  scheduleAppointment,
  setAppointmentStatus,
  sendManualSms,
  setAutomation,
} from "@/lib/workflows/engine";
import { checkCanSend, deliverQuote, type SendBy } from "@/lib/workflows/quote-page";
import { runDueJobs } from "@/lib/workflows/runner";
import { DEMO_MEDIA } from "@/lib/workflows/photos";
import { blockLead, unblockNumber } from "@/lib/workflows/spam-calls";
import { sendOnMyWay } from "@/lib/workflows/on-my-way";
import { forgetPlanTexts } from "@/lib/workflows/plans";
import { requestReviewNow } from "@/lib/workflows/reviews";
import { withinRateLimit } from "@/lib/http/rate-limit";
import { actorOf, diff, logAudit } from "@/lib/audit";
import { assertCan, canSeeLead, PERMISSIONS, type Perms } from "@/lib/permissions";
import { deliverSummary, renderWeeklySummary, weekStats } from "@/lib/workflows/summary";
import { cleanEmailSender, cleanKeywords, formatUsPhone, normalizeEmail, normalizePhone, zonedInputToDate } from "@/lib/workflows/rules";
import { UserError } from "@/lib/errors";
import { isOperator } from "@/lib/ops";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
/** A typed phone number, or null when left blank. A typo is refused: saving it as "no number" would lose it silently. */
const phoneInput = (f: FormData, k: string) => {
  const typed = str(f, k);
  const phone = normalizePhone(typed);
  if (typed && !phone) throw new UserError(`"${typed}" isn't a phone number. Enter all 10 digits, with the area code.`);
  return phone;
};
const emailInput = (f: FormData, k: string) => {
  const typed = str(f, k);
  const email = normalizeEmail(typed);
  if (typed && !email) throw new UserError(`"${typed}" isn't an email address.`);
  return email;
};
/** Blank clears the sender; anything else must be "Name <address>" or an address. */
const emailSenderInput = (raw: string | null) => {
  if (!raw) return null;
  const sender = cleanEmailSender(raw);
  if (!sender) throw new UserError('The email sender should look like "Rivera Heating <hello@riverahvac.com>".');
  return sender;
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
  phoneInput(formData, "phone"); // checks only: the extension is kept from what was typed
  const service = str(formData, "service_type") as ServiceType | null;
  const { lead } = await captureEnquiry(org, {
    name: str(formData, "name"),
    phone: str(formData, "phone"),
    email: emailInput(formData, "email"),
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

/** Inbox: "thanks!" and the like need no answer. */
export async function finishConversationAction(leadId: string) {
  const { lead, user } = await requireLead(leadId);
  await logEvent(lead, "conversation_done", {}, "user", user.id);
  revalidatePath("/inbox");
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
    phone: phoneInput(formData, "phone") ?? lead.phone,
    email: emailInput(formData, "email"),
    address: str(formData, "address"),
    service_type: service && SERVICE_TYPES.includes(service) ? service : lead.service_type,
    urgency: formData.get("urgency") === "emergency" ? "emergency" : "normal",
  };
  // A yes to texts was given for the old number, not for this one.
  if (patch.phone !== lead.phone) await clearTextConsent(lead, user.id, "number_changed");
  await adminDb().from("leads").update(patch).eq("id", lead.id);
  await logEvent(lead, "details_updated", {}, "user", user.id);
  revalidatePath(`/leads/${leadId}`);
}

/** "They said texts are OK": records the customer's yes, who took it and when. */
export async function recordConsentAction(leadId: string) {
  const { lead, user } = await requireLead(leadId);
  await recordTextConsent(lead, user.id);
  revalidatePath(`/leads/${leadId}`);
}

/** Undo for a yes someone on the team recorded. A yes the customer gave on a form isn't the team's to remove. */
export async function undoConsentAction(leadId: string) {
  const { lead, user } = await requireLead(leadId);
  if (!staffConsent(lead.consent_source)) throw new UserError("The customer gave this consent themselves. If they don't want texts any more, ask them to reply STOP.");
  await clearTextConsent(lead, user.id, "undone");
  revalidatePath(`/leads/${leadId}`);
}

/** Junk caller: block the number and close their open leads as spam. */
export async function blockCallerAction(leadId: string) {
  const { org, lead, user, membership } = await requireLead(leadId, { can: "closeLeads" });
  const phone = await blockLead(org, lead, user.id);
  await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "settings.changed", targetType: "settings", targetId: "blocked", summary: `Blocked ${formatUsPhone(phone)} from a lead` });
  revalidatePath("/", "layout");
}

export async function unblockCallerAction(leadId: string) {
  const { org, lead, user, membership } = await requireLead(leadId, { can: "closeLeads" });
  if (lead.phone && (await unblockNumber(org.id, lead.phone))) {
    await logEvent(lead, "number_unblocked", {}, "user", user.id);
    await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "settings.changed", targetType: "settings", targetId: "blocked", summary: `Unblocked ${formatUsPhone(lead.phone)} from a lead` });
  }
  revalidatePath(`/leads/${leadId}`);
}

/** Permanent deletion (data-deletion requests). Owners/admins, or staff if the business allows it. */
export async function deleteLeadAction(leadId: string) {
  const { lead, org, user, membership } = await requireLead(leadId, { can: "deleteLeads" });
  const { customerErased } = await eraseLead(lead);
  // The lead's own history goes with it, so keep a short record of what was deleted (no contact details).
  await logAudit({
    orgId: org.id,
    actor: actorOf(user, membership),
    action: "lead.deleted",
    targetType: "lead",
    targetId: lead.id,
    summary: `Deleted the lead ${lead.name ? `"${lead.name}"` : "with no name"} (${lead.source.replace(/_/g, " ")}, ${lead.status.replace(/_/g, " ")}, received ${lead.created_at.slice(0, 10)})${customerErased ? " and their customer record" : ""}`,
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
      const [h1, m1, h2, m2] = [m[1], m[2], m[3], m[4]].map(Number);
      if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59 || (h2 === 24 && m2 > 0)) {
        throw new UserError(`"${s}" isn't a real time. Use 24-hour times like 08:00-17:00.`);
      }
      // "8:00-5:00" meant 8 AM to 5 PM, but saved as-is it means never open (FIX-LIST B-10).
      if (h2 * 60 + m2 <= h1 * 60 + m1) {
        throw new UserError(`"${s}" closes before it opens. Use 24-hour times: 5 PM is 17:00, so 08:00-17:00.`);
      }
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
  const officePhone = phoneInput(formData, "office_phone");
  const typedCallback = str(formData, "callback_phone");
  const callbackPhone = normalizePhone(typedCallback);
  if (typedCallback && !callbackPhone) throw new UserError(`"${typedCallback}" isn't a phone number we can ring. Enter the mobile with its area code.`);
  if (callbackPhone && (callbackPhone === officePhone || callbackPhone === normalizePhone(org.sms_number))) {
    throw new UserError("The mobile for returned calls can't be your office phone or your ENQOR number: those send the call straight back to ENQOR.");
  }
  const ownNumbers: string[] = [];
  for (const typed of (str(formData, "own_numbers") ?? "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const n = normalizePhone(typed);
    if (!n) throw new UserError(`"${typed}" isn't a phone number. List your other lines with their area codes, separated by commas.`);
    if (!ownNumbers.includes(n)) ownNumbers.push(n);
  }
  const backupUrl = str(formData, "backup_url");
  const backupWrong = backupUrl ? backupUrlProblem(backupUrl) : null;
  if (backupWrong) throw new UserError(backupWrong);
  const settings: Partial<OrgSettings> = {
    ...org.settings,
    businessHours,
    quietHours: { start: hhmm("quiet_start", "20:00"), end: hhmm("quiet_end", "08:00") },
    noSundayFollowups: formData.get("no_sunday") === "on",
    slaMinutes: num(formData, "sla_minutes") ?? current.slaMinutes,
    escalationMinutes: num(formData, "escalation_minutes") ?? current.escalationMinutes,
    maxFollowupSmsPerDay: num(formData, "max_sms_day") ?? current.maxFollowupSmsPerDay,
    assignment: { mode: str(formData, "assignment_mode") === "balanced" ? "balanced" : "off" },
    calls: {
      mode: str(formData, "call_mode") === "forwarded" ? "forwarded" : "ring_office",
      voicemail: formData.get("voicemail") === "on",
      callbackRing: formData.get("callback_ring") === "on",
      keyCheck: formData.get("key_check") === "on",
      callbackPhone,
      backupUrl,
      ownNumbers,
      quietDays: Math.min(60, Math.max(0, Math.round(num(formData, "quiet_days") ?? current.calls.quietDays ?? 0))),
    },
    texting: { live: formData.get("texting_live") === "on" },
  };
  await auditedOrgUpdate(ctx, "business details, hours and response rules", {
      name: str(formData, "name") ?? org.name,
      timezone,
      office_phone: officePhone,
      // Only the people running ENQOR assign texting numbers: the number decides which business
      // receives its calls and texts, so a business must not be able to claim one (FIX-LIST S-3).
      sms_number: isOperator(ctx.user.email) ? phoneInput(formData, "sms_number") : org.sms_number,
      // The sender address must be on a domain verified in ENQOR's email account, which only we can set
      // up, and a free-text sender could borrow another business's domain, so only operators change it (L-7).
      email_from: isOperator(ctx.user.email) ? emailSenderInput(str(formData, "email_from")) : org.email_from,
      settings,
    });
  revalidatePath("/settings");
  // Twilio keeps its own copy of the backup address. Only a change made here is sent there.
  if (backupUrl !== (current.calls.backupUrl ?? null) && isProduction() && !baseUrlProblem()) {
    try {
      await saveBackupToTwilio(org, backupUrlFor(settings));
    } catch (e) {
      console.error("backup address not sent to Twilio", e);
      throw new UserError("Your settings are saved, but Twilio didn't take the backup address. Go to Integrations → Twilio and press Reconnect.");
    }
  }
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
    phone: phoneInput(formData, "phone"),
    notify_sms: formData.get("notify_sms") === "on",
    notify_email: formData.get("notify_email") === "on",
    on_call: formData.get("on_call") === "on",
    in_rotation: formData.get("in_rotation") === "on",
  };
  const { data: before } = await adminDb().from("memberships").select("*").eq("org_id", org.id).eq("user_id", userId).maybeSingle();
  const role = str(formData, "role");
  if (isAdmin && role && userId !== user.id && before && role !== before.role) {
    if (!["owner", "admin", "staff"].includes(role)) throw new UserError("Unknown role.");
    // Only an owner can make someone an owner, or change an owner's role (FIX-LIST S-7).
    if ((role === "owner" || before.role === "owner") && membership.role !== "owner") {
      throw new UserError("Only an owner can change who owns the business.");
    }
    patch.role = role;
  }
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

/**
 * The account for an email, if one exists. Uses the auth_user_id_by_email lookup (L-7); before that
 * migration runs, falls back to listing accounts, which only sees the first 1,000.
 */
async function existingUserId(email: string): Promise<string | undefined> {
  const admin = adminDb();
  const { data, error } = await admin.rpc("auth_user_id_by_email", { p_email: email });
  if (!error) return (data as string | null) ?? undefined;
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  return list?.users.find((u) => u.email?.toLowerCase() === email)?.id;
}

const INVITES_PER_DAY = { business: 20, person: 30, address: 3 };

/**
 * Anyone can sign up, and every invitation is an email from ENQOR's own domain, so a flood of them could
 * get all of ENQOR's email marked as spam. Limited per business, per person (one person can create many
 * businesses) and per address. The people running ENQOR set up clients, so only the last one binds them.
 */
async function limitInvitations(orgId: string, by: { id: string; email?: string | null }, to: string) {
  const day = 86_400;
  if (!isOperator(by.email)) {
    const ok =
      (await withinRateLimit(`invite:org:${orgId}`, INVITES_PER_DAY.business, day)) && (await withinRateLimit(`invite:by:${by.id}`, INVITES_PER_DAY.person, day));
    if (!ok) throw new UserError("That's a lot of invitations for one day. Try again tomorrow, or contact us if you need to add a bigger team now.");
  }
  if (!(await withinRateLimit(`invite:to:${to}`, INVITES_PER_DAY.address, day))) {
    throw new UserError(`${to} has already been sent several invitations today. Ask them to check their spam folder, or try again tomorrow.`);
  }
}

export async function inviteMember(formData: FormData) {
  const { org, user: me, membership } = await requireMember({ admin: true });
  const email = str(formData, "email")?.toLowerCase();
  if (!email) return;
  const role = str(formData, "role") === "admin" ? "admin" : "staff";
  const admin = adminDb();
  if (!normalizeEmail(email)) throw new UserError("That doesn't look like an email address.");
  // Reuse an existing account (e.g. agency staff on several clients) or create one.
  //
  // We don't use Supabase's own invite email: its link can't complete the secure sign-in flow
  // /auth/callback uses, so invitees landed on "That sign-in link didn't work" (FIX-LIST G-3).
  // Instead the account is created here and we send our own email pointing at /login, where the
  // normal sign-in link works. This also keeps working when public sign-up is switched off.
  const userId = await existingUserId(email);
  const fullName = str(formData, "full_name");
  if (userId) {
    // Re-inviting someone already on the team would overwrite their role (and could demote the
    // owner, S-7), so it's refused; roles change in the team list.
    const { data: already } = await admin.from("memberships").select("user_id").eq("org_id", org.id).eq("user_id", userId).maybeSingle();
    if (already) throw new UserError(`${email} is already on the team. To change their role, use the team list in Settings.`);
  }
  await limitInvitations(org.id, me, email);
  // Someone with an existing account is asked first: they accept or decline when they next sign
  // in (FIX-LIST L-7). A new account is added directly; signing in from this email is the yes.
  let invited = false;
  if (userId) {
    const { error } = await admin
      .from("invitations")
      .upsert({ org_id: org.id, email, role, full_name: fullName, invited_by: me.id }, { onConflict: "org_id,email" });
    if (!error) invited = true;
    // Before the invitations migration runs, fall back to adding them directly.
    else console.warn("invitations table unavailable, adding member directly:", error.message);
  }
  let memberId = userId;
  if (!memberId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error(error?.message ?? "Couldn't create the account");
    memberId = data.user.id;
  }
  if (!invited) {
    await admin
      .from("memberships")
      .upsert({ org_id: org.id, user_id: memberId, role, email, full_name: fullName }, { onConflict: "org_id,user_id" });
  }
  let inviteEmailFailed = false;
  const inviter = membership.full_name || me.email || "Your team";
  // A new account has no password yet, so the page opens on the emailed link.
  const signIn = `${env.baseUrl()}/login?${invited ? "" : "mode=link&"}email=${encodeURIComponent(email)}`;
  await sendEmail({
    to: email,
    subject: invited ? `${inviter} invited you to join ${org.name} on ENQOR` : `${inviter} added you to ${org.name} on ENQOR`,
    text: [
      `Hi${fullName ? ` ${fullName.split(/\s+/)[0]}` : ""},`,
      "",
      invited
        ? `${inviter} invited you to join ${org.name} on ENQOR. Sign in to accept or decline:`
        : `${inviter} added you to ${org.name} on ENQOR, where the team sees new enquiries and missed calls and who's calling them back.`,
      ...(invited ? [] : ["", "To sign in, open this page and ask for a sign-in link. You can set a password later with \"Forgot password?\":"]),
      signIn,
      "",
      "If you weren't expecting this, you can ignore this email.",
    ].join("\n"),
  }).catch((e) => {
    console.error("invite email failed", e);
    inviteEmailFailed = true;
  });
  await logAudit({
    orgId: org.id,
    actor: actorOf(me, membership),
    action: "team.invited",
    targetType: "member",
    targetId: memberId,
    summary: invited ? `Invited ${email} as ${role === "admin" ? "an admin" : "staff"}` : `Added ${email} as ${role === "admin" ? "an admin" : "staff"}`,
    changes: { role: [null, role] },
  });
  revalidatePath("/settings");
  if (inviteEmailFailed) {
    throw new UserError(
      invited
        ? `${email} was invited, but the email didn't send. Ask them to sign in at ${env.baseUrl()}/login to accept.`
        : `${email} was added to the team, but the invite email didn't send. Ask them to sign in at ${env.baseUrl()}/login with that address.`,
    );
  }
}

/** Withdraws an invitation that hasn't been answered yet. */
export async function cancelInvitation(invitationId: string) {
  const { org, user, membership } = await requireMember({ admin: true });
  const { data: inv } = await adminDb().from("invitations").select("email").eq("id", invitationId).eq("org_id", org.id).maybeSingle();
  if (!inv) return;
  await adminDb().from("invitations").delete().eq("id", invitationId).eq("org_id", org.id);
  await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "team.removed", targetType: "member", targetId: null, summary: `Cancelled the invitation to ${inv.email}` });
  revalidatePath("/settings");
}

export async function removeMember(userId: string) {
  const { org, user, membership } = await requireMember({ admin: true });
  if (userId === user.id) throw new UserError("You can't remove yourself.");
  const { data: gone } = await adminDb().from("memberships").select("full_name, email, role").eq("org_id", org.id).eq("user_id", userId).maybeSingle();
  // Only an owner can remove an owner, and a business always keeps at least one (FIX-LIST S-7).
  if (gone?.role === "owner") {
    if (membership.role !== "owner") throw new UserError("Only an owner can remove an owner.");
    const { data: owners } = await adminDb().from("memberships").select("user_id").eq("org_id", org.id).eq("role", "owner");
    if ((owners ?? []).length <= 1) throw new UserError("A business needs at least one owner.");
  }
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
    media: formData.get("photo") === "on" ? [DEMO_MEDIA] : [],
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
  const email = emailInput(formData, "email");
  const patch = {
    name: str(formData, "name"),
    phone: phoneInput(formData, "phone"),
    email,
    address: str(formData, "address"),
    equipment: str(formData, "equipment"),
    notes: str(formData, "notes"),
  };
  const { data: before } = await adminDb().from("customers").select("*").eq("id", customerId).eq("org_id", org.id).maybeSingle();
  // A yes to marketing texts was given for the old number.
  const forget = before?.marketing_ok_at && before.phone !== patch.phone ? { marketing_ok_at: null, marketing_ok_source: null } : {};
  const { error } = await adminDb().from("customers").update({ ...patch, ...forget }).eq("id", customerId).eq("org_id", org.id);
  if (error) throw new Error(`Could not save customer: ${error.message}`);
  if (before && before.phone !== patch.phone) await forgetPlanTexts(org.id, customerId);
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

/** Records, or takes back, a customer's yes to marketing texts (win-back texts need one). */
export async function setMarketingConsent(customerId: string, formData: FormData) {
  const { org, user, membership } = await requireMember({ can: "editCustomers" });
  const db = adminDb();
  const { data: c } = await db.from("customers").select("*").eq("id", customerId).eq("org_id", org.id).maybeSingle();
  if (!c || !("marketing_ok_at" in c)) throw new UserError("Customer not found.");
  const how = str(formData, "how")?.slice(0, 200) ?? null;
  const agree = !c.marketing_ok_at;
  if (agree) {
    if (!c.phone) throw new UserError("Add their phone number first.");
    if (!how) throw new UserError("Write how they agreed, for example \"signed the service agreement, June 2025\".");
    if (await isOptedOut(org.id, c.phone)) throw new UserError("They replied STOP. Only they can turn texts back on, by texting START.");
  }
  const who = membership.full_name || user.email || "a teammate";
  const patch = agree ? { marketing_ok_at: new Date().toISOString(), marketing_ok_source: `${how} (recorded by ${who})` } : { marketing_ok_at: null, marketing_ok_source: null };
  const { error } = await db.from("customers").update(patch).eq("id", customerId).eq("org_id", org.id);
  if (error) throw new Error(`Could not save their answer: ${error.message}`);
  await logAudit({
    orgId: org.id,
    actor: actorOf(user, membership),
    action: "customer.updated",
    targetType: "customer",
    targetId: customerId,
    summary: `${agree ? "Recorded a yes to marketing texts from" : "Removed the yes to marketing texts from"} ${c.name || "a customer"}`,
    changes: { marketing_texts: [c.marketing_ok_source ?? null, patch.marketing_ok_source] },
  });
  revalidatePath(`/customers/${customerId}`);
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

/** "On my way": one text to the customer, on the day of the visit. */
export async function onMyWayAction(apptId: string, eta: number | null) {
  const { appt, user, org } = await requireAppt(apptId);
  const lead = await loadLead(appt.lead_id);
  if (!lead) throw new UserError("Visit not found");
  await sendOnMyWay(org, lead, appt, eta, user.id);
  revalidateVisits(appt.lead_id);
  revalidatePath("/inbox");
}

/** "Ask for a review" on a booked lead (work that never had a visit on the Schedule, or to ask sooner). */
export async function requestReviewAction(leadId: string) {
  const { lead, org } = await requireLead(leadId);
  await requestReviewNow(org, lead);
  kick();
  revalidatePath(`/leads/${leadId}`);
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

/** Text or email from ENQOR, or null when the team sent the quote themselves. */
const sendBy = (fd: FormData): SendBy | null => {
  const v = fd.get("via");
  return v === "sms" || v === "email" ? v : null;
};

function revalidateQuotes(leadId: string) {
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/quotes");
  revalidatePath("/leads");
}

/** New quote or edited draft. The submit button decides: intent=send marks it sent, intent=draft keeps it. */
export async function saveQuoteAction(leadId: string, formData: FormData) {
  const { lead, user, org } = await requireLead(leadId);
  const send = str(formData, "intent") === "send";
  const via = send ? sendBy(formData) : null;
  const options: QuoteOption[] = [0, 1, 2].map((i) => ({
    label: str(formData, `opt_label_${i}`) ?? "",
    amount: num(formData, `opt_amount_${i}`),
    note: str(formData, `opt_note_${i}`),
  }));
  if (via) checkCanSend(lead, options, via);
  const saved = await saveQuote(org, lead, user.id, {
    quoteId: str(formData, "quote_id"),
    title: str(formData, "title") ?? "",
    options,
    // ENQOR sends it: it counts as sent only once the message has gone. Until then it's a draft.
    send: send && !via,
    validDays: num(formData, "valid_days"),
    details: formData.has("details") ? str(formData, "details") : undefined,
  });
  try {
    if (via) await deliverQuote(org, leadId, saved.id, user.id, via, num(formData, "valid_days"));
  } finally {
    revalidateQuotes(leadId); // a failed send leaves the draft, ready to try again
  }
  kick();
}

export async function sendQuoteAction(leadId: string, quoteId: string, formData: FormData) {
  const { lead, user, org, quote } = await requireQuote(leadId, quoteId);
  const via = sendBy(formData);
  if (via) await deliverQuote(org, leadId, quote.id, user.id, via, num(formData, "valid_days"));
  else await sendQuote(org, lead, quote, user.id, num(formData, "valid_days"));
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
