import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings } from "@/lib/settings";
import { DECLINE_LABEL, type Lead, type Quote } from "@/lib/types";
import { EmptyState, PageHeader, SegmentedLinks, StatTiles, fmtPhone, money } from "@/components/ui";
import { exactPrice } from "@/lib/quote-page-rules";
import { quoteHigh, quoteLow, quoteNeedsNudge } from "@/lib/workflows/rules";
import { AssigneeAvatar, toPeople, type Person } from "../leads/_components/shared";
import { QuoteIcon, ageDays, daysLeft, fmtDay, plural } from "./_components/quote-bits";

export const metadata: Metadata = { title: "Quotes" };

const DAY = 86_400_000;

const TileIcon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

type Row = {
  q: Quote;
  lead: Pick<Lead, "id" | "name" | "phone" | "email" | "assigned_to">;
  name: string;
  age: number;
  left: number | null;
  nudge: boolean;
  low: number | null;
  high: number | null;
};

/** Lanes by age since the quote went out. Expired quotes get their own lane: they can still say yes. */
const LANES = [
  { key: "week", label: "This week", hint: "0–6 days", dot: "bg-positive", test: (r: Row) => r.q.status === "sent" && r.age < 7 },
  { key: "two", label: "Last week", hint: "7–13 days", dot: "bg-wait", test: (r: Row) => r.q.status === "sent" && r.age >= 7 && r.age < 14 },
  { key: "older", label: "Older", hint: "14+ days", dot: "bg-negative", test: (r: Row) => r.q.status === "sent" && r.age >= 14 },
  { key: "expired", label: "Expired", hint: "Past the valid-until date", dot: "bg-control", test: (r: Row) => r.q.status === "expired" },
] as const;

function range(r: Row) {
  if (r.low == null) return "No price";
  return r.low === r.high ? exactPrice(r.low) : `${exactPrice(r.low)}–${exactPrice(r.high ?? r.low)}`;
}

