import { SERVICE_LABEL, SERVICE_TYPES, SOURCE_LABEL, type Job, type Lead } from "@/lib/types";
import { Badge, fmtDateTime, fmtDuration, money } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";
import { ServiceIcon } from "../../_components/shared";
import { describeJob } from "@/lib/workflows/runner";
import { TimeChip } from "./timecode";

type Action = (fd: FormData) => Promise<void>;
type JobRow = Pick<Job, "id" | "kind" | "payload" | "run_at" | "status" | "last_error"> & { result?: string | null };
type CallRow = { id: string | number; created_at: string; missed: boolean; simulated: boolean; recovered_at: string | null };

export function ReviewPanel({
  lead,
  tz,
  title,
  priority,
  firstReplyMs,
  firstHumanMs,
  firstHumanWho,
  calls,
  jobs,
  orgPaused,
  canDelete,
  otherEnquiries,
  consentBy,
  actions,
}: {
  lead: Lead;
  tz: string;
  title: string;
  priority: { level: "urgent" | "late" | "normal" | "done"; label: string; reason: string };
  firstReplyMs: number | null;
  firstHumanMs: number | null;
  firstHumanWho: string | null;
  calls: CallRow[];
  jobs: JobRow[];
  orgPaused: boolean;
  canDelete: boolean;
  /** How many other enquiries this customer has (their record is only deleted with the last one). */
  otherEnquiries: number;
  /** The teammate who recorded the customer's yes to texts, when it wasn't given on a form. */
  consentBy: { name: string } | null;
  actions: {
    details: Action;
    toggleAutomation: () => Promise<void>;
    remove: () => Promise<void>;
    recordConsent: () => Promise<void>;
    undoConsent: () => Promise<void>;
  };
}) {
  const optedOut = lead.automation === "stopped";
  const priorityTone = priority.level === "urgent" || priority.level === "late" ? "negative" : priority.level === "done" ? "positive" : "neutral";
  const open = jobs.filter((j) => j.status !== "cancelled");
  const cancelled = jobs.filter((j) => j.status === "cancelled").slice(-4);

  return (
    <div className="min-w-0 space-y-4">
      {/* Review: findings */}
      <section aria-labelledby="review-h" className="panel">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <h2 id="review-h" className="h2">Details</h2>
          <Badge tone={priorityTone}>{priority.label}</Badge>
        </header>

        <div className="border-b border-line px-4 py-4 sm:px-5">
          <div className="mb-2 text-[12px] text-faint">What they said</div>
          {lead.message ? (
            <blockquote className="border-l-2 border-seafoam pl-3.5 text-[16px] leading-7 whitespace-pre-wrap text-ink">{lead.message}</blockquote>
          ) : (
            <p className="text-[14px] text-faint">No message — {lead.source === "missed_call" ? "they called and hung up." : "nothing was written."}</p>
          )}
        </div>

        <dl className="divide-y divide-rule">
          <Finding tag="Priority" tagTone={priority.level === "urgent" || priority.level === "late" ? "negative" : "neutral"}>
            <span style={{ fontWeight: 500 }}>{priority.label}</span>
            <span className="text-muted"> · {priority.reason}</span>
          </Finding>
          <Finding tag="Job type">{SERVICE_LABEL[lead.service_type]}</Finding>
          <Finding tag="Source" aside={<span className="num text-[12px] text-faint">{fmtDateTime(lead.created_at, tz)}</span>}>
            {SOURCE_LABEL[lead.source]}
          </Finding>
          <Finding
            tag="Consent"
            tagTone={lead.sms_consent ? "positive" : "neutral"}
            aside={
              lead.sms_consent && consentBy ? (
                <form action={actions.undoConsent}>
                  <SubmitButton className="link text-[13px]" pending="…" confirm="Remove this consent? Follow-up and visit texts stop until they say yes again.">
                    Undo
                  </SubmitButton>
                </form>
              ) : null
            }
          >
            {lead.sms_consent ? (
              <>
                Texts OK <span className="num text-muted">· {fmtDateTime(lead.sms_consent_at, tz)}</span>
                {consentBy ? <span className="block text-[13px] text-muted">They told {consentBy.name}</span> : null}
              </>
            ) : optedOut ? (
              <span className="text-muted">Opted out of texts</span>
            ) : lead.phone ? (
              <div className="space-y-2">
                <span className="block text-muted">Not given, so follow-up texts are skipped</span>
                <form action={actions.recordConsent}>
                  <SubmitButton
                    className="btn-secondary btn-sm"
                    pending="Saving…"
                    confirm={`Did ${title} tell you that texts about this job are OK? ENQOR saves your name and the time as the record.`}
                  >
                    They said texts are OK
                  </SubmitButton>
                </form>
              </div>
            ) : (
              <span className="text-muted">No text consent recorded</span>
            )}
          </Finding>
          <Finding tag="First reply" aside={<TimeChip ms={firstReplyMs} title="Time from enquiry to first reply" />}>
            <span className="num">{firstReplyMs === null ? <span className="text-faint">No reply yet</span> : fmtDuration(firstReplyMs)}</span>
          </Finding>
          <Finding tag="Reached by" aside={<TimeChip ms={firstHumanMs} title="Time from enquiry until a person reached them" />}>
            {firstHumanMs === null ? (
              <span className="text-faint">Nobody yet</span>
            ) : (
              <span className="num">
                {fmtDuration(firstHumanMs)}
                {firstHumanWho ? <span className="text-muted"> · {firstHumanWho}</span> : null}
              </span>
            )}
          </Finding>
          <Finding tag="Value">
            {lead.quote_amount === null && lead.job_value === null ? (
              <span className="text-faint">Not quoted yet</span>
            ) : (
              <span className="num">
                Quote {money(lead.quote_amount)} <span className="text-faint">·</span> Job {money(lead.job_value)}
              </span>
            )}
          </Finding>
          {calls.length ? (
            <Finding tag="Calls">
              <ul className="space-y-1">
                {calls.map((c) => (
                  <li key={c.id} className="num flex flex-wrap items-center gap-x-2">
                    <span className={c.missed && !c.recovered_at ? "text-negative" : "text-ink"}>{c.missed ? "Missed" : "Answered"}</span>
                    <span className="text-muted">{fmtDateTime(c.created_at, tz)}</span>
                    {c.recovered_at ? <span className="text-data">recovered</span> : null}
                    {c.simulated ? <span className="text-faint">(demo)</span> : null}
                  </li>
                ))}
              </ul>
            </Finding>
          ) : null}
        </dl>
      </section>

      {/* Automation */}
      <section aria-labelledby="auto-h" className="panel">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className={`h-2 w-2 rounded-full ${optedOut ? "bg-negative" : lead.automation === "active" && !orgPaused ? "bg-lime" : "bg-wait"}`} aria-hidden />
            <h2 id="auto-h" className="h2">Automation</h2>
          </div>
          {!optedOut ? (
            <form action={actions.toggleAutomation}>
              <SubmitButton className="btn-secondary btn-sm" pending="…">
                {lead.automation === "active" ? "Pause" : "Resume"}
              </SubmitButton>
            </form>
          ) : null}
        </header>
        <p className="px-4 pt-3 text-[13px] text-muted sm:px-5">
          {optedOut
            ? "Stopped — they opted out of texts. Nothing automatic will be sent."
            : lead.automation === "active"
              ? "On — follow-ups and reminders send on schedule."
              : "Paused — no automatic follow-ups until you resume."}
          {orgPaused && !optedOut ? <span className="text-warning"> The emergency stop is on, so customer texts are held.</span> : null}
        </p>
        {open.length || cancelled.length ? (
          <ul className="mt-2 divide-y divide-rule border-t border-rule text-[13px]">
            {[...open, ...cancelled].map((j) => {
              const held = j.status === "pending" && (j.result ?? "").startsWith("held");
              const st =
                j.status === "failed"
                  ? { tone: "negative" as const, text: "Failed" }
                  : j.status === "cancelled"
                    ? { tone: "quiet" as const, text: "Cancelled" }
                    : j.status === "running"
                      ? { tone: "info" as const, text: "Sending" }
                      : held
                        ? { tone: "warning" as const, text: "Held" }
                        : { tone: "neutral" as const, text: "Scheduled" };
              const note = j.status === "failed" ? j.last_error : held || j.status === "cancelled" ? j.result : null;
              return (
                <li key={j.id} className={`grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5 sm:px-5 ${j.status === "cancelled" ? "opacity-70" : ""}`}>
                  <Badge tone={st.tone} className="justify-center">{st.text}</Badge>
                  <span className="min-w-0 pt-0.5 text-muted">
                    {describeJob(j)}
                    {note ? <span className="block truncate text-[12px] text-faint" title={note}>{note}</span> : null}
                  </span>
                  <span className={`pt-0.5 text-[12px] tabular-nums ${j.status === "failed" ? "text-negative" : "text-faint"}`}>
                    {j.status === "cancelled" ? "—" : fmtDateTime(j.run_at, tz)}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 pt-1 pb-4 text-[13px] text-faint sm:px-5">Nothing scheduled.</p>
        )}
        {open.length || cancelled.length ? <div className="h-1" /> : null}
      </section>

      {/* Edit details */}
      <details id="edit-details" className="panel group scroll-mt-20">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden">
          <span className="h2">Edit details</span>
          <span className="flex items-center gap-2 text-[13px] text-faint">
            <span className="group-open:hidden">Name, phone, address</span>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="transition-transform group-open:rotate-180">
              <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </span>
        </summary>
        <form action={actions.details} className="grid gap-3 border-t border-line p-4 sm:grid-cols-2 sm:p-5">
          <EditField label="Name" name="name" value={lead.name} />
          <EditField label="Phone" name="phone" value={lead.phone} type="tel" />
          <EditField label="Email" name="email" value={lead.email} type="email" />
          <div>
            <label className="label" htmlFor="e-service">Service</label>
            <Select
              id="e-service"
              name="service_type"
              defaultValue={lead.service_type}
              options={SERVICE_TYPES.map((s) => ({ value: s as string, label: SERVICE_LABEL[s], icon: <ServiceIcon type={s} /> }))}
            />
          </div>
          <div className="sm:col-span-2">
            <EditField label="Address" name="address" value={lead.address} />
          </div>
          <label className="flex items-center gap-2.5 text-[15px] text-muted sm:col-span-2">
            <input type="checkbox" name="urgency" value="emergency" defaultChecked={lead.urgency === "emergency"} className="h-4 w-4 accent-black" /> Urgent
          </label>
          <div className="sm:col-span-2">
            <SubmitButton className="btn-secondary w-full">Save details</SubmitButton>
          </div>
        </form>
      </details>

      {canDelete ? (
        <section id="danger-zone" aria-labelledby="danger-h" className="panel scroll-mt-20 border-negative/30 p-4 sm:p-5">
          <h2 id="danger-h" className="h2 text-negative">Danger zone</h2>
          <p className="mt-1 mb-3 text-[13px] text-faint">
            For data-deletion requests.{" "}
            {otherEnquiries
              ? `They have ${otherEnquiries} other ${otherEnquiries === 1 ? "enquiry" : "enquiries"}, so their customer record stays until the last one is deleted.`
              : "Their customer record goes too."}{" "}
            If they opted out of texts, their number stays on that list so they are never texted again, and a blocked number stays blocked. Delete copies in your CRM, and voicemail recordings and photos in Twilio, there.
          </p>
          <form action={actions.remove}>
            <SubmitButton
              className="btn-danger w-full"
              pending="Deleting…"
              confirm={`Permanently delete ${title} and every message with them${otherEnquiries ? "" : ", and their customer record"}? This can't be undone.`}
            >
              Delete lead and all data
            </SubmitButton>
          </form>
        </section>
      ) : null}

    </div>
  );
}

function Finding({
  tag,
  tagTone = "neutral",
  aside,
  children,
}: {
  tag: string;
  tagTone?: "neutral" | "negative" | "positive";
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const tone = tagTone === "negative" ? "bg-negative-bg text-negative" : tagTone === "positive" ? "bg-positive-bg text-positive" : "bg-paper text-muted ring-1 ring-inset ring-line";
  return (
    <div className="grid grid-cols-[6.25rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3 sm:px-5">
      <dt>
        <span className={`inline-flex h-6 items-center rounded-md px-2 text-[12px] ${tone}`} style={{ fontWeight: 500 }}>
          {tag}
        </span>
      </dt>
      <dd className="min-w-0 pt-0.5 text-[14px] leading-5 text-ink">{children}</dd>
      <div className="pt-0.5">{aside}</div>
    </div>
  );
}

function EditField({ label, name, value, type = "text" }: { label: string; name: string; value: string | null; type?: string }) {
  return (
    <div>
      <label className="label" htmlFor={`e-${name}`}>{label}</label>
      <input id={`e-${name}`} name={name} type={type} defaultValue={value ?? ""} className="input" />
    </div>
  );
}
