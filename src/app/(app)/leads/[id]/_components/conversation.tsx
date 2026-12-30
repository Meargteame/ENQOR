import { fmtDateTime } from "@/components/ui";
import { exactPrice } from "@/lib/quote-page-rules";
import { TimeChip } from "./timecode";
import { openingMessage } from "../../_lib/timeline";
import { Photos, type PhotoSet } from "./photos";

export type TimelineItem =
  | { at: string; kind: "event"; type: string; data: Record<string, unknown>; who: string | null; photos?: PhotoSet }
  | { at: string; kind: "message"; direction: string; channel: string; body: string; status: string; automated: boolean; subject: string | null; photos?: PhotoSet }
  | { at: string; kind: "staff"; channel: string; to: string; who: string | null };

/** Consecutive staff alerts fold into one line. */
type Row = TimelineItem | { at: string; kind: "alerts"; items: Array<Extract<TimelineItem, { kind: "staff" }>> };

const EVENT_TEXT: Record<string, string> = {
  created: "Enquiry received",
  duplicate_enquiry: "Got in touch again — merged into this lead",
  missed_call: "Missed call",
  voicemail: "Voicemail",
  photos: "Photos",
  ai_call: "The AI assistant took this call",
  visit_texts_agreed: "Said yes on the call to texts about this visit",
  crm_synced: "Sent to the CRM",
  status_changed: "Status changed",
  claimed: "Taken over by staff — follow-ups stopped",
  note: "Note",
  contact_attempt: "Call logged",
  sla_missed: "Not contacted within the response target",
  sla_escalated: "Escalated to the next person on the ladder",
  reply_unanswered: "Reply not answered in time: escalated",
  quote_drafted: "Quote drafted",
  quote_sent: "Quote sent",
  quote_viewed: "They opened the quote",
  quote_accepted: "Quote accepted",
  quote_declined: "Quote declined",
  quote_expired: "Quote expired: follow-ups stopped",
  quote_deleted: "Draft quote deleted",
  flagged_urgent: "Sounded urgent: flagged urgent",
  customer_replied: "Customer replied — follow-ups stopped",
  opted_out: "Opted out of texts",
  asked_for_help: "Texted HELP (Twilio sent the help message)",
  opted_in: "Opted back in to texts",
  consent_recorded: "Said texts are OK",
  consent_cleared: "Text consent removed",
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
  booking_offered: "Offered visit times",
  booking_details: "Address added from their text",
  intake_asked: "Asked for details by text",
  intake_done: "Questions by text finished",
  safety_line: "Mentioned gas or carbon monoxide: sent the safety line",
  review_requested: "Asked for a review",
  winback_answered: "Answered your win-back text",
  plan_answered: "Answered your tune-up reminder",
  plan_visit_done: "Next tune-up on their plan",
  conversation_done: "Marked as needing no reply",
  number_blocked: "Blocked this number",
  number_unblocked: "Unblocked this number",
};

const AI_OUTCOME: Record<string, string> = {
  booked: "booked a visit",
  message: "took a message",
  voicemail: "passed to voicemail",
  hung_up: "caller hung up",
  danger: "gave the safety line",
  declined: "caller didn't want it transcribed",
  failed: "had to stop, passed to voicemail",
};

const ALERT_EVENTS = new Set(["sla_missed", "sla_escalated", "reply_unanswered", "flagged_urgent", "opted_out", "safety_line"]);
/** Shown under "Messages": what was said plus the milestones. Everything else needs "Everything". */
const KEY_EVENTS = new Set([
  "created",
  "duplicate_enquiry",
  "missed_call",
  "voicemail",
  "photos",
  "ai_call",
  "status_changed",
  "note",
  "contact_attempt",
  "quote_sent",
  "quote_viewed",
  "quote_accepted",
  "quote_declined",
  "quote_expired",
  "appointment_booked",
  "appointment_moved",
  "appointment_completed",
  "appointment_cancelled",
  "appointment_no_show",
  "customer_replied",
  "opted_out",
  "opted_in",
  "flagged_urgent",
  "safety_line",
  "review_requested",
  "winback_answered",
  "plan_answered",
  "number_blocked",
  "number_unblocked",
]);
const label = (s: unknown) => String(s).replace(/_/g, " ");

