import Link from "next/link";
import { hasFeature } from "@/lib/plan-gates";
import type { Metadata } from "next";
import { staffConsent } from "@/lib/workflows/engine";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import { originOf } from "@/lib/ad-sources";
import { SITES } from "@/lib/lead-mail-rules";
import { mailBehind } from "@/lib/workflows/lead-mail";
import { resolveSettings } from "@/lib/settings";
import { APPT_KINDS, APPT_LABEL, sourceInText, TASK_KINDS, TASK_LABEL, type Appointment, type Lead, type Quote, type Task } from "@/lib/types";
import { Badge, Meter, StatusBadge, fmtDuration, fmtPhone, money } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";
import { AssigneeAvatar, toPeople } from "../_components/shared";
import { TaskRow } from "../../tasks/_components/task-row";
import { onTheWayByVisit } from "@/lib/workflows/on-my-way-rules";
import { ApptRow } from "../../schedule/_components/appt-row";
import { ApptForm } from "../../schedule/_components/appt-form";
import { ApptKindIcon, dayPresets } from "../../schedule/_components/appt-bits";
import { TaskForm } from "../../tasks/_components/task-form";
import { TaskKindIcon, duePresets, fmtDue } from "../../tasks/_components/task-bits";
import {
  acceptQuoteAction,
  addAppointmentAction,
  addTaskAction,
  addNoteAction,
  assignLeadAction,
  changeStatusAction,
  claimLeadAction,
  declineQuoteAction,
  deleteLeadAction,
  recordConsentAction,
  requestReviewAction,
  undoConsentAction,
  deleteQuoteAction,
  logAttemptAction,
  saveQuoteAction,
  sendQuoteAction,
  sendSmsAction,
  setAutomationAction,
  updateLeadDetails,
  blockCallerAction,
  unblockCallerAction,
} from "../../actions";
import { Conversation } from "./_components/conversation";
import { ReviewPanel } from "./_components/review-panel";
import { Journey } from "./_components/journey";
import { Composer } from "./_components/composer";
import { buildTimeline } from "../_lib/timeline";
import { StatusForm } from "@/components/status-form";
import { CallOutcomePrompt } from "./_components/call-outcome";
import { CallButton } from "@/components/call-button";
import { LeadMenu } from "./_components/lead-menu";
import { QuotesPanel } from "./_components/quotes-panel";
import { env } from "@/lib/env";
import { quotePagesReady } from "@/lib/workflows/quote-page";
import { blockState } from "@/lib/workflows/spam-calls";

export const metadata: Metadata = { title: "Lead" };

