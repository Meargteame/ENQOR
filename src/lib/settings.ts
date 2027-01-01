import type { PlanId } from "@/lib/offer";
import { planIdOf, settingsHas, type Feature } from "@/lib/plan-gates";
/**
 * Per-client configuration. Stored as JSON on organizations.settings and
 * merged over these defaults, so a new client works with zero setup and
 * every value can be changed without code.
 */

export type Day = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";
export type Window = [string, string]; // ["08:00", "17:00"] local time

export interface SequenceStep {
  /** Hours after the trigger (new lead created, or quote marked sent). */
  afterHours: number;
  channel: "sms" | "email";
  template: string;
}

/** Who an escalation step tells. */
export type EscalationTarget = "assignee" | "team" | "on_call" | "admins" | `person:${string}`;

export interface EscalationStep {
  /** Minutes after the response target is missed (step 1 is usually 0: right at the target). */
  afterMinutes: number;
  to: EscalationTarget;
}

export interface Sequence {
  enabled: boolean;
  steps: SequenceStep[];
}

export interface StaffPermissions {
  /** See every lead. Off: only leads assigned to them, plus new leads nobody has taken yet. */
  allLeads: boolean;
  /** Open Reports and see money totals (booked value, value won, value waiting). */
  reports: boolean;
  /** Mark leads booked or lost, and record a customer's yes or no on a quote. */
  closeLeads: boolean;
  /** Edit customer records (name, phone, email, address, notes). */
  editCustomers: boolean;
  /** Delete leads for good. */
  deleteLeads: boolean;
}

/** Customers pick a visit time by text or on the booking page, from windows the business set aside. */
export interface BookingSettings {
  /** By text. */
  enabled: boolean;
  /** On the hosted booking page. */
  online: boolean;
  days: Day[];
  /** Arrival windows offered on those days, local time. */
  windows: Window[];
  /** Visits allowed in one window, counting the ones the team put on the schedule. */
  perWindow: number;
  /** Nothing is offered sooner than this many hours from now. */
  noticeHours: number;
  daysAhead: number;
  /** The business's own line about price, e.g. "The visit is $89". */
  feeNote: string | null;
  /** Dates nobody can book, "2026-12-25". */
  daysOff: string[];
}

export interface PlanSettings {
  remind: boolean;
  /** How long before the due date the reminder goes. */
  leadDays: number;
}

/** One message asking for a review after a finished visit. Everyone is asked, never only the happy ones. */
export interface ReviewSettings {
  enabled: boolean;
  /** The business's own review page (Google gives each business a short link). */
  url: string | null;
  delayHours: number;
}

/**
 * An AI assistant talks to callers nobody picked up for. It costs money per call, so only the people
 * running ENQOR can switch it on (operator console), and it also needs a key on the server.
 */
export interface AiAnsweringSettings {
  enabled: boolean;
  /** Calls it may take in a calendar month. After that, callers get the usual message and voicemail. */
  monthlyCalls: number;
  /** What it may tell callers about the business, in the business's words: area served, prices, services. */
  facts: string | null;
}

/** When a missed caller writes back, ENQOR asks what's wrong, the address and the name, one at a time. */
export interface IntakeSettings {
  enabled: boolean;
}

/** About the company, asked at sign-up. The carriers ask for the same details before they allow texting. */
export interface CompanyProfile {
  trade?: string | null;
  teamSize?: string | null;
  website?: string | null;
  address?: string | null;
}

/** How far the owner has got with setting the business up. Missing on businesses made before this existed. */
export interface SetupState {
  step: "hours" | "phones" | "team" | "try" | "done";
  /** They chose "Finish later", so ENQOR opens normally. */
  later?: boolean;
  /** They put the "Finish setup" list away. */
  hideList?: boolean;
}