type Cat = "enquiry" | "status" | "quote" | "visit" | "call" | "alert" | "auto" | "person" | "task" | "edit";
const catOf = (type: string): Cat =>
  type.startsWith("quote_")
    ? "quote"
    : type.startsWith("appointment") || type.startsWith("booking_")
      ? "visit"
      : ALERT_EVENTS.has(type)
        ? "alert"
        : ["contact_attempt", "call_started", "missed_call", "voicemail", "ai_call", "callback_task_kept", "callback_retry"].includes(type)
          ? "call"
          : ["automation_paused", "automation_resumed", "opted_in", "customer_replied"].includes(type)
            ? "auto"
            : ["assigned", "unassigned", "claimed"].includes(type)
              ? "person"
              : type.startsWith("task") || type === "tasks_closed"
                ? "task"
                : type === "details_updated"
                  ? "edit"
                  : type === "status_changed"
                    ? "status"
                    : "enquiry";

const CAT_TILE: Record<Cat, string> = {
  enquiry: "bg-[#fbeedd] text-[#9a5b00]",
  status: "bg-[#dbe6fb] text-[#1246cc]",
  quote: "bg-[#ecf3d2] text-[#557200]",
  visit: "bg-[#d9f1ef] text-[#0f6e66]",
  call: "bg-[#dbe6fb] text-[#1246cc]",
  alert: "bg-negative-bg text-negative",
  auto: "bg-[#efe9fb] text-[#5b3cc4]",
  person: "bg-paper text-muted",
  task: "bg-paper text-muted",
  edit: "bg-paper text-muted",
};

const CAT_PATH: Record<Cat, string> = {
  enquiry: "M2 9.5h3.2l1 1.8h3.6l1-1.8H14M2.6 9.5 4.3 3.6c.1-.4.5-.6.9-.6h5.6c.4 0 .8.2.9.6l1.7 5.9V12a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z",
  status: "M3.5 14V2.5M3.5 3h8l-1.8 2.8 1.8 2.7h-8",
  quote: "M4 1.8h5.5L12.5 5v8.2a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1ZM9.3 1.8V5h3.2",
  visit: "M3.6 3h8.8A1.6 1.6 0 0 1 14 4.6v7.8a1.6 1.6 0 0 1-1.6 1.6H3.6A1.6 1.6 0 0 1 2 12.4V4.6A1.6 1.6 0 0 1 3.6 3ZM2 6.5h12M5.2 1.8v2.4M10.8 1.8v2.4",
  call: "M3.5 1.8h2.6l1.3 3.4-1.7 1.1a7.3 7.3 0 0 0 2.9 2.9l1.1-1.7 3.4 1.3v2.6a1.3 1.3 0 0 1-1.3 1.3A10.9 10.9 0 0 1 2.2 3.1 1.3 1.3 0 0 1 3.5 1.8Z",
  alert: "M8 2.2a3.6 3.6 0 0 1 3.6 3.6c0 3.4 1.4 4.6 1.4 4.6H3s1.4-1.2 1.4-4.6A3.6 3.6 0 0 1 8 2.2ZM6.6 12.8a1.5 1.5 0 0 0 2.8 0",
  auto: "M9 1.8 3.5 9h4L7 14.2 12.5 7h-4Z",
  person: "M8 2.7a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2ZM2.8 13.8c.6-2.6 2.7-4.2 5.2-4.2s4.6 1.6 5.2 4.2",
  task: "m3.5 8.5 3 3 6-7",
  edit: "m10.5 2.5 3 3-7.5 7.5H3v-3Z",
};

function CatIcon({ cat }: { cat: Cat }) {
  return (
    <span aria-hidden className={`grid h-5 w-5 flex-none place-items-center rounded-full ${CAT_TILE[cat]}`}>
      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={CAT_PATH[cat]} />
      </svg>
    </span>
  );
}

