import Link from "next/link";
import { LockedPage } from "@/components/locked";
import { hasFeature } from "@/lib/plan-gates";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import type { Appointment, Lead } from "@/lib/types";
import { EmptyState, PageHeader, SegmentedLinks, StatTiles, fmtPhone } from "@/components/ui";
import { settingsOf } from "@/lib/workflows/engine";
import { onTheWay } from "@/lib/workflows/on-my-way";
import { dateToZonedInput, zonedInputToDate } from "@/lib/workflows/rules";
import { AssigneeAvatar, toPeople } from "../leads/_components/shared";
import { ApptRow } from "./_components/appt-row";
import { dayKey, dayLabel } from "./_components/appt-bits";

export const metadata: Metadata = { title: "Schedule" };

const TileIcon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const { org, user, perms } = await requireMember();
  if (!hasFeature(org, "schedule")) return <LockedPage title="Schedule" feature="schedule" />;
  const { who: whoParam } = await searchParams;
  const who = whoParam === "mine" ? "mine" : "all";
  const db = adminDb();
  const now = new Date();
  const tz = org.timezone;
  const today = dateToZonedInput(now, tz).slice(0, 10);
  const startOfToday = zonedInputToDate(`${today}T00:00`, tz)!;
  const weekEnd = new Date(startOfToday.getTime() + 7 * 86_400_000);
  const twoWeeksAgo = new Date(startOfToday.getTime() - 14 * 86_400_000);

  // Upcoming visits, plus past ones still waiting for an outcome (last two weeks).
  let q = db.from("appointments").select("*").eq("org_id", org.id).eq("status", "scheduled").gte("starts_at", twoWeeksAgo.toISOString()).order("starts_at", { ascending: true }).limit(400);
  let doneQ = db.from("appointments").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "completed").gte("starts_at", new Date(startOfToday.getTime() - 7 * 86_400_000).toISOString());
  if (who === "mine") {
    q = q.eq("technician_id", user.id);
    doneQ = doneQ.eq("technician_id", user.id);
  }
  const [{ data: rows }, { count: doneWeek }, { data: memberRows }] = await Promise.all([q, doneQ, db.from("memberships").select("user_id, full_name, email").eq("org_id", org.id)]);
  let appts = (rows ?? []) as Appointment[];
  const people = toPeople(memberRows ?? []);
  const techOptions = [
    { value: "", label: "No one yet", icon: <AssigneeAvatar person={null} size={20} showEmpty /> },
    ...Object.values(people).map((p) => ({ value: p.id, label: p.name, icon: <AssigneeAvatar person={p} size={20} /> })),
  ];

  const leadIds = [...new Set(appts.map((a) => a.lead_id))];
  const { data: leadRows } = leadIds.length
    ? await db.from("leads").select("id, name, phone, email, address, assigned_to, automation").in("id", leadIds)
    : { data: [] as Array<Pick<Lead, "id" | "name" | "phone" | "email" | "address" | "assigned_to" | "automation">> };
  if (!perms.allLeads) {
    const visible = new Set((leadRows ?? []).filter((l) => canSeeLead(perms, user.id, l)).map((l) => l.id));
    appts = appts.filter((a) => a.technician_id === user.id || visible.has(a.lead_id));
  }
  const texting = settingsOf(org).texting.live;
  const onWay = await onTheWay(org.id, appts.filter((a) => dayKey(a.starts_at, tz) === today));
  const leads = new Map((leadRows ?? []).map((l) => [l.id, { id: l.id, name: l.name || fmtPhone(l.phone) || l.email || "Unknown caller", address: l.address, phone: l.phone, canText: texting && Boolean(l.phone) && l.automation !== "stopped" }]));

  const needsOutcome = appts.filter((a) => new Date(a.ends_at).getTime() < now.getTime());
  const upcoming = appts.filter((a) => new Date(a.ends_at).getTime() >= now.getTime());
  const todays = upcoming.filter((a) => dayKey(a.starts_at, tz) === today);
  const thisWeek = upcoming.filter((a) => new Date(a.starts_at) < weekEnd);
  const noTech = upcoming.filter((a) => !a.technician_id);

  // Group upcoming visits by day.
  const byDay = new Map<string, Appointment[]>();
  for (const a of upcoming) {
    const k = dayKey(a.starts_at, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }

  const list = (items: Appointment[], showDay: boolean) => (
    <ul className="divide-y divide-rule rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      {items.map((a) => (
        <ApptRow key={a.id} appt={a} now={now} tz={tz} people={people} techOptions={techOptions} lead={leads.get(a.lead_id)} canText={leads.get(a.lead_id)?.canText} onWay={onWay.get(a.id)} showDay={showDay} />
      ))}
    </ul>
  );

  return (
    <div>
      <PageHeader
        title="Schedule"
        finding={
          needsOutcome.length ? (
            <>
              <span className="text-negative" style={{ fontWeight: 500 }}>
                {needsOutcome.length} past {needsOutcome.length === 1 ? "visit needs" : "visits need"} an outcome
              </span>
              {` · ${todays.length} today · ${thisWeek.length} this week`}
            </>
          ) : upcoming.length ? (
            `${todays.length} ${todays.length === 1 ? "visit" : "visits"} today · ${thisWeek.length} in the next 7 days`
          ) : (
            "Nothing booked. Book visits from any lead."
          )
        }
        actions={
          <SegmentedLinks
            label="Whose visits"
            items={[
              { href: "/schedule", label: "Everyone", active: who === "all" },
              { href: "/schedule?who=mine", label: "Mine", active: who === "mine" },
            ]}
          />
        }
      />

      <div className="space-y-8">
        <StatTiles
          items={[
            { label: "Today", tone: todays.length ? "new" : "calm", icon: <TileIcon d="M2.5 6.5h11M5.5 1.5v3M10.5 1.5v3M3.5 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />, value: todays.length, hint: "Visits booked today" },
            { label: "Next 7 days", tone: "calm", icon: <TileIcon d="M3 8h9M9 4.5 12.5 8 9 11.5" />, value: thisWeek.length, hint: "Including today" },
            { label: "No technician", tone: noTech.length ? "wait" : "calm", icon: <TileIcon d="M8 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 14.5a5.5 5.5 0 0 1 11 0" />, value: noTech.length, hint: noTech.length ? "Pick who's going" : "Everyone's covered" },
            { label: "Done this week", tone: doneWeek ? "money" : "calm", icon: <TileIcon d="m3.5 8.5 3 3 6-7" />, value: doneWeek ?? 0, hint: "Visits completed" },
          ]}
        />

        {needsOutcome.length ? (
          <section aria-label="Needs an outcome">
            <h2 className="h2 mb-3 flex items-center gap-2">
              <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-negative" />
              Needs an outcome
              <span className="num text-faint" style={{ fontWeight: 400 }}>
                {needsOutcome.length}
              </span>
            </h2>
            {list(needsOutcome, true)}
          </section>
        ) : null}

        {upcoming.length ? (
          [...byDay.entries()].map(([k, items]) => (
            <section key={k} aria-label={dayLabel(items[0].starts_at, now, tz)}>
              <h2 className="h2 mb-3 flex items-center gap-2">
                <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${k === today ? "bg-[#0f6e66]" : "bg-control"}`} />
                {dayLabel(items[0].starts_at, now, tz)}
                {k === today || dayLabel(items[0].starts_at, now, tz) === "Tomorrow" ? (
                  <span className="text-[14px] text-faint" style={{ fontWeight: 400 }}>
                    {new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "short", day: "numeric" }).format(new Date(items[0].starts_at))}
                  </span>
                ) : null}
                <span className="num text-faint" style={{ fontWeight: 400 }}>
                  {items.length}
                </span>
              </h2>
              {list(items, false)}
            </section>
          ))
        ) : !needsOutcome.length ? (
          <EmptyState
            title="No visits booked"
            action={
              <Link href="/leads" className="btn-secondary btn-sm">
                Go to leads
              </Link>
            }
          >
            Open a lead and use “Book a visit” to put it on the calendar with an arrival window and a technician. The technician gets an alert, and the customer can get a confirmation and a reminder the day before.
          </EmptyState>
        ) : null}
      </div>
    </div>
  );
}
