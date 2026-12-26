import Link from "next/link";
import type { Job, JobPayload } from "@/lib/types";
import { Badge, fmtPhone } from "@/components/ui";

export type JobRow = {
  id: string;
  kind: Job["kind"];
  payload: JobPayload;
  status: Job["status"];
  result: string | null;
  last_error: string | null;
  attempts: number;
  max_attempts: number;
  run_at: string;
  updated_at: string;
  lead_id: string | null;
  leads: { name: string | null; phone: string | null; assigned_to?: string | null } | null;
};

const PURPOSE: Record<string, string> = {
  ack: "Instant reply",
  missed_call: "Missed-call text-back",
  followup: "Follow-up",
  quote_followup: "Quote follow-up",
};
const REASON: Record<string, string> = {
  new_lead: "Tell staff about a new lead",
  unanswered: "Remind staff: lead not answered yet",
  escalation: "Escalate to the on-call person",
  customer_reply: "Tell staff the customer replied",
  automation_failed: "Tell staff an automatic message failed",
  missed_call: "Tell staff about a missed call",
  intake: "Tell staff what the customer answered by text",
};

/** Plain-language name for a job, e.g. "Follow-up 1 by text". */
export function jobTitle(j: Pick<JobRow, "kind" | "payload">): string {
  const p = j.payload ?? {};
  if (j.kind === "customer_message") {
    const what = PURPOSE[p.purpose ?? ""] ?? "Message to customer";
    const step = p.purpose === "followup" || p.purpose === "quote_followup" ? (typeof p.step === "number" ? ` ${p.step + 1}` : "") : "";
    const via = p.channel === "email" ? " by email" : p.channel === "sms" ? " by text" : "";
    return `${what}${step}${via}`;
  }
  if (j.kind === "staff_notify") return REASON[p.reason ?? ""] ?? "Staff notice";
  return `Response-time check${p.level && p.level > 1 ? ` (level ${p.level})` : ""}`;
}

export function jobKind(kind: JobRow["kind"]): string {
  return kind === "customer_message" ? "To customer" : kind === "staff_notify" ? "To staff" : "Check";
}

export function LeadLink({ id, lead }: { id: string | null; lead?: { name: string | null; phone: string | null } | null }) {
  if (!id) return <span className="text-faint">No lead</span>;
  return (
    <Link className="link" href={`/leads/${id}`}>
      {lead?.name || fmtPhone(lead?.phone) || "Open lead"}
    </Link>
  );
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Status of a job as a person would say it. */
export function JobStatus({ j }: { j: JobRow }) {
  if (j.status === "pending") {
    if (j.result?.startsWith("held")) return <Badge tone="warning">Held</Badge>;
    if (j.last_error) return <Badge tone="warning">Retrying</Badge>;
    return (
      <span className="inline-flex h-6 flex-none items-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap text-ink ring-1 ring-control ring-inset" style={{ fontWeight: 500 }}>
        <span className="h-1.5 w-1.5 rounded-full bg-action" aria-hidden="true" />
        Scheduled
      </span>
    );
  }
  if (j.status === "running") return <Badge tone="dusk">Sending</Badge>;
  if (j.status === "done") return <Badge tone="positive">{j.kind === "sla_check" ? "Checked" : "Sent"}</Badge>;
  if (j.status === "failed") return <Badge tone="negative">Failed</Badge>;
  if (j.status === "cancelled") return <Badge tone="quiet">Cancelled</Badge>;
  return <Badge tone="quiet">Skipped</Badge>;
}

/** One line of context under a job: why it is held, what happened, or the error. */
export function jobNote(j: JobRow): { text: string; tone: "muted" | "wait" | "bad" } | null {
  if (j.status === "failed" && j.last_error) return { text: j.last_error, tone: "bad" };
  if (j.status === "pending" && j.result?.startsWith("held")) return { text: sentence(j.result), tone: "wait" };
  if (j.status === "pending" && j.last_error) return { text: `Last try failed: ${j.last_error}`, tone: "wait" };
  if (j.result) return { text: sentence(j.result.replace(/\bsms\b/gi, "SMS")), tone: "muted" };
  return null;
}

/** Dot colour on the activity trail. Colour = state: green done, red failed, orange held or retrying, blue scheduled, grey skipped. */
export function jobDot(j: JobRow, now = Date.now()): string {
  if (j.status === "failed") return "bg-negative";
  if (j.status === "done") return "bg-lime";
  if (j.status === "cancelled" || j.status === "skipped") return "bg-control";
  if (j.status === "running") return "bg-action";
  if (j.result?.startsWith("held") || j.last_error || +new Date(j.run_at) < now) return "bg-wait";
  return "bg-action";
}