export function Conversation({
  leadId,
  items,
  createdAt,
  tz,
  firstName,
  enquiry: firstEnquiry,
  composer,
  height = "xl:h-[calc(100dvh-2rem)]",
}: {
  leadId: string;
  items: TimelineItem[];
  createdAt: string;
  tz: string;
  firstName: string;
  /** What they wrote when they first got in touch, shown as their first message. */
  enquiry: { message: string | null; source: string };
  composer: React.ReactNode;
  /** How tall it is on wide screens, where the messages scroll inside it. */
  height?: string;
}) {
  const enquiry = { ...firstEnquiry, message: openingMessage(firstEnquiry.message, items) };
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
  const minor = (r: Row) => r.kind === "alerts" || (r.kind === "event" && !KEY_EVENTS.has(r.type));
  const hidden = rows.filter(minor).length;

  const messageCount = items.filter((i) => i.kind === "message").length + (enquiry.message ? 1 : 0);
  let lastDay = "";

  return (
    <section
      aria-labelledby="conv-h"
      className={`flex min-w-0 flex-col rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)] xl:sticky xl:top-4 ${height} xl:max-h-[60rem] [&:has(#cv-msg:checked)_[data-minor]]:hidden`}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex items-baseline gap-2.5">
          <h2 id="conv-h" className="h2">Conversation</h2>
          <span className="num text-[13px] text-faint">
            {messageCount} {messageCount === 1 ? "message" : "messages"}
          </span>
        </div>
        {hidden ? (
          <fieldset className="flex rounded-full bg-paper p-[3px]">
            <legend className="sr-only">Show</legend>
            {[
              { id: "cv-msg", label: "Messages", checked: true },
              { id: "cv-all", label: "Everything", checked: false },
            ].map((o) => (
              <label
                key={o.id}
                className="inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-[12px] text-muted has-[:checked]:bg-white has-[:checked]:text-ink has-[:checked]:shadow-[0_0_0_1px_var(--color-line)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-data"
              >
                <input type="radio" name="cv-show" id={o.id} defaultChecked={o.checked} className="sr-only" />
                {o.label}
                {o.id === "cv-all" ? <span className="num ml-1 text-faint">{rows.length}</span> : null}
              </label>
            ))}
          </fieldset>
        ) : null}
      </header>

      {/* column-reverse keeps the newest message in view when the thread scrolls (desktop) */}
      <div className="flex min-h-[18rem] flex-1 flex-col-reverse xl:min-h-0 xl:overflow-y-auto">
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
                <div className="contents" {...(minor(r) ? { "data-minor": "" } : {})}>
                  <ThreadRow row={r} tz={tz} off={off} firstName={firstName} enquiry={enquiry} leadId={leadId} />
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {composer}
    </section>
  );
}