export interface OrgSettings {
  /** The paid plan, set by the people running ENQOR. Missing = no plan set, every feature on (src/lib/plan-gates.ts). */
  plan?: PlanId;
  profile?: CompanyProfile;
  setup?: SetupState;
  businessHours: Record<Day, Window[]>;
  /** No automated customer messages inside this window (local time). */
  quietHours: { start: string; end: string };
  /** No follow-up (non-reply) messages on Sundays. */
  noSundayFollowups: boolean;
  /** Minutes (business hours) before an uncontacted lead triggers an alert. */
  slaMinutes: number;
  /** Legacy: minutes before the owner escalation. Superseded by `escalation.steps`. */
  escalationMinutes: number;
  /**
   * Who is told when a lead isn't contacted in time, step by step. The same ladder runs when a
   * customer replies and nobody answers within `replies.minutes` (if enabled).
   */
  escalation: { steps: EscalationStep[]; replies: { enabled: boolean; minutes: number } };
  /**
   * Who's on call. With a schedule, each day's person covers from midday that day to midday the next
   * (so Monday's person has Monday evening and the early hours of Tuesday). Without one, the
   * per-person "on call" switch decides.
   */
  onCall: { useSchedule: boolean; days: Record<Day, string | null> };
  /** Max automated follow-up SMS per lead per rolling 24h (replies to inbound excluded). */
  maxFollowupSmsPerDay: number;
  /** Quotes: how long a sent quote stays valid, and after how many quiet days it needs a nudge. */
  quotes: { validDays: number; nudgeDays: number };
  /** Monday-morning email to owners and admins with last week's numbers. */
  weeklySummary: { enabled: boolean };
  /** What the business pays for ENQOR per month, entered by the owner (for the ROI card). Null = not set. */
  roi: { monthlyCost: number | null };
  /** What staff (not owners or admins) may do. Owners and admins can always do everything. */
  staff: StaffPermissions;
  emergencyKeywords: string[];
  /**
   * Automatic assignment of new leads. "off": nobody is assigned until someone claims or assigns.
   * "balanced": the teammate in the rotation with the fewest open leads gets it; after hours,
   * urgent leads go to an on-call teammate in the rotation when there is one.
   */
  assignment: { mode: "off" | "balanced" };
  /**
   * How calls reach ENQOR. "ring_office": customers call the ENQOR number, which rings the office first
   * (press-1 screening) and only unanswered calls become missed calls. "forwarded": the business keeps
   * its existing number and its phone company forwards unanswered/busy calls to the ENQOR number, so
   * every call that arrives is already missed and is texted back straight away (R-2).
   */
  calls: {
    mode: "ring_office" | "forwarded";
    /** After a missed call, invite the caller to leave a voicemail, recorded and transcribed into the lead (R-3). */
    voicemail: boolean;
    /**
     * "forwarded" mode: when a customer ENQOR has texted rings the texting number back, ring a mobile
     * (press 1 to take it) before voicemail. The office can't be rung: it would forward straight back.
     */
    callbackRing?: boolean;
    /** Callers the business doesn't know press any key first, which recorded calls can't. Off by default. */
    keyCheck?: boolean;
    /** Which mobile to ring. Null = the owner's (or an admin's) mobile from Team. */
    callbackPhone?: string | null;
    /**
     * Address Twilio reads instead when ENQOR can't be reached. Must not be hosted by ENQOR (e.g. a
     * TwiML Bin in the business's Twilio account). Null = VOICE_BACKUP_URL, or no backup.
     */
    backupUrl?: string | null;
    /**
     * The business's other phone lines. Some phone systems forward a call showing one of these instead
     * of the caller's number; ENQOR must not text it, or file every caller under it as one lead.
     * (The office phone and the ENQOR number are always recognised.)
     */
    ownNumbers?: string[];
    /** Tell the people running ENQOR after this many working days without a call. 0 = never. */
    quietDays?: number;
  };
  /**
   * Whether US carriers will deliver this business's texts yet. A newly connected Twilio number stays
   * off until its A2P 10DLC registration is approved (1–3 weeks). While off, ENQOR still captures
   * missed calls and voicemails, but doesn't text callers, and staff alerts go by email instead of SMS.
   */
  texting: { live: boolean };
  booking: BookingSettings;
  intake: IntakeSettings;
  aiAnswering: AiAnsweringSettings;
  reviews: ReviewSettings;
  /** Tune-up reminders to customers on a maintenance plan. */
  plans: PlanSettings;
  templates: Record<string, string>;
  sequences: {
    newLead: Sequence;
    quoteSent: Sequence;
  };
}

const weekday: Window[] = [["08:00", "17:00"]];

