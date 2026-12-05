import { SubmitButton } from "@/components/submit-button";
import { fmtDateTime } from "@/components/ui";
import { TimeChip } from "./timecode";

export type TimelineItem =
  | { at: string; kind: "event"; type: string; data: Record<string, unknown>; who: string | null }
  | { at: string; kind: "message"; direction: string; channel: string; body: string; status: string; automated: boolean; subject: string | null }
  | { at: string; kind: "staff"; channel: string; to: string; who: string | null };

/** Consecutive staff alerts fold into one line. */
type Row = TimelineItem | { at: string; kind: "alerts"; items: Array<Extract<TimelineItem, { kind: "staff" }>> };

const EVENT_TEXT: Record<string, string> = {
  created: "Enquiry received",
  duplicate_enquiry: "Got in touch again — merged into this lead",
  missed_call: "Missed call",
  status_changed: "Status changed",
  claimed: "Taken over by staff — follow-ups stopped",
  note: "Note",
  contact_attempt: "Call logged",
  sla_missed: "Not contacted within the response target",
  sla_escalated: "Escalated to the next person on the ladder",
  reply_unanswered: "Reply not answered in time: escalated",
  flagged_urgent: "Reply sounded urgent: flagged urgent",
  customer_replied: "Customer replied — follow-ups stopped",
  opted_out: "Opted out of texts",
  opted_in: "Opted back in to texts",
  automation_paused: "Automation paused",
  automation_resumed: "Automation resumed",
  details_updated: "Details edited",
  assigned: "Assigned",
  unassigned: "Unassigned",
  task_added: "Follow-up added",
  task_rescheduled: "Follow-up moved",
  task_done: "Follow-up done",
  tasks_closed: "Open follow-ups closed",
  callback_task_kept: "Called again — same call-back task",
  callback_retry: "No luck — call-back moved to the next try",
  call_started: "Call started from the app",
  appointment_booked: "Visit booked",
  appointment_moved: "Visit moved",
  appointment_reassigned: "Visit given to another technician",
  appointment_completed: "Visit done",
  appointment_cancelled: "Visit cancelled",
  appointment_no_show: "Visit: no one home",
  appointments_cancelled: "Upcoming visits cancelled",
};

const ALERT_EVENTS = new Set(["sla_missed", "sla_escalated", "reply_unanswered", "flagged_urgent", "opted_out"]);
const label = (s: unknown) => String(s).replace(/_/g, " ");

export function Conversation({
  items,
  createdAt,
  tz,
  firstName,
  customerName,
  orgName,
  phone,
  optedOut,
  sendAction,
}: {
  items: TimelineItem[];
  createdAt: string;
  tz: string;
  firstName: string;
  customerName: string | null;
  orgName: string;
  phone: string | null;
  optedOut: boolean;
  sendAction: (fd: FormData) => Promise<void>;
}) {
  const start = new Date(createdAt).getTime();
  const off = (iso: string) => new Date(iso).getTime() - start;
  const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" });

  const rows: Row[] = [];
  for (const it of items) {
    const prev = rows[rows.length - 1];
    if (it.kind === "staff") {
      if (prev?.kind === "alerts") prev.items.push(it);
      else rows.push({ at: it.at, kind: "alerts", items: [it] });
    } else rows.push(it);
  }

  const messageCount = items.filter((i) => i.kind === "message").length;
  let lastDay = "";

  return (
    <section aria-labelledby="conv-h" className="panel flex min-w-0 flex-col xl:sticky xl:top-4 xl:h-[calc(100dvh-2rem)] xl:max-h-[56rem]">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="flex items-baseline gap-2.5">
          <h2 id="conv-h" className="h2">Conversation</h2>
          <span className="num text-[13px] text-faint">
            {messageCount} {messageCount === 1 ? "message" : "messages"}
          </span>
        </div>
        <ul className="flex items-center gap-3.5 text-[12px] text-faint" aria-label="Legend">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-control bg-paper" />Customer</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-dusk ring-1 ring-seafoam ring-inset" />Automatic</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ink" />Staff</li>
        </ul>
      </header>

      {/* column-reverse keeps the newest message in view when the thread scrolls (desktop) */}
      <div className="flex min-h-0 flex-1 flex-col-reverse xl:overflow-y-auto">
      <ol className="flex flex-col gap-3 px-3 py-5 sm:px-5">
        {rows.map((r, i) => {
          const day = dayFmt.format(new Date(r.at));
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <li key={i} className="contents">
              {showDay ? (
                <div className="flex items-center gap-3 py-1 text-[12px] text-faint" role="separator">
                  <span className="h-px flex-1 bg-rule" />
                  {day}
                  <span className="h-px flex-1 bg-rule" />
                </div>
              ) : null}
              <ThreadRow row={r} tz={tz} off={off} firstName={firstName} />
            </li>
          );
        })}
      </ol>
      </div>

      {phone ? (

        <div className="border-t border-line bg-white lg:sticky lg:bottom-0 lg:rounded-b-xl xl:static">
          {optedOut ? (
            <p className="flex items-center gap-2 px-4 py-4 text-sm text-negative sm:px-5">
              <span className="h-2 w-2 flex-none rounded-full bg-negative" aria-hidden />
              This person opted out of texts. Call or email them instead.
            </p>
          ) : (
            <form action={sendAction} className="px-4 py-3.5 sm:px-5">
              <label htmlFor="sms-body" className="label">Text {firstName}</label>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                <textarea
                  id="sms-body"
                  name="body"
                  rows={2}
                  required
                  className="textarea min-h-[64px] flex-1 resize-y"
                  placeholder={`Hi ${customerName?.split(" ")[0] ?? "there"}, this is ${orgName}…`}
                />
                <SubmitButton className="btn-primary w-full sm:w-auto" pending="Sending…">Send text</SubmitButton>
              </div>
              <p className="mt-2 text-[12px] text-faint">Sends from your business number and stops automatic follow-ups.</p>
            </form>
          )}
        </div>
      ) : null}
    </section>
  );
}

