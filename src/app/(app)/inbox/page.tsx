import Link from "next/link";
import type { Metadata } from "next";
import { CallButton } from "@/components/call-button";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, PageHeader, SegmentedLinks, StatusBadge, fmtPhone } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { INBOX_DAYS, inboxThreads, type Thread } from "@/lib/inbox";
import { shortAge } from "@/lib/inbox-rules";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import { sourceInText, type Lead } from "@/lib/types";
import { addNoteAction, finishConversationAction, logAttemptAction, sendSmsAction } from "../actions";
import { Composer } from "../leads/[id]/_components/composer";
import { Conversation } from "../leads/[id]/_components/conversation";
import { AssigneeAvatar, leadName, toPeople } from "../leads/_components/shared";
import { buildTimeline } from "../leads/_lib/timeline";
import { AutoRefresh } from "./_components/auto-refresh";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ show?: string; c?: string }> }) {
  const { org, user, perms } = await requireMember();
  const { show, c } = await searchParams;
  const all = show === "all";
  const db = adminDb();
  const [threads, { data: members }] = await Promise.all([
    inboxThreads(org.id, perms, user.id, !all),
    db.from("memberships").select("user_id, full_name, email, phone").eq("org_id", org.id),
  ]);
  const people = toPeople(members ?? []);
  const now = Date.now();
  const href = (id?: string) => `/inbox${all || id ? "?" : ""}${[all ? "show=all" : "", id ? `c=${id}` : ""].filter(Boolean).join("&")}`;

  // Wide screens open the first conversation; phones show the list until one is tapped.
  const picked = typeof c === "string" && /^[0-9a-f-]{36}$/i.test(c) ? c : null;
  const openId = picked ?? threads[0]?.lead.id ?? null;
  const { data: leadRow } = openId ? await db.from("leads").select("*").eq("id", openId).eq("org_id", org.id).maybeSingle() : { data: null };
  const lead = leadRow && canSeeLead(perms, user.id, leadRow as Lead) ? (leadRow as Lead) : null;
  const [{ data: events }, { data: messages }] = lead
    ? await Promise.all([db.from("lead_events").select("*").eq("lead_id", lead.id).order("created_at"), db.from("messages").select("*").eq("lead_id", lead.id).order("created_at")])
    : [{ data: [] }, { data: [] }];
  const waiting = threads.find((t) => t.lead.id === lead?.id)?.waitingSince ?? null;
  const count = threads.filter((t) => t.waitingSince).length;

  return (
    <div>
      <AutoRefresh seconds={20} />
      <div className={picked ? "hidden xl:block" : ""}>
        <PageHeader
          title="Inbox"
          finding={count ? `${count} ${count === 1 ? "person is" : "people are"} waiting for a reply` : all ? `Calls, texts, emails and forms from the last ${INBOX_DAYS} days` : "Everyone has had an answer"}
          actions={
            <SegmentedLinks
              label="Which conversations"
              items={[
                { href: "/inbox", label: "Needs a reply", active: !all },
                { href: "/inbox?show=all", label: "All", active: all },
              ]}
            />
          }
        />
      </div>

      {!threads.length && !(picked && lead) ? (
        <EmptyState title={all ? "No conversations yet" : "Nobody is waiting"} action={all ? undefined : <Link href="/inbox?show=all" className="btn-secondary btn-sm">See all conversations</Link>}>
          {all ? "Missed calls, texts, emails and form enquiries show up here." : "When a customer calls, texts, emails or fills in your form, they stay here until someone on your team answers."}
        </EmptyState>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <nav aria-label="Conversations" className={`min-w-0 ${picked ? "hidden xl:block" : ""}`}>
            {threads.length ? (
              <ul className="divide-y divide-rule overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
                {threads.map((t) => (
                  <li key={t.lead.id}>
                    <Row thread={t} href={href(t.lead.id)} open={t.lead.id === lead?.id} now={now} owner={t.lead.assigned_to ? people[t.lead.assigned_to] ?? null : null} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-[18px] bg-paper px-4 py-5 text-[14px] text-muted">Nobody else is waiting.</p>
            )}
          </nav>

          {lead ? (
            <div className={`min-w-0 space-y-3 ${picked ? "" : "hidden xl:block"}`}>
              <Link href={href()} className="inline-flex text-[14px] text-muted hover:text-ink xl:hidden">← Inbox</Link>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 className="h2 truncate">{leadName(lead)}</h2>
                  <StatusBadge status={lead.status} />
                  {lead.urgency === "emergency" ? <Badge tone="negative">Urgent</Badge> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {waiting ? (
                    <form action={finishConversationAction.bind(null, lead.id)}>
                      <SubmitButton className="btn-secondary btn-sm" pending="Saving…">No reply needed</SubmitButton>
                    </form>
                  ) : null}
                  <Link href={`/leads/${lead.id}`} className="btn-secondary btn-sm">Open lead</Link>
                  {lead.phone ? <CallButton leadId={lead.id} phone={lead.phone} className="btn-primary btn-sm">Call <span className="num">{fmtPhone(lead.phone)}</span></CallButton> : null}
                </div>
              </div>
              <Conversation
                key={lead.id}
                leadId={lead.id}
                items={buildTimeline(events ?? [], messages ?? [], members ?? [])}
                createdAt={lead.created_at}
                tz={org.timezone}
                firstName={lead.name ? lead.name.split(" ")[0]! : leadName(lead)}
                enquiry={{ message: lead.message, source: sourceInText(lead.source) }}
                height="xl:h-[calc(100dvh-15rem)] xl:min-h-[28rem]"
                composer={
                  <Composer
                    firstName={lead.name?.split(" ")[0] ?? "them"}
                    placeholder={`Hi ${lead.name?.split(" ")[0] ?? "there"}, this is ${org.name}…`}
                    canText={Boolean(lead.phone) && lead.automation !== "stopped"}
                    cantTextReason={!lead.phone ? "No mobile number on this lead." : "They opted out of texts."}
                    photoAsk={photoAsk(lead.name)}
                    actions={{ text: sendSmsAction.bind(null, lead.id), note: addNoteAction.bind(null, lead.id), call: logAttemptAction.bind(null, lead.id) }}
                  />
                }
              />
            </div>
          ) : picked ? (
            <EmptyState title="This conversation isn't available" action={<Link href={href()} className="btn-secondary btn-sm">Back to the inbox</Link>}>
              It was deleted, or it belongs to someone else.
            </EmptyState>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Row({ thread: t, href, open, now, owner }: { thread: Thread; href: string; open: boolean; now: number; owner: ReturnType<typeof toPeople>[string] | null }) {
  const urgent = t.lead.urgency === "emergency" && t.waitingSince;
  const since = t.waitingSince ?? t.lastAt;
  return (
    <Link href={href} scroll={false} aria-current={open ? "true" : undefined} className={`flex gap-3 px-4 py-3 transition-colors ${open ? "xl:bg-paper" : "hover:bg-paper"}`}>
      <span aria-hidden className={`mt-2 h-2 w-2 flex-none rounded-full ${!t.waitingSince ? "bg-transparent" : urgent ? "bg-negative" : "bg-wait"}`} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-[14px] text-ink" style={{ fontWeight: t.waitingSince ? 600 : 400 }}>{leadName(t.lead)}</span>
          <span className={`num flex-none text-[12px] ${urgent ? "text-negative" : "text-faint"}`}>{t.waitingSince ? <span className="sr-only">Waiting </span> : null}{shortAge(now - new Date(since).getTime())}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span className={`min-w-0 flex-1 truncate text-[13px] ${t.waitingSince ? "text-muted" : "text-faint"}`}>{t.preview}</span>
          {owner ? <AssigneeAvatar person={owner} size={18} /> : null}
        </span>
      </span>
    </Link>
  );
}

const photoAsk = (name: string | null) => `Hi ${name?.split(" ")[0] ?? "there"}, could you text us a photo of the unit and the label on it? It helps us bring the right parts.`;