function Card({ r, person, tz }: { r: Row; person: Person | null; tz: string }) {
  return (
    <li>
      <Link
        href={`/leads/${r.lead.id}#quotes-h`}
        className={`block rounded-[14px] bg-surface px-3.5 py-3 transition-shadow ${
          r.nudge
            ? "shadow-[0_0_0_1px_var(--color-line),inset_3px_0_0_var(--color-wait)] hover:shadow-[0_0_0_1px_var(--color-control),inset_3px_0_0_var(--color-wait),0_6px_16px_-10px_rgba(37,37,37,0.35)]"
            : "shadow-[0_0_0_1px_var(--color-line)] hover:shadow-[0_0_0_1px_var(--color-control),0_6px_16px_-10px_rgba(37,37,37,0.35)]"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[14px] text-ink" style={{ fontWeight: 600 }}>
              {r.name}
            </div>
            <div className="truncate text-[12px] text-muted">{r.q.title}</div>
          </div>
          <AssigneeAvatar person={person} size={22} showEmpty />
        </div>
        <div className="mt-2 flex items-end justify-between gap-2">
          <span className="num text-[16px] text-ink" style={{ fontWeight: 600 }}>
            {range(r)}
          </span>
          <span className="num text-[12px] text-faint">{r.age === 0 ? "today" : `${plural(r.age, "day")} ago`}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {r.q.responded_at ? (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-positive-bg px-2 text-[11px] text-positive" style={{ fontWeight: 500 }}>
              Replied {fmtDay(r.q.responded_at, tz)}
            </span>
          ) : null}
          {r.nudge ? (
            <span className="inline-flex h-5 items-center rounded-full bg-warning-bg px-2 text-[11px] text-warning" style={{ fontWeight: 600 }}>
              Needs a nudge
            </span>
          ) : null}
          {r.q.status === "sent" && r.left != null && r.left <= 7 ? (
            <span className="num inline-flex h-5 items-center rounded-full bg-negative-bg px-2 text-[11px] text-negative" style={{ fontWeight: 500 }}>
              {r.left <= 0 ? "Expires today" : `Expires in ${plural(r.left, "day")}`}
            </span>
          ) : null}
          {r.q.status === "expired" ? (
            <span className="num inline-flex h-5 items-center rounded-full bg-raised px-2 text-[11px] text-muted">Expired {fmtDay(r.q.expires_at, tz)}</span>
          ) : null}
        </div>
      </Link>
    </li>
  );
}

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const { org, user, perms } = await requireMember();
  const { who: whoParam } = await searchParams;
  const who = whoParam === "mine" ? "mine" : "all";
  const settings = resolveSettings(org.settings);
  const db = adminDb();
  const now = new Date();
  const tz = org.timezone;
  const monthAgo = new Date(now.getTime() - 30 * DAY).toISOString();

  const [{ data: openRows }, { data: closedRows }, { data: memberRows }] = await Promise.all([
    db.from("quotes").select("*").eq("org_id", org.id).in("status", ["sent", "expired"]).order("sent_at", { ascending: true }).limit(500),
    db.from("quotes").select("*").eq("org_id", org.id).in("status", ["accepted", "declined"]).gte("decided_at", monthAgo).order("decided_at", { ascending: false }).limit(200),
    db.from("memberships").select("user_id, full_name, email").eq("org_id", org.id),
  ]);
  const people = toPeople(memberRows ?? []);
  const all = [...((openRows ?? []) as Quote[]), ...((closedRows ?? []) as Quote[])];
  const leadIds = [...new Set(all.map((q) => q.lead_id))];
  const [{ data: leadRows }, { data: touchRows }] = leadIds.length
    ? await Promise.all([
        db.from("leads").select("id, name, phone, email, assigned_to").in("id", leadIds),
        db
          .from("lead_events")
          .select("lead_id, created_at")
          .in("lead_id", leadIds)
          .in("type", ["contact_attempt", "manual_sms"])
          .not("actor_user_id", "is", null)
          .order("created_at", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }];
  const leads = new Map(((leadRows ?? []) as Row["lead"][]).map((l) => [l.id, l]));
  const lastTouch = new Map<string, string>();
  for (const t of (touchRows ?? []) as Array<{ lead_id: string; created_at: string }>) if (!lastTouch.has(t.lead_id)) lastTouch.set(t.lead_id, t.created_at);

  const toRow = (q: Quote): Row | null => {
    const lead = leads.get(q.lead_id);
    if (!lead || !canSeeLead(perms, user.id, lead)) return null;
    return {
      q,
      lead,
      name: lead.name || fmtPhone(lead.phone) || lead.email || "Unknown caller",
      age: ageDays(q.sent_at, now),
      left: daysLeft(q, now),
      nudge: quoteNeedsNudge(q, lastTouch.get(q.lead_id) ?? null, now, settings.quotes.nudgeDays),
      low: quoteLow(q.options),
      high: quoteHigh(q.options),
    };
  };
  const mine = (r: Row) => who === "all" || r.lead.assigned_to === user.id;
  const open = ((openRows ?? []) as Quote[]).map(toRow).filter((r): r is Row => Boolean(r)).filter(mine);
  const closed = ((closedRows ?? []) as Quote[]).map(toRow).filter((r): r is Row => Boolean(r)).filter(mine);

  const live = open.filter((r) => r.q.status === "sent");
  const atStake = live.reduce((s, r) => s + (r.low ?? 0), 0);
  const nudges = live.filter((r) => r.nudge);
  const expiringSoon = live.filter((r) => r.left != null && r.left <= 7);
  const won = closed.filter((r) => r.q.status === "accepted" && r.q.decline_reason == null);
  const wonValue = won.reduce((s, r) => s + Number((r.q.chosen_option != null ? r.q.options[r.q.chosen_option]?.amount : r.low) ?? 0), 0);
  const lostRows = closed.filter((r) => r.q.status === "declined" && r.q.decline_reason !== "replaced");

  // Inside a lane: the ones that need a nudge first, then oldest first.
  const lanes = LANES.map((l) => {
    const items = open.filter(l.test).sort((a, b) => Number(b.nudge) - Number(a.nudge) || b.age - a.age);
    return { ...l, items, value: items.reduce((s, r) => s + (r.low ?? 0), 0) };
  });

  return (
    <div>
      <PageHeader
        title="Quotes"
        finding={
          live.length ? (
            <>
              {nudges.length ? (
                <span className="text-warning" style={{ fontWeight: 500 }}>
                  {plural(nudges.length, "quote")} {nudges.length === 1 ? "needs" : "need"} a nudge
                </span>
              ) : (
                "Every open quote has been touched recently"
              )}
              {` · ${money(atStake)} waiting on an answer`}
            </>
          ) : (
            "No open quotes right now."
          )
        }
        actions={
          <SegmentedLinks
            label="Whose quotes"
            items={[
              { href: "/quotes", label: "Everyone", active: who === "all" },
              { href: "/quotes?who=mine", label: "Mine", active: who === "mine" },
            ]}
          />
        }
      />

      <div className="space-y-8">
        <StatTiles
          items={[
            {
              label: "Waiting on an answer",
              tone: "money",
              icon: <TileIcon d="M8 2v12M11 4.5c-.6-.9-1.7-1.4-3-1.4-1.8 0-3 .9-3 2.1 0 2.9 6 1.6 6 4.6 0 1.3-1.3 2.2-3 2.2-1.4 0-2.6-.6-3.2-1.6" />,
              value: money(atStake),
              hint: `${plural(live.length, "open quote")}, lowest option each`,
            },
            {
              label: "Needs a nudge",
              tone: nudges.length ? "wait" : "calm",
              icon: <TileIcon d="M8 2.5a4 4 0 0 0-4 4v2.7L2.8 11.5h10.4L12 9.2V6.5a4 4 0 0 0-4-4ZM6.5 13.5a1.6 1.6 0 0 0 3 0" />,
              value: nudges.length,
              hint: `No reply and no call in ${plural(settings.quotes.nudgeDays, "day")}`,
            },
            {
              label: "Expiring this week",
              tone: expiringSoon.length ? "late" : "calm",
              icon: <TileIcon d="M8 4.5V8l2.2 1.6M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z" />,
              value: expiringSoon.length,
              hint: expiringSoon.length ? "Call before they lapse" : "Nothing about to lapse",
            },
            {
              label: "Won in 30 days",
              tone: won.length ? "money" : "calm",
              icon: <TileIcon d="m3.5 8.5 3 3 6-7" />,
              value: won.length,
              hint: won.length
                ? `${money(wonValue)} booked${lostRows.length ? ` · ${lostRows.length} declined` : ""}`
                : lostRows.length
                  ? `${plural(lostRows.length, "quote")} declined`
                  : "Nothing decided yet",
            },
          ]}
        />

        {open.length ? (
          <section aria-label="Open quotes by age" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {lanes.map((l) => (
              <div key={l.key} className="min-w-0 rounded-[18px] bg-paper/70 p-2.5 shadow-[inset_0_0_0_1px_var(--color-line)]">
                <div className={`flex items-baseline justify-between gap-2 px-1.5 pt-1 ${l.items.length ? "pb-2.5" : "pb-1 md:pb-2.5"}`}>
                  <h2 className="flex items-center gap-2 text-[14px] text-ink" style={{ fontWeight: 600 }}>
                    <span aria-hidden className={`h-2 w-2 rounded-full ${l.dot}`} />
                    {l.label}
                    <span className="num text-faint" style={{ fontWeight: 400 }}>
                      {l.items.length}
                    </span>
                  </h2>
                  <span className="num text-[12px] text-muted">{l.items.length ? money(l.value) : l.hint}</span>
                </div>
                {l.items.length ? (
                  <ul className="space-y-2">
                    {l.items.map((r) => (
                      <Card key={r.q.id} r={r} tz={tz} person={r.lead.assigned_to ? (people[r.lead.assigned_to] ?? null) : null} />
                    ))}
                  </ul>
                ) : (
                  <p className="hidden rounded-[14px] border border-dashed border-control px-3 py-5 text-center text-[13px] text-faint md:block">None</p>
                )}
              </div>
            ))}
          </section>
        ) : (
          <EmptyState
            title={who === "mine" ? "None of your leads have an open quote" : "No open quotes"}
            action={
              <Link href="/leads" className="btn-secondary btn-sm">
                Go to leads
              </Link>
            }
          >
            Open a lead and use “Add a quote” to record what you sent, with up to three options. ENQOR tracks its age and expiry, flags the ones that go quiet, and sends the follow-ups.
          </EmptyState>
        )}

        {closed.length ? (
          <section aria-labelledby="closed-h">
            <h2 id="closed-h" className="h2 mb-3 flex items-center gap-2">
              Decided in the last 30 days
              <span className="num text-faint" style={{ fontWeight: 400 }}>
                {closed.length}
              </span>
            </h2>
            <ul className="divide-y divide-rule rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
              {closed.slice(0, 12).map((r) => {
                const chosen = r.q.chosen_option != null ? r.q.options[r.q.chosen_option] : null;
                const yes = r.q.status === "accepted";
                return (
                  <li key={r.q.id}>
                    <Link href={`/leads/${r.lead.id}#quotes-h`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper sm:px-5">
                      <QuoteIcon size={26} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] text-ink" style={{ fontWeight: 500 }}>
                          {r.name} <span className="text-muted" style={{ fontWeight: 400 }}>· {r.q.title}</span>
                        </div>
                        <div className="truncate text-[12px] text-faint">
                          {yes
                            ? `Said yes ${fmtDay(r.q.decided_at, tz)}${chosen ? ` · ${chosen.label}` : ""}`
                            : `Said no ${fmtDay(r.q.decided_at, tz)} · ${r.q.decline_reason ? DECLINE_LABEL[r.q.decline_reason] : "No reason"}`}
                        </div>
                      </div>
                      <span className={`num flex-none text-[14px] ${yes ? "text-positive" : "text-faint line-through"}`} style={{ fontWeight: 600 }}>
                        {yes && chosen?.amount != null ? exactPrice(chosen.amount) : range(r)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