function ThreadRow({ row, tz, off, firstName }: { row: Row; tz: string; off: (iso: string) => number; firstName: string }) {
  const time = fmtDateTime(row.at, tz);

  if (row.kind === "alerts") {
    const sms = row.items.filter((x) => x.channel === "sms").length;
    const email = row.items.length - sms;
    const who = [...new Set(row.items.map((x) => x.who ?? x.to))].join(", ");
    const parts = [sms ? `${sms} ${sms === 1 ? "text" : "texts"}` : null, email ? `${email} ${email === 1 ? "email" : "emails"}` : null].filter(Boolean);
    return (
      <SystemRow time={time} chip={<TimeChip ms={off(row.at)} title={time} />}>
        <span className="text-faint">
          Team alerted · {parts.join(", ")} · <span className="text-muted">{who}</span>
        </span>
      </SystemRow>
    );
  }

  if (row.kind === "event") {
    if (row.type === "note") {
      return (
        <div className="mx-auto w-full max-w-[34rem] rounded-xl border border-line bg-paper px-4 py-3">
          <div className="mb-1 flex items-center justify-between gap-3 text-[12px] text-faint">
            <span>Note{row.who ? ` · ${row.who}` : ""}</span>
            <TimeChip ms={off(row.at)} title={time} />
          </div>
          <p className="text-[14px] leading-6 whitespace-pre-wrap text-ink">{String(row.data.note ?? "")}</p>
        </div>
      );
    }
    if (row.type === "duplicate_enquiry" && row.data.message) {
      return (
        <Bubble side="left" tone="customer" meta={<>{firstName} · got in touch again</>} time={time} chip={<TimeChip ms={off(row.at)} title={time} />}>
          {String(row.data.message)}
        </Bubble>
      );
    }
    const alert = ALERT_EVENTS.has(row.type);
    return (
      <SystemRow time={time} chip={<TimeChip ms={off(row.at)} title={time} tone={alert ? "late" : "plain"} />}>
        <span className={alert ? "text-negative" : "text-muted"}>{EVENT_TEXT[row.type] ?? label(row.type)}</span>
        <EventDetail type={row.type} data={row.data} />
        {row.who ? <span className="text-faint"> · {row.who}</span> : null}
      </SystemRow>
    );
  }

  if (row.kind === "staff") return null;

  const inbound = row.direction === "inbound";
  const failed = row.status === "failed" || row.status === "undelivered";
  const channel = row.channel === "sms" ? "text" : "email";
  return (
    <Bubble
      side={inbound ? "left" : "right"}
      tone={inbound ? "customer" : row.automated ? "auto" : "staff"}
      meta={
        <>
          {inbound ? `${firstName} · ${channel}` : `${row.automated ? "Automatic" : "Staff"} ${channel}`}
          {!inbound ? (
            <>
              {" · "}
              <span className={failed ? "text-negative" : ""} style={failed ? { fontWeight: 500 } : undefined}>{failed ? `Not delivered (${row.status})` : row.status}</span>
            </>
          ) : null}
        </>
      }
      time={time}
      chip={<TimeChip ms={off(row.at)} title={time} tone={failed ? "late" : "plain"} />}
    >
      {row.subject ? <div className="mb-1" style={{ fontWeight: 500 }}>{row.subject}</div> : null}
      {row.body}
    </Bubble>
  );
}

function SystemRow({ children, chip, time }: { children: React.ReactNode; chip: React.ReactNode; time: string }) {
  return (
    <div className="flex items-start justify-center gap-2 px-2 text-center text-[13px] leading-5">
      <span className="pt-px">{chip}</span>
      <span className="min-w-0">
        {children}
        <span className="sr-only"> at {time}</span>
      </span>
    </div>
  );
}

function Bubble({
  side,
  tone,
  meta,
  time,
  chip,
  children,
}: {
  side: "left" | "right";
  tone: "customer" | "auto" | "staff";
  meta: React.ReactNode;
  time: string;
  chip: React.ReactNode;
  children: React.ReactNode;
}) {
  const fill = tone === "customer" ? "border border-control bg-paper text-ink" : tone === "auto" ? "bg-dusk text-ink" : "bg-ink text-white";
  return (
    <div className={`flex max-w-[88%] flex-col sm:max-w-[78%] ${side === "right" ? "items-end self-end" : "items-start self-start"}`}>
      <div className={`mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-faint ${side === "right" ? "justify-end" : ""}`}>
        <span>{meta}</span>
        <span className="num">{time}</span>
        <span className="hidden sm:inline-flex">{chip}</span>
      </div>
      <div className={`rounded-xl px-3.5 py-2.5 text-[15px] ${side === "right" ? "rounded-tr-md" : "rounded-tl-md"} leading-6 whitespace-pre-wrap break-words ${fill}`}>{children}</div>
    </div>
  );
}

function EventDetail({ type, data }: { type: string; data: Record<string, unknown> }) {
  if (type === "status_changed")
    return (
      <span className="text-faint">
        : {label(data.from)} → <span className="text-ink">{label(data.to)}</span>
        {data.lostReason ? ` (${label(data.lostReason)})` : ""}
      </span>
    );
  if (type === "contact_attempt")
    return (
      <span className="text-faint">
        : <span className="text-ink">{label(data.outcome)}</span>
        {data.note ? ` — ${String(data.note)}` : ""}
      </span>
    );
  if (type === "duplicate_enquiry" && data.message) return <span className="block text-ink">{String(data.message)}</span>;
  return null;
}