const URGENT_TARGET_MS = 10 * 60_000;

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { org, user, membership, perms } = await requireMember();
  const settings = resolveSettings(org.settings);
  const db = adminDb();
  const { data } = await db.from("leads").select("*").eq("id", id).eq("org_id", org.id).maybeSingle();
  if (!data || !canSeeLead(perms, user.id, data as Lead)) notFound();
  const lead = data as Lead;

  const [{ data: events }, { data: messages }, { data: jobs }, { data: members }, { data: calls }] = await Promise.all([
    db.from("lead_events").select("*").eq("lead_id", id).order("created_at"),
    db.from("messages").select("*").eq("lead_id", id).order("created_at"),
    db.from("jobs").select("*").eq("lead_id", id).in("status", ["pending", "running", "failed", "cancelled"]).order("run_at"),
    db.from("memberships").select("user_id, full_name, email, phone").eq("org_id", org.id),
    db.from("calls").select("*").eq("lead_id", id).order("created_at"),
  ]);
  // The customer this enquiry belongs to, with their other enquiries.
  const { data: siblingRows } = lead.customer_id
    ? await db.from("leads").select("id, status, job_value, quote_amount").eq("customer_id", lead.customer_id).eq("org_id", org.id)
    : { data: null };
  const siblings = (siblingRows ?? []) as Array<Pick<Lead, "id" | "status" | "job_value" | "quote_amount">>;
  const customerBooked = siblings.filter((x) => x.status === "booked").reduce((sum, x) => sum + Number(x.job_value ?? x.quote_amount ?? 0), 0);

  const people = toPeople(members ?? []);
  const { data: taskRows } = await db.from("tasks").select("*").eq("lead_id", lead.id).order("due_at", { ascending: true });
  const tasks = (taskRows ?? []) as Task[];
  const openTasks = tasks.filter((t) => !t.done_at);
  const doneTasks = tasks.filter((t) => t.done_at).slice(-3);
  const nowDate = new Date();
  const presets = duePresets(nowDate, org.timezone);
  // "You called them — how did it go?" for my last tap on Call in the past hour, until I log it.
  const evs = (events ?? []) as Array<{ type: string; actor_user_id: string | null; created_at: string }>;
  const myCall = [...evs].reverse().find((e) => e.type === "call_started" && e.actor_user_id === membership.user_id);
  const showCallPrompt =
    Boolean(myCall) &&
    nowDate.getTime() - +new Date(myCall!.created_at) < 60 * 60_000 &&
    !evs.some((e) => e.type === "contact_attempt" && e.created_at > myCall!.created_at);
  const openCallback = openTasks.find((t) => t.kind === "call_back");
  const missedCalls = (calls ?? []).filter((c) => c.missed);
  const { data: apptRows } = await db.from("appointments").select("*").eq("lead_id", lead.id).order("starts_at", { ascending: true });
  const appts = (apptRows ?? []) as Appointment[];
  // Null until the blocked numbers migration has run.
  const [ad, siteMail, numberBlocked] = await Promise.all([originOf(org.id, lead.id), mailBehind(org.id, lead.id), lead.phone ? blockState(org.id, lead.phone) : null]);
  const onWay = onTheWayByVisit(events ?? [], appts);
  const upcomingAppts = appts.filter((a) => a.status === "scheduled");
  const pastAppts = appts.filter((a) => a.status !== "scheduled").slice(-3);
  const { data: quoteRows } = await db.from("quotes").select("*").eq("lead_id", lead.id).order("created_at", { ascending: true });
  const quotes = (quoteRows ?? []) as Quote[];
  // Where ENQOR can send a quote's link. Null until the quote pages migration has run.
  const quoteRoutes = hasFeature(org, "quotePages") && (await quotePagesReady(org.id))
    ? {
        sms: lead.phone && lead.automation !== "stopped" && settings.texting.live ? fmtPhone(lead.phone) : null,
        smsWhy: !lead.phone ? null : lead.automation === "stopped" ? "They opted out of texts." : !settings.texting.live ? "Texting isn’t approved for your number yet." : null,
        email: lead.email,
      }
    : null;
  const lastContactAt =
    [...evs].reverse().find((e) => e.actor_user_id && ["contact_attempt", "manual_sms"].includes(e.type))?.created_at ?? null;
  const nextNudge: Record<string, { at: string; channel: string }> = {};
  for (const j of (jobs ?? []) as Array<{ status: string; run_at: string; payload: { purpose?: string; quoteId?: string; channel?: string } }>) {
    const qid = j.payload?.quoteId;
    if (j.status === "pending" && j.payload?.purpose === "quote_followup" && qid && !nextNudge[qid]) {
      nextNudge[qid] = { at: j.run_at, channel: j.payload.channel ?? "sms" };
    }
  }
  // Review request: already sent, waiting to go out, or ready to be asked for by hand.
  const reviewAsked = [...evs].reverse().find((e) => e.type === "review_requested")?.created_at ?? null;
  const reviewDue = ((jobs ?? []) as Array<{ status: string; run_at: string; payload: { purpose?: string } }>).find((j) => j.status === "pending" && j.payload?.purpose === "review")?.run_at ?? null;
  const canBlock = numberBlocked === false && perms.closeLeads && !upcomingAppts.length && !siblings.some((x) => x.status === "booked") && lead.status !== "booked";
  const showReview = settings.reviews.enabled && Boolean(settings.reviews.url) && (Boolean(reviewAsked || reviewDue) || (lead.status === "booked" && !upcomingAppts.length));
  const showQuotes = quotes.length > 0 || !["new", "lost"].includes(lead.status);
  const techOptions = [
    { value: "", label: "No one yet", icon: <AssigneeAvatar person={null} size={20} showEmpty /> },
    ...Object.values(people).map((p) => ({ value: p.id, label: p.name, icon: <AssigneeAvatar person={p} size={20} /> })),
  ];
  const consentStaff = staffConsent(lead.consent_source);
  const canText = Boolean(lead.phone && lead.sms_consent && lead.automation !== "stopped");
  const cantTextReason = !lead.phone
    ? "No mobile number on this lead."
    : lead.automation === "stopped"
      ? "This customer opted out of texts."
      : "No SMS consent on record, so we won't text them. If they told you texts are OK, record it under Details.";
  const assigneeOptions = [
    { value: "", label: "Unassigned", icon: <AssigneeAvatar person={null} size={20} showEmpty /> },
    ...Object.values(people).map((p) => ({ value: p.id, label: p.name, icon: <AssigneeAvatar person={p} size={20} /> })),
  ];

  const nameOf = (uid: string | null) => {
    const m = members?.find((x) => x.user_id === uid);
    return m ? m.full_name || m.email : null;
  };

  const timeline = buildTimeline(events ?? [], messages ?? [], members ?? []);

  const lostAt = [...((events ?? []) as Array<{ type: string; data: Record<string, unknown> | null; created_at: string }>)]
    .reverse()
    .find((e) => e.type === "status_changed" && e.data?.to === "lost")?.created_at ?? null;

  const created = new Date(lead.created_at).getTime();
  const since = (iso: string | null) => (iso ? new Date(iso).getTime() - created : null);
  const bind = <T extends unknown[]>(fn: (id: string, ...a: T) => Promise<void>) => fn.bind(null, lead.id);
  const title = lead.name || fmtPhone(lead.phone) || lead.email || "Unknown caller";
  const firstName = lead.name ? lead.name.split(" ")[0] : title;
  const optedOut = lead.automation === "stopped";
  const urgent = lead.urgency === "emergency";
  const claimedBy = lead.handed_off_at ? nameOf(lead.assigned_to) ?? "staff" : null;

  // Who reached them first: the earliest staff action at (or just before) first_human_contact_at.
  const firstHumanWho = (() => {
    if (!lead.first_human_contact_at) return null;
    const t = new Date(lead.first_human_contact_at).getTime();
    const e = (events ?? []).find(
      (x) => x.actor_user_id && ["manual_sms", "contact_attempt", "claimed", "status_changed"].includes(x.type) && Math.abs(new Date(x.created_at).getTime() - t) < 60_000,
    );
    return e ? nameOf(e.actor_user_id) : null;
  })();

  // Waiting: nobody has reached them yet.
  const now = Date.now();
  const waiting = lead.status === "new" && !lead.handed_off_at && !lead.first_human_contact_at;
  const target = urgent ? URGENT_TARGET_MS : settings.slaMinutes * 60_000;
  const waited = now - created;
  const late = waiting && waited > target;

  const priority = urgent
    ? { level: "urgent" as const, label: "Urgent", reason: "Marked as an emergency" }
    : late
      ? { level: "late" as const, label: "Call now", reason: `Waiting ${fmtDuration(waited)}, past the ${settings.slaMinutes}-minute target` }
      : waiting
        ? { level: "normal" as const, label: "Waiting", reason: `Inside the ${settings.slaMinutes}-minute response target` }
        : lead.status === "booked"
          ? { level: "done" as const, label: "Booked", reason: "Job is on the calendar" }
          : { level: "normal" as const, label: "Normal", reason: lead.status === "lost" ? "Closed as lost" : "Someone has been in touch" };

  const menuItems = [
    { label: "Log a call", target: "log-call" },
    { label: "Add a note", target: "add-note" },
    { label: "Edit details", target: "edit-details" },
    ...(perms.deleteLeads ? [{ label: "Delete lead…", target: "danger-zone", danger: true }] : []),
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="space-y-4">
        <nav aria-label="Breadcrumb" className="text-[13px] text-faint">
          <Link href="/leads" className="hover:text-ink">Leads</Link>
          <span className="px-2" aria-hidden>/</span>
          <span className="text-muted" aria-current="page">{title}</span>
        </nav>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="page-title min-w-0 break-words">{title}</h1>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={lead.status} />
                {urgent ? <Badge tone="negative">Urgent</Badge> : null}
                {missedCalls.length ? (
                  missedCalls.some((c) => c.recovered_at) ? <Badge tone="positive">Recovered</Badge> : lead.status !== "lost" ? <Badge tone="warning">Missed call</Badge> : null
                ) : null}
                <Badge tone={numberBlocked || optedOut ? "negative" : lead.automation === "active" ? "info" : "warning"}>
                  {numberBlocked ? "Blocked" : optedOut ? "Opted out of texts" : lead.automation === "active" ? "Automation on" : "Automation paused"}
                </Badge>
              </div>
            </div>
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted">
              {lead.phone ? (
                <li><a className="link num" href={`tel:${lead.phone}`}>{fmtPhone(lead.phone)}</a></li>
              ) : null}
              {lead.email ? (
                <li className="min-w-0 break-all"><a className="link" href={`mailto:${lead.email}`}>{lead.email}</a></li>
              ) : null}
              {lead.address ? <li>{lead.address}</li> : null}
              {siteMail?.link && siteMail.site ? <li><a href={siteMail.link} target="_blank" rel="noopener noreferrer" className="link">Answer on {SITES[siteMail.site].name}</a></li> : null}
              {ad ? <li>From ad: <span className="text-ink">{ad}</span></li> : null}
              {!lead.phone && !lead.email && !lead.address ? <li className="text-faint">No contact details yet</li> : null}
            </ul>
            {lead.customer_id ? (
              <Link
                href={`/customers/${lead.customer_id}`}
                className="inline-flex items-center gap-2 rounded-full bg-surface py-1 pr-3 pl-1.5 text-[13px] text-muted shadow-[0_0_0_1px_var(--color-line)] transition-colors hover:text-ink"
              >
                <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full bg-[#dbe6fb] text-data">
                  <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9.2 10 3.5l7 5.7V16a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16Z" />
                  </svg>
                </span>
                {siblings.length > 1 ? (
                  <>
                    <span className="text-ink" style={{ fontWeight: 500 }}>Returning customer</span>
                    <span className="num">· {siblings.length} enquiries{customerBooked ? ` · ${money(customerBooked)} booked` : ""}</span>
                  </>
                ) : (
                  <span>View customer record</span>
                )}
                <span aria-hidden>→</span>
              </Link>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {lead.phone ? (
              <CallButton leadId={lead.id} phone={lead.phone} className="btn-primary w-full sm:w-auto">
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                  <path d="M3.5 1.5h3l1.5 4-2 1.25a8.5 8.5 0 0 0 3.25 3.25L10.5 8l4 1.5v3a1.5 1.5 0 0 1-1.5 1.5A12 12 0 0 1 2 3a1.5 1.5 0 0 1 1.5-1.5Z" fill="currentColor" />
                </svg>
                Call <span className="num">{fmtPhone(lead.phone)}</span>
              </CallButton>
            ) : null}
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              {!lead.handed_off_at ? (
                <form action={claimLeadAction.bind(null, lead.id)} className="flex-1 sm:flex-none">
                  <SubmitButton className="btn-secondary w-full" pending="Assigning…">I&apos;ll handle this lead</SubmitButton>
                </form>
              ) : (
                <span className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-line px-3 text-[13px] text-muted sm:flex-none">
                  <span className="h-1.5 w-1.5 rounded-full bg-data" aria-hidden />
                  Claimed by <span className="text-ink" style={{ fontWeight: 500 }}>{claimedBy}</span>
                </span>
              )}
              <form action={assignLeadAction.bind(null, lead.id)} className="order-last basis-full sm:order-none sm:w-[210px] sm:flex-none sm:basis-auto">
                <Select
                  id="assignee"
                  name="assignee"
                  aria-label="Assigned to"
                  submitOnChange
                  defaultValue={lead.assigned_to ?? ""}
                  options={assigneeOptions}
                />
              </form>
              <LeadMenu items={menuItems}>
                {!optedOut ? (
                  <form action={setAutomationAction.bind(null, lead.id, lead.automation === "active" ? "paused" : "active")}>
                    <SubmitButton className="flex h-9 w-full items-center px-3.5 text-left text-[14px] text-ink hover:bg-paper disabled:opacity-50" pending="…">
                      {lead.automation === "active" ? "Pause automation" : "Resume automation"}
                    </SubmitButton>
                  </form>
                ) : null}
                {canBlock ? (
                  <form action={blockCallerAction.bind(null, lead.id)}>
                    <SubmitButton
                      className="flex h-9 w-full items-center rounded-md px-3 text-left text-[14px] text-negative hover:bg-paper disabled:opacity-50"
                      pending="Blocking…"
                      confirm={`Block ${fmtPhone(lead.phone)}? Their calls won't ring, their texts won't be answered, and this lead closes as spam. You can unblock them any time.`}
                    >
                      Block this caller
                    </SubmitButton>
                  </form>
                ) : null}
              </LeadMenu>
            </div>
          </div>
        </div>
      </header>

      {numberBlocked ? (
        <section aria-label="Blocked number" className="panel flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-[14px] text-ink">
            <b style={{ fontWeight: 600 }}>{fmtPhone(lead.phone)} is blocked.</b> Their calls don&apos;t ring and their texts aren&apos;t answered.
          </p>
          {perms.closeLeads ? (
            <form action={unblockCallerAction.bind(null, lead.id)}>
              <SubmitButton className="btn-secondary btn-sm" pending="Unblocking…">Unblock</SubmitButton>
            </form>
          ) : null}
        </section>
      ) : null}

      {showCallPrompt ? (
        <CallOutcomePrompt name={title} calledAt={myCall!.created_at} now={nowDate.getTime()} tries={openCallback?.attempts ?? 0} action={bind(logAttemptAction)} />
      ) : null}

      {/* Waiting strip */}
      {waiting ? (
        <section
          aria-label="Waiting for a call back"
          className={`panel grid gap-x-6 gap-y-2 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,20rem)] sm:items-center sm:px-5 ${late ? "border-negative/30 bg-negative-bg/40" : "border-wait/40 bg-warning-bg/40"}`}
        >
          <p className="flex items-start gap-2.5 text-[14px] text-ink">
            <span className={`mt-[7px] h-2 w-2 flex-none rounded-full ${late ? "bg-negative" : "bg-wait"}`} aria-hidden />
            <span>
              {openCallback?.attempts ? (
                <>
                  Not reached yet: <b className="num" style={{ fontWeight: 600 }}>{openCallback.attempts} {openCallback.attempts === 1 ? "try" : "tries"}</b>
                  {openCallback.last_outcome ? `, last one ${openCallback.last_outcome === "voicemail" ? "went to voicemail" : "got no answer"}` : ""}. Next try{" "}
                  <span className="num" style={{ fontWeight: 500 }}>{fmtDue(openCallback.due_at, nowDate, org.timezone)}</span>.
                </>
              ) : late ? (
                <>
                  {firstName} has waited <b className="num" style={{ fontWeight: 600 }}>{fmtDuration(waited)}</b> — that&apos;s{" "}
                  <span className="num text-negative">{fmtDuration(waited - target)}</span> past the {fmtDuration(target)} target. Nobody has reached them yet.
                </>
              ) : (
                <>
                  {firstName} has waited <b className="num" style={{ fontWeight: 600 }}>{fmtDuration(waited)}</b> of the {fmtDuration(target)} target
                  {urgent ? " for urgent jobs" : ""}. Call or claim before it runs out.
                </>
              )}
            </span>
          </p>
          <div>
            <div className="mb-1 flex justify-between text-[12px] text-faint">
              <span className="num">{fmtDuration(waited)} waited</span>
              <span className="num">target {fmtDuration(target)}</span>
            </div>
            <Meter pct={(waited / target) * 100} tone={late ? "late" : "wait"} />
          </div>
        </section>
      ) : null}

      {/* Journey (with status) · conversation · the work. Phones: journey, chat, then the rest. */}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:grid-rows-[auto_1fr]">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1">
          <Journey lead={lead} quotes={quotes} appts={appts} reachedBy={firstHumanWho} lostAt={lostAt} now={nowDate} tz={org.timezone}>
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <h3 id="status-h" className="text-[14px] text-ink" style={{ fontWeight: 500 }}>Move this lead</h3>
              <span className="text-[12px] text-faint">The dot marks where it is now</span>
            </div>
            <StatusForm key={lead.status} action={bind(changeStatusAction)} current={lead.status} primary={Boolean(lead.handed_off_at)} canClose={perms.closeLeads} />
          </Journey>
        </div>

        <div className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:self-stretch">
          <Conversation
            leadId={lead.id}
            items={timeline}
            createdAt={lead.created_at}
            tz={org.timezone}
            firstName={firstName}
            enquiry={{ message: lead.message, source: sourceInText(lead.source) }}
            composer={
              <Composer
                firstName={firstName}
                placeholder={`Hi ${lead.name?.split(" ")[0] ?? "there"}, this is ${org.name}…`}
                canText={Boolean(lead.phone) && !optedOut}
                cantTextReason={!lead.phone ? "No mobile number on this lead." : "They opted out of texts."}
                photoAsk={`Hi ${lead.name?.split(" ")[0] ?? "there"}, could you text us a photo of the unit and the label on it? It helps us bring the right parts.`}
                actions={{ text: bind(sendSmsAction), note: bind(addNoteAction), call: bind(logAttemptAction) }}
              />
            }
          />
        </div>

        <div className="min-w-0 space-y-5 xl:col-start-1 xl:row-start-2">
        {showQuotes ? (
          <QuotesPanel
            routes={quoteRoutes}
            baseUrl={env.baseUrl()}
            quotes={quotes}
            now={nowDate}
            tz={org.timezone}
            validDays={settings.quotes.validDays}
            nudgeDays={settings.quotes.nudgeDays}
            lastContactAt={lastContactAt}
            nextNudge={nextNudge}
            closed={lead.status === "lost"}
            actions={{
              save: bind(saveQuoteAction),
              send: (q) => sendQuoteAction.bind(null, lead.id, q),
              accept: perms.closeLeads ? (q) => acceptQuoteAction.bind(null, lead.id, q) : undefined,
              decline: perms.closeLeads ? (q) => declineQuoteAction.bind(null, lead.id, q) : undefined,
              remove: (q) => deleteQuoteAction.bind(null, lead.id, q),
            }}
          />
        ) : null}

        {/* Visits */}
        <section aria-labelledby="visits-h" className="rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
            <h2 id="visits-h" className="h2 flex items-center gap-2">
              Visits
              {upcomingAppts.length ? (
                <span className="num text-faint" style={{ fontWeight: 400 }}>
                  {upcomingAppts.length}
                </span>
              ) : null}
            </h2>
            {!appts.length ? <span className="text-[13px] text-faint">No visit booked yet.</span> : null}
          </div>
          {upcomingAppts.length || pastAppts.length ? (
            <ul className="divide-y divide-rule border-t border-line">
              {[...upcomingAppts, ...pastAppts].map((a) => (
                <ApptRow key={a.id} appt={a} now={nowDate} tz={org.timezone} people={people} techOptions={techOptions} canText={Boolean(lead.phone) && !optedOut && settings.texting.live} onWay={onWay.get(a.id)} />
              ))}
            </ul>
          ) : null}
          {showReview && hasFeature(org, "reviews") ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[14px]">
              <span className="text-muted">
                {reviewAsked
                  ? `Asked for a review on ${new Intl.DateTimeFormat("en-US", { timeZone: org.timezone, month: "short", day: "numeric" }).format(new Date(reviewAsked))}.`
                  : reviewDue
                    ? `Review request goes out ${fmtDue(reviewDue, nowDate, org.timezone)}.`
                    : "Job done? You can ask this customer for a review."}
              </span>
              {!reviewAsked && !reviewDue ? (
                <form action={requestReviewAction.bind(null, lead.id)}>
                  <SubmitButton className="btn-secondary btn-sm" pending="Sending…">Ask for a review now</SubmitButton>
                </form>
              ) : null}
            </div>
          ) : null}
          {lead.status !== "lost" && hasFeature(org, "schedule") ? (
            <details key={`book-${appts.length}`} className="group border-t border-line">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-[14px] text-ink hover:bg-paper [&::-webkit-details-marker]:hidden" style={{ fontWeight: 500 }}>
                <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full bg-[#d9f1ef] text-[#0f6e66]">
                  <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M7 2.5v9M2.5 7h9" />
                  </svg>
                </span>
                Book a visit
              </summary>
              <div className="border-t border-line px-5 py-4">
                <ApptForm
                  idPrefix="v"
                  action={addAppointmentAction.bind(null, lead.id)}
                  days={dayPresets(nowDate, org.timezone)}
                  defaultTech={lead.assigned_to ?? ""}
                  defaultKind={lead.service_type === "replacement" ? "estimate" : lead.service_type === "maintenance" ? "maintenance" : "service"}
                  canText={canText}
                  cantTextReason={cantTextReason}
                  kinds={APPT_KINDS.map((k) => ({ value: k as string, label: APPT_LABEL[k], icon: <ApptKindIcon kind={k} /> }))}
                  people={techOptions}
                />
              </div>
            </details>
          ) : null}
        </section>

        {/* Follow-ups */}
        <section aria-labelledby="fu-h" className="rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
            <h2 id="fu-h" className="h2 flex items-center gap-2">
              Follow-ups
              {openTasks.length ? (
                <span className="num text-faint" style={{ fontWeight: 400 }}>
                  {openTasks.length}
                </span>
              ) : null}
            </h2>
            {!openTasks.length && lead.status !== "booked" && lead.status !== "lost" ? (
              <span className="text-[13px] text-faint">Nothing scheduled. Add the next step so it doesn&apos;t slip.</span>
            ) : null}
          </div>
          {openTasks.length || doneTasks.length ? (
            <ul className="divide-y divide-rule border-t border-line">
              {openTasks.map((t) => (
                <TaskRow key={t.id} task={t} now={nowDate} tz={org.timezone} people={people} presets={presets} />
              ))}
              {doneTasks.map((t) => (
                <TaskRow key={t.id} task={t} now={nowDate} tz={org.timezone} people={people} presets={presets} />
              ))}
            </ul>
          ) : null}
          <details className="group border-t border-line">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-[14px] text-ink hover:bg-paper [&::-webkit-details-marker]:hidden" style={{ fontWeight: 500 }}>
              <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full bg-[#dbe6fb] text-data">
                <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M7 2.5v9M2.5 7h9" />
                </svg>
              </span>
              Add follow-up
            </summary>
            <div className="border-t border-line px-5 py-4">
              <TaskForm
                action={bind(addTaskAction)}
                presets={presets}
                defaultAssignee={lead.assigned_to ?? membership.user_id}
                kinds={TASK_KINDS.map((k) => ({ value: k as string, label: TASK_LABEL[k], icon: <TaskKindIcon kind={k} /> }))}
                people={[
                  { value: "", label: "Anyone on the team", icon: <AssigneeAvatar person={null} size={20} showEmpty /> },
                  ...Object.values(people).map((p) => ({ value: p.id, label: p.name, icon: <AssigneeAvatar person={p} size={20} /> })),
                ]}
              />
            </div>
          </details>
        </section>

          <ReviewPanel
            lead={lead}
            tz={org.timezone}
            title={title}
            priority={priority}
            firstReplyMs={since(lead.first_response_at)}
            firstHumanMs={since(lead.first_human_contact_at)}
            firstHumanWho={firstHumanWho}
            calls={calls ?? []}
            jobs={jobs ?? []}
            orgPaused={org.automation_paused}
            canDelete={perms.deleteLeads}
            otherEnquiries={Math.max(0, siblings.length - 1)}
            consentBy={consentStaff ? { name: nameOf(consentStaff) ?? "someone on your team" } : null}
            actions={{
              details: bind(updateLeadDetails),
              toggleAutomation: setAutomationAction.bind(null, lead.id, lead.automation === "active" ? "paused" : "active"),
              remove: deleteLeadAction.bind(null, lead.id),
              recordConsent: recordConsentAction.bind(null, lead.id),
              undoConsent: undoConsentAction.bind(null, lead.id),
            }}
          />
        </div>
      </div>
    </div>
  );
}
