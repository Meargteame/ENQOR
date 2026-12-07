import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { adminDb } from "@/lib/supabase/admin";
import type { Lead, Task } from "@/lib/types";
import { EmptyState, PageHeader, SegmentedLinks, StatTiles, fmtPhone } from "@/components/ui";
import { toPeople } from "../leads/_components/shared";
import { TaskRow } from "./_components/task-row";
import { duePresets, dueState } from "./_components/task-bits";

export const metadata: Metadata = { title: "Tasks" };

const TileIcon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const { org, user, perms } = await requireMember();
  const { who: whoParam } = await searchParams;
  const who = whoParam === "all" ? "all" : "mine";
  const db = adminDb();
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  let openQ = db.from("tasks").select("*").eq("org_id", org.id).is("done_at", null).order("due_at", { ascending: true }).limit(500);
  let doneQ = db.from("tasks").select("*").eq("org_id", org.id).gte("done_at", weekAgo).eq("outcome", "done").order("done_at", { ascending: false }).limit(20);
  if (who === "mine") {
    // Mine = assigned to me, plus follow-ups nobody owns (someone has to pick them up).
    openQ = openQ.or(`assigned_to.eq.${user.id},assigned_to.is.null`);
    doneQ = doneQ.eq("done_by", user.id);
  }
  const [{ data: openRows }, { data: doneRows }, { data: memberRows }] = await Promise.all([
    openQ,
    doneQ,
    db.from("memberships").select("user_id, full_name, email").eq("org_id", org.id),
  ]);
  let open = (openRows ?? []) as Task[];
  let done = (doneRows ?? []) as Task[];
  const people = toPeople(memberRows ?? []);

  const leadIds = [...new Set([...open, ...done].map((t) => t.lead_id))];
  const { data: leadRows } = leadIds.length
    ? await db.from("leads").select("id, name, phone, email, assigned_to").in("id", leadIds)
    : { data: [] as Array<Pick<Lead, "id" | "name" | "phone" | "email" | "assigned_to">> };
  if (!perms.allLeads) {
    const visible = new Set((leadRows ?? []).filter((l) => canSeeLead(perms, user.id, l)).map((l) => l.id));
    const ok = (t: Task) => t.assigned_to === user.id || visible.has(t.lead_id);
    open = open.filter(ok);
    done = done.filter(ok);
  }
  const leadName = new Map((leadRows ?? []).map((l) => [l.id, l.name || fmtPhone(l.phone) || l.email || "Unknown caller"]));

  const overdue = open.filter((t) => dueState(t.due_at, now, org.timezone) === "overdue");
  const today = open.filter((t) => dueState(t.due_at, now, org.timezone) === "today");
  const later = open.filter((t) => dueState(t.due_at, now, org.timezone) === "later");
  const presets = duePresets(now, org.timezone);

  const group = (title: string, tone: string, items: Task[], emptyText?: string) =>
    items.length || emptyText ? (
      <section aria-label={title}>
        <h2 className="h2 mb-3 flex items-center gap-2">
          <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${tone}`} />
          {title}
          <span className="num text-faint" style={{ fontWeight: 400 }}>
            {items.length}
          </span>
        </h2>
        {items.length ? (
          <ul className="divide-y divide-rule rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
            {items.map((t) => (
              <TaskRow key={t.id} task={t} now={now} tz={org.timezone} people={people} lead={{ id: t.lead_id, name: leadName.get(t.lead_id) ?? "Lead" }} presets={presets} />
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-faint">{emptyText}</p>
        )}
      </section>
    ) : null;

  return (
    <div>
      <PageHeader
        title="Tasks"
        finding={
          overdue.length ? (
            <>
              <span className="text-negative" style={{ fontWeight: 500 }}>
                {overdue.length} overdue
              </span>
              {` · ${today.length} due today · ${later.length} coming up`}
            </>
          ) : open.length ? (
            `Nothing overdue · ${today.length} due today · ${later.length} coming up`
          ) : (
            "No follow-ups scheduled. Add one from any lead."
          )
        }
        actions={
          <SegmentedLinks
            label="Whose tasks"
            items={[
              { href: "/tasks", label: "Mine", active: who === "mine" },
              { href: "/tasks?who=all", label: "Everyone", active: who === "all" },
            ]}
          />
        }
      />

      <div className="space-y-8">
        <StatTiles
          items={[
            { label: "Overdue", tone: overdue.length ? "late" : "calm", icon: <TileIcon d="M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z" />, value: overdue.length, hint: overdue.length ? "Past their due time" : "All caught up" },
            { label: "Due today", tone: today.length ? "wait" : "calm", icon: <TileIcon d="M2.5 6.5h11M5.5 1.5v3M10.5 1.5v3M3.5 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />, value: today.length, hint: "Still to do today" },
            { label: "Coming up", tone: "new", icon: <TileIcon d="M3 8h9M9 4.5 12.5 8 9 11.5" />, value: later.length, hint: "Scheduled for later" },
            { label: "Done this week", tone: done.length ? "money" : "calm", icon: <TileIcon d="m3.5 8.5 3 3 6-7" />, value: done.length, hint: who === "mine" ? "By you" : "By the team" },
          ]}
        />

        {open.length || done.length ? (
          <>
            {group("Overdue", "bg-negative", overdue)}
            {group("Today", "bg-wait", today, "Nothing else due today.")}
            {group("Coming up", "bg-data", later)}
            {group("Recently done", "bg-positive", done)}
          </>
        ) : (
          <EmptyState
            title="No follow-ups yet"
            action={
              <Link href="/leads" className="btn-secondary btn-sm">
                Go to leads
              </Link>
            }
          >
            Open a lead and use “Add follow-up” to schedule a call back, a quote or a check-in. You&apos;ll get a reminder when it&apos;s due.
          </EmptyState>
        )}
      </div>
    </div>
  );
}