function ThreadRow({
  row,
  tz,
  off,
  firstName,
  enquiry,
  leadId,
}: {
  leadId: string;
  row: Row;
  tz: string;
  off: (iso: string) => number;
  firstName: string;
  enquiry: { message: string | null; source: string };
}) {
  const time = fmtDateTime(row.at, tz);

  if (row.kind === "alerts") {
    const sms = row.items.filter((x) => x.channel === "sms").length;
    const email = row.items.length - sms;
    const who = [...new Set(row.items.map((x) => x.who ?? x.to))].join(", ");
    const parts = [sms ? `${sms} ${sms === 1 ? "text" : "texts"}` : null, email ? `${email} ${email === 1 ? "email" : "emails"}` : null].filter(Boolean);
    return (
      <EventPill cat="alert" quiet time={time} chip={<TimeChip ms={off(row.at)} title={time} />}>
        Team alerted · {parts.join(", ")} · <span className="text-muted">{who}</span>
      </EventPill>
    );
  }

  if (row.kind === "event") {
    if (row.type === "created" && enquiry.message) {
      return (
        <Bubble side="left" tone="customer" meta={<>{firstName} · {enquiry.source}</>} time={time} chip={<TimeChip ms={0} title={time} />}>
          {enquiry.message}
        </Bubble>
      );
    }
    if (row.type === "note") {
      return (
        <div className="mx-auto w-full max-w-[30rem] rounded-[14px] bg-[#fffbea] px-4 py-3 shadow-[inset_0_0_0_1px_#f1e7b8]">
          <div className="mb-1 flex items-center justify-between gap-3 text-[12px] text-[#7a6a1f]">
            <span className="flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 2.5h7l3 3V13a.5.5 0 0 1-.5.5h-9.5A.5.5 0 0 1 2.5 13V3a.5.5 0 0 1 .5-.5ZM5.5 7h5M5.5 9.8h3.5" />
              </svg>
              Team note{row.who ? ` · ${row.who}` : ""}
            </span>
            <TimeChip ms={off(row.at)} title={time} />
          </div>
          <p className="text-[14px] leading-6 whitespace-pre-wrap text-ink">{String(row.data.note ?? "")}</p>
        </div>
      );
    }
    if (row.type === "photos" && row.photos) {
      return (
        <div className="mx-auto w-full max-w-[30rem] rounded-[14px] bg-[#fffbea] px-4 py-3 shadow-[inset_0_0_0_1px_#f1e7b8]">
          <div className="mb-2 flex items-center justify-between gap-3 text-[12px] text-[#7a6a1f]">
            <span>From the team{row.who ? ` · ${row.who}` : ""}</span>
            <TimeChip ms={off(row.at)} title={time} />
          </div>
          <Photos leadId={leadId} set={row.photos} />
        </div>
      );
    }
    if (row.type === "voicemail" && row.data.call_sid) {
      const secs = Number(row.data.seconds ?? 0);
      const transcript = typeof row.data.transcript === "string" ? row.data.transcript : null;
      const pending = row.data.transcript_status === "pending";
      return (
        <Bubble
          side="left"
          tone="customer"
          meta={<>{firstName} · voicemail · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</>}
          time={time}
          chip={<TimeChip ms={off(row.at)} title={time} />}
        >
          {transcript ?? <span className="text-muted italic">{pending ? "Transcribing…" : "No transcript for this one. Have a listen."}</span>}
          <audio className="mt-2 block h-9 w-full min-w-[220px]" controls preload="none" src={`/leads/${leadId}/voicemail/${encodeURIComponent(String(row.data.call_sid))}`} />
        </Bubble>
      );
    }
    if (row.type === "ai_call") {
      const lines = Array.isArray(row.data.lines) ? (row.data.lines as Array<{ who?: string; text?: string }>) : [];
      const outcome = AI_OUTCOME[String(row.data.outcome ?? "")] ?? (row.data.status === "live" ? "still on the phone" : "ended");
      return (
        <div className="w-full max-w-[34rem] rounded-[18px] bg-white px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="text-[13px] text-muted">AI assistant on the phone · {outcome}</span>
            <TimeChip ms={off(row.at)} title={time} />
          </div>
          {lines.length ? (
            <ol className="space-y-1.5 text-[14px] leading-6">
              {lines.map((l, i) => (
                <li key={i}>
                  <span className="text-faint">{l.who === "caller" ? firstName : "Assistant"}: </span>
                  <span className={l.who === "caller" ? "text-ink" : "text-muted"}>{String(l.text ?? "")}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[14px] text-muted">Nothing was said.</p>
          )}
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
      <EventPill cat={catOf(row.type)} quiet={!KEY_EVENTS.has(row.type)} time={time} chip={<TimeChip ms={off(row.at)} title={time} tone={alert ? "late" : "plain"} />}>
        <span className={alert ? "text-negative" : "text-ink"}>{EVENT_TEXT[row.type] ?? label(row.type)}</span>
        <EventDetail type={row.type} data={row.data} />
        {row.who ? <span className="text-faint"> · {row.who}</span> : null}
      </EventPill>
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
          {inbound ? `${firstName} · ${channel}` : `${row.automated ? "Automatic" : "You"} · ${channel}`}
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
      {row.photos ? <div className={row.body ? "mt-2 mb-1" : "my-1"}><Photos leadId={leadId} set={row.photos} /></div> : null}
    </Bubble>
  );
}

/** A thing that happened (not a message): small icon, one line, centred. */
function EventPill({ children, chip, time, cat, quiet }: { children: React.ReactNode; chip: React.ReactNode; time: string; cat: Cat; quiet?: boolean }) {
  return (
    <div className="flex justify-center px-1">
      <div className={`inline-flex max-w-full items-start gap-2 rounded-[14px] py-1 pr-2.5 pl-1 text-left text-[13px] leading-5 ${quiet ? "text-faint" : "bg-paper/70"}`}>
        <CatIcon cat={cat} />
        <span className="min-w-0 pt-px">
          {children}
          <span className="sr-only"> at {time}</span>
        </span>
        <span className="hidden flex-none pt-px sm:inline-flex">{chip}</span>
      </div>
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
  const fill =
    tone === "customer"
      ? "bg-white text-ink shadow-[inset_0_0_0_1px_var(--color-control)]"
      : tone === "auto"
        ? "bg-[#eaf0fd] text-ink"
        : "bg-action text-white";
  return (
    <div className={`flex max-w-[88%] flex-col sm:max-w-[80%] ${side === "right" ? "items-end self-end" : "items-start self-start"}`}>
      <div className={`mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-faint ${side === "right" ? "justify-end" : ""}`}>
        {tone === "auto" ? (
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-[#5b3cc4]">
            <path d="M9 1.8 3.5 9h4L7 14.2 12.5 7h-4Z" />
          </svg>
        ) : null}
        <span>{meta}</span>
        <span className="num">{time}</span>
        <span className="hidden sm:inline-flex">{chip}</span>
      </div>
      <div className={`max-w-full rounded-[18px] px-4 py-2.5 text-[15px] ${side === "right" ? "rounded-br-md" : "rounded-bl-md"} leading-6 whitespace-pre-wrap wrap-anywhere ${fill}`}>{children}</div>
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
  if (type.startsWith("quote_") && data.title) {
    const usd = (n: unknown) => (typeof n === "number" ? exactPrice(n) : null);
    const price =
      type === "quote_accepted"
        ? [data.option, usd(data.amount)].filter(Boolean).join(" at ")
        : type === "quote_sent" && data.low != null
          ? data.high != null && data.high !== data.low
            ? `${usd(data.low)}–${usd(data.high)}`
            : usd(data.low)
          : type === "quote_declined" && data.reason
            ? label(data.reason)
            : null;
    return (
      <span className="text-faint">
        : <span className="text-ink">{String(data.title)}</span>
        {price ? ` · ${price}` : ""}
        {data.by === "web" ? ` · online${data.name ? `, by ${String(data.name)}` : ""}` : ""}
      </span>
    );
  }
  if (type === "missed_call" && data.own_line) return <span className="text-faint">: the phone system showed one of your own numbers instead of the caller&apos;s</span>;
  if (type === "consent_cleared" && data.reason === "number_changed") return <span className="text-faint">: their phone number was changed</span>;
  if (type === "duplicate_enquiry" && data.message) return <span className="block text-ink">{String(data.message)}</span>;
  if ((type === "appointment_booked" || type === "appointment_moved") && data.by === "text") return <span className="text-faint">: by the customer, by text</span>;
  if (type === "appointment_booked" && data.by === "web") return <span className="text-faint">: by the customer, on your booking page</span>;
  if (type === "appointment_booked" && data.by === "phone") return <span className="text-faint">: on the call with the AI assistant</span>;
  if (type === "review_requested") return <span className="text-faint">: by {data.channel === "email" ? "email" : "text"}</span>;
  if (type === "plan_visit_done") return <span className="text-faint">: {new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(String(data.next)))}</span>;
  if (type === "winback_answered" || type === "plan_answered") return <span className="block text-ink">{String(data.text ?? "")}</span>;
  if (type === "crm_synced") return <span className="text-faint">: {data.provider === "jobber" ? "Jobber" : "Housecall Pro"}</span>;
  return null;
}