export const DEFAULT_SETTINGS: OrgSettings = {
  businessHours: {
    sun: [],
    mon: weekday,
    tue: weekday,
    wed: weekday,
    thu: weekday,
    fri: weekday,
    sat: [["09:00", "13:00"]],
  },
  quietHours: { start: "20:00", end: "08:00" },
  noSundayFollowups: true,
  slaMinutes: 15,
  escalationMinutes: 30,
  escalation: {
    steps: [
      { afterMinutes: 0, to: "assignee" },
      { afterMinutes: 30, to: "admins" },
    ],
    replies: { enabled: false, minutes: 30 },
  },
  onCall: { useSchedule: false, days: { sun: null, mon: null, tue: null, wed: null, thu: null, fri: null, sat: null } },
  maxFollowupSmsPerDay: 1,
  quotes: { validDays: 30, nudgeDays: 3 },
  weeklySummary: { enabled: true },
  roi: { monthlyCost: null },
  staff: { allLeads: true, reports: true, closeLeads: true, editCustomers: true, deleteLeads: false },
  assignment: { mode: "off" },
  calls: { mode: "ring_office", voicemail: true, callbackRing: true, keyCheck: false, callbackPhone: null, backupUrl: null, ownNumbers: [], quietDays: 3 },
  texting: { live: true },
  booking: {
    enabled: false,
    online: false,
    days: ["mon", "tue", "wed", "thu", "fri"],
    windows: [["08:00", "10:00"], ["10:00", "12:00"], ["12:00", "14:00"], ["14:00", "16:00"]],
    perWindow: 1,
    noticeHours: 3,
    daysAhead: 7,
    feeNote: null,
    daysOff: [],
  },
  intake: { enabled: false },
  reviews: { enabled: false, url: null, delayHours: 3 },
  plans: { remind: false, leadDays: 14 },
  aiAnswering: { enabled: false, monthlyCalls: 100, facts: null },
  emergencyKeywords: ["no heat", "no cool", "no ac", "not cooling", "not heating", "gas smell", "smell gas", "smells like gas", "smelling gas", "smell of gas", "gas odor", "gas leak", "leaking gas", "carbon monoxide", "co alarm", "co detector", "no hot water", "emergency", "urgent", "urgently"],
  templates: {
    ack_sms_open:
      "Hi {{first_name}}, thanks for contacting {{company}}. We've got your request and someone will call you shortly. Reply STOP to opt out.",
    ack_sms_closed:
      "Hi {{first_name}}, thanks for contacting {{company}}. We're closed right now but will call you {{next_open}}. Reply STOP to opt out.",
    ack_sms_emergency:
      "Hi {{first_name}}, {{company}} here. We've flagged your request as urgent and our on-call team has been alerted. If you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility. Reply STOP to opt out.",
    ack_email_subject: "We've received your request — {{company}}",
    ack_email_body:
      "Hi {{first_name}},\n\nThanks for contacting {{company}}. We've received your request ({{service}}) and will be in touch {{when}}.\n\nIf anything changes, just reply to this email.\n\n{{company}}",
    missed_call_sms:
      "Hi, this is {{company}}. Sorry we missed your call! How can we help? Reply here or we'll call you back {{when}}. Reply STOP to opt out.",
    ai_call_sms:
      "Hi, this is {{company}}. Thanks for calling. We've got your message and we'll call you back {{when}}. Reply here to add anything. Reply STOP to opt out.",
    followup_1_sms:
      "Hi {{first_name}}, {{company}} here following up on your request. Still need help? Reply here and we'll get you booked in. Reply STOP to opt out.",
    quote_1_sms:
      "Hi {{first_name}}, {{company}} here. Any questions about the quote we sent? Happy to walk you through it. Reply STOP to opt out.",
    quote_2_email_subject: "Your quote from {{company}}",
    quote_2_email_body:
      "Hi {{first_name}},\n\nJust checking in on the quote we sent. If you have questions about what's included, timing or financing, reply to this email and we'll help.\n\n{{company}}",
    quote_3_sms:
      "Hi {{first_name}}, {{company}} here. Would you like to go ahead with the quote we sent? Reply here with any questions. Reply STOP to opt out.",
    quote_link_sms: "Hi {{first_name}}, {{company}} here. Your quote is ready. You can read it and accept it here: {{quote_link}} Reply with any questions. Reply STOP to opt out.",
    quote_link_email_subject: "Your quote from {{company}}",
    quote_link_email_body:
      "Hi {{first_name}},\n\nYour quote is ready. You can read it and accept it here:\n{{quote_link}}\n\nIf you have any questions, reply to this email.\n\n{{company}}",
    staff_new_lead:
      "New {{urgency_word}}enquiry: {{name}} ({{service}}) via {{source}}. {{phone}} {{link}}",
    staff_unanswered:
      "Not contacted yet ({{minutes}} min): {{name}} ({{service}}). {{phone}} {{link}}",
    staff_reply_unanswered: "No answer yet: {{name}} replied {{waited}} min ago: \"{{reply}}\" {{link}}",
    staff_escalation:
      "ESCALATION: {{name}} still hasn't been contacted after {{minutes}} min. {{phone}} {{link}}",
    staff_task_due: "Follow-up due: {{task}} with {{name}}{{attempt}}. {{link}}",
    staff_assigned: "{{assigner}} assigned you {{name}} ({{service}}). {{link}}",
    staff_appointment: "New visit for you: {{visit_kind}} at {{name}}, {{visit}}. {{link}}",
    appt_confirm_sms: "Hi {{first_name}}, you're booked with {{company}}: {{visit_kind}}, {{visit}}. Reply here if anything changes. Reply STOP to opt out.",
    appt_reminder_sms: "Hi {{first_name}}, a reminder from {{company}}: we'll see you {{visit}}. Reply here if you need to change it. Reply STOP to opt out.",
    on_my_way_sms: "Hi {{first_name}}, {{technician}} from {{company}} is on the way {{eta}}. Reply here if anything changes. Reply STOP to opt out.",
    on_my_way_update_sms: "Hi {{first_name}}, an update from {{company}}: {{technician}} is on the way {{eta}}. Reply here if anything changes. Reply STOP to opt out.",
    review_sms: "Hi {{first_name}}, thanks for choosing {{company}}. How did we do? You can leave a review here: {{review_link}} Reply STOP to opt out.",
    review_email_subject: "How did we do? {{company}}",
    review_email_body:
      "Hi {{first_name}},\n\nThanks for choosing {{company}}. How did we do? You can leave a review here:\n{{review_link}}\n\nIf anything isn't right, reply to this email and we'll look into it.\n\n{{company}}",
    staff_visit_booked: "{{urgency_word}}Booked by text: {{visit_kind}} with {{name}}, {{visit}}. {{address}} {{phone}} {{link}}",
    staff_visit_moved: "{{name}} moved their visit by text. New time: {{visit}}. {{address}} {{phone}} {{link}}",
    staff_quote_accepted: "{{name}} accepted your quote online: {{quote}}, {{quote_choice}}. Call them to agree a date. {{phone}} {{link}}",
    staff_quote_declined: "{{name}} said no to your quote online: {{quote}}. Reason: {{quote_reason}}. {{phone}} {{link}}",
    staff_customer_reply: "{{urgency_word}}{{name}} replied: \"{{reply}}\" {{link}}",
    staff_intake: "{{urgency_word}}{{name}} answered by text. {{summary}} {{address}} Call them back: {{phone}} {{link}}",
    staff_missed_call: "Missed call from {{phone}}{{name_suffix}}. {{textback}} Call them back: {{link}}",
    staff_voicemail: "{{urgency_word}}Voicemail from {{phone}}{{name_suffix}} ({{seconds}}s): {{transcript}} Listen: {{link}}",
    staff_ai_call: "{{urgency_word}}The assistant took a call from {{phone}}{{name_suffix}}. {{summary}} {{address}} Lead: {{link}}",
    staff_automation_failed: "ENQOR could not send a message to {{name}}: {{error}}. {{link}}",
    staff_undelivered: "Your text to {{name}} wasn't delivered: {{error}}. Call them instead: {{phone}} {{link}}",
    staff_opted_out: "{{urgency_word}}{{name}} asked not to be texted: \"{{reply}}\" Call them instead. {{link}}",
  },
  sequences: {
    newLead: {
      enabled: true,
      steps: [{ afterHours: 24, channel: "sms", template: "followup_1_sms" }],
    },
    quoteSent: {
      enabled: true,
      steps: [
        { afterHours: 24, channel: "sms", template: "quote_1_sms" },
        { afterHours: 72, channel: "email", template: "quote_2_email" },
        { afterHours: 168, channel: "sms", template: "quote_3_sms" },
      ],
    },
  },
};

