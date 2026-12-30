export const LEAD_STATUSES = ["new", "contacted", "qualified", "quote_sent", "booked", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const SERVICE_TYPES = ["no_heat", "no_cool", "repair", "replacement", "maintenance", "other"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const LEAD_SOURCES = ["web_form", "missed_call", "sms", "email", "manual", "gbp", "google_lsa", "angi", "thumbtack", "yelp", "facebook", "other"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LOST_REASONS = ["price", "went_elsewhere", "no_response", "timing", "not_a_fit", "spam", "other"] as const;

export type AutomationState = "active" | "paused" | "stopped";

export interface Organization {
  id: string;
  name: string;
  timezone: string;
  office_phone: string | null;
  sms_number: string | null;
  email_from: string | null;
  public_key: string;
  automation_paused: boolean;
  settings: Partial<import("./settings").OrgSettings>;
  created_at: string;
}

export interface Membership {
  org_id: string;
  user_id: string;
  role: "owner" | "admin" | "staff";
  full_name: string | null;
  phone: string | null;
  email: string | null;
  notify_sms: boolean;
  notify_email: boolean;
  on_call: boolean;
  /** Takes a share of new leads when automatic assignment is on. */
  in_rotation: boolean;
}

/** A household / customer. Every lead (enquiry) links to one, matched by phone or email. */
export interface Customer {
  id: string;
  org_id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  equipment: string | null;
  notes: string | null;
  /** These four arrive with the customer import's migration. */
  last_service_on?: string | null;
  marketing_ok_at?: string | null;
  marketing_ok_source?: string | null;
  import_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  org_id: string;
  customer_id: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  source: LeadSource;
  service_type: ServiceType;
  urgency: "normal" | "emergency";
  message: string | null;
  status: LeadStatus;
  lost_reason: string | null;
  assigned_to: string | null;
  assigned_at: string | null;
  handed_off_at: string | null;
  automation: AutomationState;
  sms_consent: boolean;
  sms_consent_at: string | null;
  consent_text: string | null;
  consent_source: string | null;
  first_response_at: string | null;
  first_human_contact_at: string | null;
  last_inbound_at: string | null;
  quote_sent_at: string | null;
  quote_amount: number | null;
  booked_at: string | null;
  job_value: number | null;
  created_at: string;
  updated_at: string;
}

export interface Job {
  id: string;
  org_id: string;
  lead_id: string | null;
  kind: "customer_message" | "staff_notify" | "sla_check" | "crm_push";
  payload: JobPayload;
  run_at: string;
  status: "pending" | "running" | "done" | "failed" | "cancelled" | "skipped";
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  dedupe_key: string | null;
  created_at: string;
}

export interface JobPayload {
  /** customer_message */
  channel?: "sms" | "email";
  template?: string;
  /** "ack" and "missed_call" replies answer a customer who just contacted the business. */
  purpose?: "ack" | "missed_call" | "followup" | "quote_followup" | "appointment" | "review";
  sequence?: string;
  step?: number;
  /** staff_notify */
  reason?: "new_lead" | "unanswered" | "escalation" | "customer_reply" | "automation_failed" | "missed_call" | "assigned" | "task_due" | "appointment" | "reply_unanswered" | "opted_out" | "voicemail" | "undelivered" | "visit_booked" | "visit_moved" | "ai_call" | "intake" | "quote_accepted" | "quote_declined";
  /** task_due: which task, and the due time this reminder was scheduled for (a reschedule makes it stale). */
  taskId?: string;
  dueAt?: string;
  /** appointment: which visit, and the start time this message was scheduled for (a reschedule makes it stale). */
  appointmentId?: string;
  startsAt?: string;
  /** Who assigned the lead (for the "assigned" alert). */
  assigner?: string;
  /** sla_check: step of the escalation ladder, which ladder, and (replies) when the customer wrote. */
  level?: number;
  chain?: "new" | "reply";
  /** sla_check: a restarted ladder (e.g. "urgent" after an urgent reply) gets its own dedupe keys. */
  run?: string;
  since?: string;
  /** staff_notify: who to tell (an escalation step target). */
  to?: string;
  /** quote_followup: the quote this nudge is about (stops once it's accepted, declined, expired or answered). Also the quote a customer answered online. */
  quoteId?: string;
  /** Waits while the AI assistant is on this call, then goes out only if it still makes sense. */
  assistantCall?: string;
  /** A stopped call someone made a lead by hand: nobody was texted. */
  noText?: boolean;
  /** staff_notify "voicemail" and "ai_call": the call this is about. */
  callSid?: string;
  /** staff_notify "undelivered": the Twilio id of the text that didn't arrive. */
  messageSid?: string;
  /** crm_push: which connected CRM to create the lead in. */
  provider?: "housecallpro" | "jobber";
}

export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  quote_sent: "Quote sent",
  booked: "Booked",
  lost: "Lost",
};

export const SERVICE_LABEL: Record<ServiceType, string> = {
  no_heat: "No heat",
  no_cool: "No cooling",
  repair: "Repair",
  replacement: "Replacement quote",
  maintenance: "Maintenance / tune-up",
  other: "Other",
};

export const SOURCE_LABEL: Record<LeadSource, string> = {
  web_form: "Website form",
  missed_call: "Missed call",
  sms: "Text message",
  email: "Email",
  manual: "Added manually",
  gbp: "Google Business",
  google_lsa: "Google Local Services",
  angi: "Angi",
  thumbtack: "Thumbtack",
  yelp: "Yelp",
  facebook: "Facebook / Instagram",
  other: "Other",
};

/** The source inside a line of text: "website form", but "Angi" keeps its capital. */
export const sourceInText = (s: LeadSource) => (["gbp", "google_lsa", "angi", "thumbtack", "yelp", "facebook"].includes(s) ? SOURCE_LABEL[s] : SOURCE_LABEL[s].toLowerCase());

export const TASK_KINDS = ["call_back", "send_quote", "check_in", "visit", "other"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const TASK_LABEL: Record<TaskKind, string> = {
  call_back: "Call back",
  send_quote: "Send quote",
  check_in: "Check in",
  visit: "Site visit",
  other: "Follow up",
};

export const APPT_KINDS = ["estimate", "service", "install", "maintenance"] as const;
export type ApptKind = (typeof APPT_KINDS)[number];
export const APPT_LABEL: Record<ApptKind, string> = {
  estimate: "Estimate visit",
  service: "Repair visit",
  install: "Installation",
  maintenance: "Maintenance",
};
export type ApptStatus = "scheduled" | "completed" | "cancelled" | "no_show";
export const APPT_STATUS_LABEL: Record<ApptStatus, string> = {
  scheduled: "Scheduled",
  completed: "Done",
  cancelled: "Cancelled",
  no_show: "No one home",
};

/** A site visit on the calendar: an arrival window and the technician going. */
export interface Appointment {
  id: string;
  org_id: string;
  lead_id: string;
  customer_id: string | null;
  kind: ApptKind;
  starts_at: string;
  ends_at: string;
  technician_id: string | null;
  note: string | null;
  status: ApptStatus;
  notify_customer: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** A dated follow-up on a lead. */
export interface Task {
  id: string;
  org_id: string;
  lead_id: string;
  kind: TaskKind;
  note: string | null;
  due_at: string;
  assigned_to: string | null;
  created_by: string | null;
  done_at: string | null;
  done_by: string | null;
  outcome: "done" | "cancelled" | null;
  /** "missed_call" tasks are created automatically when a call goes unanswered. */
  source: "manual" | "missed_call";
  call_id: string | null;
  /** Call attempts logged against this task. */
  attempts: number;
  last_attempt_at: string | null;
  last_outcome: "reached" | "voicemail" | "no_answer" | null;
  created_at: string;
  updated_at: string;
}

export const QUOTE_STATUSES = ["draft", "sent", "accepted", "declined", "expired"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
};
/** Why a customer said no. "replaced" is set automatically when another quote on the lead wins. */
export const DECLINE_REASONS = ["price", "went_elsewhere", "timing", "not_a_fit", "no_response", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number] | "replaced";
export const DECLINE_LABEL: Record<DeclineReason, string> = {
  price: "Price",
  went_elsewhere: "Went with someone else",
  timing: "Timing",
  not_a_fit: "Not a fit",
  no_response: "Stopped responding",
  other: "Other",
  replaced: "Another quote was chosen",
};

export interface QuoteOption {
  label: string;
  amount: number | null;
  note?: string | null;
}

export interface Quote {
  id: string;
  org_id: string;
  lead_id: string;
  customer_id: string | null;
  title: string;
  options: QuoteOption[];
  chosen_option: number | null;
  status: QuoteStatus;
  sent_at: string | null;
  expires_at: string | null;
  responded_at: string | null;
  decided_at: string | null;
  decline_reason: DeclineReason | null;
  /** The four below are missing until the quote pages migration has run. */
  link_token?: string;
  details?: string | null;
  viewed_at?: string | null;
  accepted_name?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