export function resolveSettings(stored: Partial<OrgSettings> | null | undefined): OrgSettings {
  return withinPlan(mergeSettings(stored));
}

/**
 * What the plan doesn't include is off, whatever is stored, so every reader (pages, the job runner, the
 * webhooks) sees the same thing. The stored choices are kept, and come back when the plan moves up.
 */
function withinPlan(s: OrgSettings): OrgSettings {
  if (!planIdOf(s)) return s;
  const has = (f: Feature) => settingsHas(s, f);
  return {
    ...s,
    sequences: has("followups") ? s.sequences : { newLead: { ...s.sequences.newLead, enabled: false }, quoteSent: { ...s.sequences.quoteSent, enabled: false } },
    booking: has("booking") ? s.booking : { ...s.booking, enabled: false, online: false },
    reviews: has("reviews") ? s.reviews : { ...s.reviews, enabled: false },
    onCall: has("onCallSchedule") ? s.onCall : { ...s.onCall, useSchedule: false },
    plans: has("maintenancePlans") ? s.plans : { ...s.plans, remind: false },
  };
}

/** The stored choices over the defaults, before the plan switches anything off. For saving, not for deciding. */
export function mergeSettings(stored: Partial<OrgSettings> | null | undefined): OrgSettings {
  const s = stored ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    businessHours: { ...DEFAULT_SETTINGS.businessHours, ...(s.businessHours ?? {}) },
    quietHours: { ...DEFAULT_SETTINGS.quietHours, ...(s.quietHours ?? {}) },
    assignment: { ...DEFAULT_SETTINGS.assignment, ...(s.assignment ?? {}) },
    calls: {
      mode: s.calls?.mode === "forwarded" ? "forwarded" : "ring_office",
      voicemail: s.calls?.voicemail !== false,
      callbackRing: s.calls?.callbackRing !== false,
      keyCheck: s.calls?.keyCheck === true,
      callbackPhone: s.calls?.callbackPhone || null,
      backupUrl: s.calls?.backupUrl || null,
      ownNumbers: Array.isArray(s.calls?.ownNumbers) ? s.calls.ownNumbers : [],
      quietDays: s.calls?.quietDays ?? DEFAULT_SETTINGS.calls.quietDays,
    },
    texting: { live: s.texting?.live !== false },
    booking: { ...DEFAULT_SETTINGS.booking, ...(s.booking ?? {}) },
    intake: { enabled: s.intake?.enabled === true },
    reviews: { ...DEFAULT_SETTINGS.reviews, ...(s.reviews ?? {}) },
    plans: { ...DEFAULT_SETTINGS.plans, ...(s.plans ?? {}), remind: s.plans?.remind === true },
    aiAnswering: { ...DEFAULT_SETTINGS.aiAnswering, ...(s.aiAnswering ?? {}), enabled: s.aiAnswering?.enabled === true },
    quotes: { ...DEFAULT_SETTINGS.quotes, ...(s.quotes ?? {}) },
    weeklySummary: { ...DEFAULT_SETTINGS.weeklySummary, ...(s.weeklySummary ?? {}) },
    roi: { ...DEFAULT_SETTINGS.roi, ...(s.roi ?? {}) },
    staff: { ...DEFAULT_SETTINGS.staff, ...(s.staff ?? {}) },
    escalation: {
      steps:
        s.escalation?.steps?.length
          ? s.escalation.steps
          : [
              { afterMinutes: 0, to: "assignee" },
              { afterMinutes: s.escalationMinutes ?? DEFAULT_SETTINGS.escalationMinutes, to: "admins" },
            ],
      replies: { ...DEFAULT_SETTINGS.escalation.replies, ...(s.escalation?.replies ?? {}) },
    },
    onCall: {
      useSchedule: s.onCall?.useSchedule ?? false,
      days: { ...DEFAULT_SETTINGS.onCall.days, ...(s.onCall?.days ?? {}) },
    },
    templates: { ...DEFAULT_SETTINGS.templates, ...(s.templates ?? {}) },
    sequences: {
      newLead: { ...DEFAULT_SETTINGS.sequences.newLead, ...(s.sequences?.newLead ?? {}) },
      quoteSent: { ...DEFAULT_SETTINGS.sequences.quoteSent, ...(s.sequences?.quoteSent ?? {}) },
    },
  };
}
