import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { EmptyState, PageHeader, SegmentedLinks } from "@/components/ui";
import { AssigneeAvatar, toPeople } from "../../leads/_components/shared";

export const metadata: Metadata = { title: "Change history" };

const LIMIT = 150;

type Entry = {
  id: number;
  actor_user_id: string | null;
  actor_label: string | null;
  action: string;
  target_id: string | null;
  summary: string;
  changes: Record<string, [unknown, unknown]>;
  created_at: string;
};

const FILTERS = [
  { key: "all", label: "Everything", actions: null },
  { key: "settings", label: "Settings", actions: ["settings.changed"] },
  { key: "team", label: "Team", actions: ["team.invited", "team.updated", "team.removed"] },
  { key: "deleted", label: "Deletions", actions: ["lead.deleted", "team.removed"] },
  { key: "customers", label: "Customers", actions: ["customer.updated", "customer.imported", "winback.changed", "plan.changed"] },
] as const;

/** What each kind of entry looks like: tile colour and icon path. */
const KIND: Record<string, { tile: string; d: string; label: string }> = {
  "settings.changed": { tile: "bg-[#efebe3] text-[#4a4545]", d: "M3 4.5h6M11.5 4.5H13M3 8h2M7.5 8H13M3 11.5h7M12.5 11.5h.5M9 3v3M5 6.5v3M10 10v3", label: "Settings" },
  "team.invited": { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M6.5 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2 13.5a4.5 4.5 0 0 1 9 0M12.5 5v4M10.5 7h4", label: "Team" },
  "team.updated": { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M6.5 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2 13.5a4.5 4.5 0 0 1 9 0", label: "Team" },
  "team.removed": { tile: "bg-negative-bg text-negative", d: "M6.5 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2 13.5a4.5 4.5 0 0 1 9 0M10.5 7h4", label: "Team" },
  "lead.deleted": { tile: "bg-negative-bg text-negative", d: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5", label: "Deleted" },
  "customer.updated": { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M3 7.5 8 3.5l5 4V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z", label: "Customer" },
};

/** Plain names for the settings people change most; anything else is spelled out from its key. */
const FIELD: Record<string, string> = {
  name: "Business name",
  timezone: "Time zone",
  office_phone: "Office phone",
  sms_number: "Texting number",
  email_from: "Email sender",
  automation_paused: "Emergency stop",
  "settings.slaMinutes": "Response target (minutes)",
  "settings.maxFollowupSmsPerDay": "Follow-up texts per day",
  "settings.noSundayFollowups": "No follow-ups on Sundays",
  "settings.quietHours.start": "Quiet hours start",
  "settings.quietHours.end": "Quiet hours end",
  "settings.assignment.mode": "Automatic assignment",
  "settings.emergencyKeywords": "Urgent words",
  "settings.calls.keyCheck": "New callers press a key",
  "settings.quotes.validDays": "Quotes valid for (days)",
  "settings.quotes.nudgeDays": "Quote nudge after (days)",
  "settings.weeklySummary.enabled": "Weekly email",
  "settings.roi.monthlyCost": "What you pay per month",
  "settings.escalation.steps": "Escalation steps",
  "settings.escalation.replies.enabled": "Escalate unanswered replies",
  "settings.escalation.replies.minutes": "Reply escalation after (minutes)",
  "settings.onCall.useSchedule": "Weekly on-call schedule",
  "settings.staff.allLeads": "Staff see every lead",
  "settings.staff.reports": "Staff open Reports and see revenue",
  "settings.staff.closeLeads": "Staff mark leads booked or lost",
  "settings.staff.editCustomers": "Staff edit customer records",
  "settings.staff.deleteLeads": "Staff delete leads",
  "settings.sequences.newLead.enabled": "New-enquiry follow-ups",
  "settings.sequences.newLead.steps": "New-enquiry follow-up steps",
  "settings.sequences.quoteSent.enabled": "Quote follow-ups",
  "settings.sequences.quoteSent.steps": "Quote follow-up steps",
  full_name: "Name",
  phone: "Phone",
  role: "Role",
  notify_sms: "Text alerts",
  notify_email: "Email alerts",
  on_call: "On call",
  in_rotation: "Gets new leads",
  email: "Email",
  address: "Address",
  equipment: "Equipment",
  notes: "Notes",
};
const DAY_NAME: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

function fieldLabel(path: string) {
  if (FIELD[path]) return FIELD[path];
  let m = path.match(/^settings\.sequences\.(newLead|quoteSent)\.steps\.(\d+)(?:\.(\w+))?$/);
  if (m) return `${m[1] === "newLead" ? "New-enquiry" : "Quote"} follow-up, step ${m[2]}${m[3] ? `: ${m[3] === "wait" ? "wait" : m[3]}` : ""}`;
  m = path.match(/^settings\.businessHours\.(\w+)$/);
  if (m) return `Hours: ${DAY_NAME[m[1]!] ?? m[1]}`;
  m = path.match(/^settings\.onCall\.days\.(\w+)$/);
  if (m) return `On call: ${DAY_NAME[m[1]!] ?? m[1]}`;
  m = path.match(/^settings\.templates\.(.+)$/);
  if (m) return `Message: ${m[1]!.replace(/_/g, " ")}`;
  const last = path.split(".").at(-1) ?? path;
  return last.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

function show(v: unknown, people: Record<string, { name: string }>, path: string): string {
  if (v === null || v === undefined || v === "") return "none";
  if (typeof v === "boolean") return path === "automation_paused" ? (v ? "on" : "off") : v ? "on" : "off";
  if (typeof v === "string") return people[v]?.name ?? v;
  if (Array.isArray(v)) {
    if (v.every((x) => Array.isArray(x) && x.length === 2)) return v.length ? v.map((w) => `${w[0]}–${w[1]}`).join(", ") : "closed";
    if (v.every((x) => typeof x === "string")) return v.length ? v.join(", ") : "none";
    if (v.every((x) => x && typeof x === "object" && "afterMinutes" in x)) {
      return v.map((x: { afterMinutes: number; to: string }) => `${x.afterMinutes} min → ${x.to.startsWith("person:") ? (people[x.to.slice(7)]?.name ?? "a teammate") : x.to.replace(/_/g, " ")}`).join(", ");
    }
    if (v.every((x) => x && typeof x === "object" && "afterHours" in x)) {
      return v.map((x: { afterHours: number; channel: string }) => `${x.afterHours} h ${x.channel === "email" ? "email" : "text"}`).join(", ");
    }
    return `${v.length} items`;
  }
  return String(v);
}

const isWords = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** Before → after; word lists show only what was added and removed. */
function Change({ before, after, path, people }: { before: unknown; after: unknown; path: string; people: Record<string, { name: string }> }) {
  if (isWords(before) && isWords(after)) {
    const added = after.filter((w) => !before.includes(w));
    const removed = before.filter((w) => !after.includes(w));
    return (
      <span className="flex flex-wrap gap-1">
        {added.map((w) => (
          <span key={`+${w}`} className="inline-flex h-6 items-center rounded-full bg-positive-bg px-2 text-[12px] text-positive">
            + {w}
          </span>
        ))}
        {removed.map((w) => (
          <span key={`-${w}`} className="inline-flex h-6 items-center rounded-full bg-negative-bg px-2 text-[12px] text-negative line-through">
            {w}
          </span>
        ))}
        {!added.length && !removed.length ? <span className="text-muted">Reordered</span> : null}
      </span>
    );
  }
  return (
    <>
      <span className="text-faint line-through decoration-control">{show(before, people, path)}</span>
      <span className="px-1.5 text-faint" aria-label="changed to">
        →
      </span>
      <span>{show(after, people, path)}</span>
    </>
  );
}

function when(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
function dayHeading(iso: string, tz: string, now: Date) {
  const k = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  if (k(new Date(iso)) === k(now)) return "Today";
  if (k(new Date(iso)) === k(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "short", day: "numeric" }).format(new Date(iso));
}

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { org, membership } = await requireMember();
  const tz = org.timezone;
  if (membership.role === "staff") {
    return (
      <div>
        <PageHeader title="Change history" crumb={<Link href="/settings" className="hover:text-ink">Settings</Link>} />
        <EmptyState title="Only owners and admins can see the change history" />
      </div>
    );
  }
  const asked = (await searchParams).show;
  const filter = FILTERS.find((f) => f.key === asked) ?? FILTERS[0];
  const db = adminDb();
  let q = db.from("audit_log").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(LIMIT);
  if (filter.actions) q = q.in("action", [...filter.actions]);
  const [{ data }, { data: members }] = await Promise.all([q, db.from("memberships").select("user_id, full_name, email").eq("org_id", org.id)]);
  const entries = (data ?? []) as Entry[];
  const people = toPeople(members ?? []);
  const now = new Date();

  const groups: Array<{ day: string; items: Entry[] }> = [];
  for (const e of entries) {
    const day = dayHeading(e.created_at, tz, now);
    if (groups.at(-1)?.day === day) groups.at(-1)!.items.push(e);
    else groups.push({ day, items: [e] });
  }

  return (
    <div>
      <PageHeader
        crumb={
          <Link href="/settings" className="hover:text-ink">
            Settings
          </Link>
        }
        title="Change history"
        finding="Who changed settings, the team or customer records, and what was deleted. Entries can't be edited or removed."
        actions={
          <SegmentedLinks label="Show" items={FILTERS.map((f) => ({ href: f.key === "all" ? "/settings/history" : `/settings/history?show=${f.key}`, label: f.label, active: f.key === filter.key }))} />
        }
      />
      {entries.length ? (
        <div className="space-y-7">
          {groups.map((g) => (
            <section key={g.day} aria-label={g.day}>
              <h2 className="h2 mb-3 flex items-center gap-2">
                {g.day}
                <span className="num text-faint" style={{ fontWeight: 400 }}>
                  {g.items.length}
                </span>
              </h2>
              <ol className="divide-y divide-rule rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
                {g.items.map((e) => {
                  const kind = KIND[e.action] ?? KIND["settings.changed"]!;
                  const changes = Object.entries(e.changes ?? {});
                  const person = e.actor_user_id ? people[e.actor_user_id] : null;
                  return (
                    <li key={e.id} className="px-4 py-3 sm:px-5">
                      <div className="flex items-start gap-3">
                        <span aria-hidden className={`mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-[8px] ${kind.tile}`}>
                          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d={kind.d} />
                          </svg>
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] text-ink">
                            <span style={{ fontWeight: 600 }}>{person?.name ?? e.actor_label ?? "ENQOR"}</span> {e.summary.charAt(0).toLowerCase() + e.summary.slice(1)}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-faint">
                            <span className="num">{when(e.created_at, tz)}</span>
                            <span aria-hidden>·</span>
                            <span>{kind.label}</span>
                            {changes.length ? (
                              <>
                                <span aria-hidden>·</span>
                                <span className="num">
                                  {changes.length} {changes.length === 1 ? "change" : "changes"}
                                </span>
                              </>
                            ) : null}
                          </p>
                          {changes.length ? (
                            <details className="group mt-2" open={changes.length <= 3}>
                              <summary className="cursor-pointer list-none text-[12px] text-data hover:underline group-open:hidden [&::-webkit-details-marker]:hidden">
                                Show what changed
                              </summary>
                              <dl className="grid gap-x-4 gap-y-1.5 rounded-[12px] bg-paper/70 px-3 py-2.5 text-[13px] sm:grid-cols-[minmax(10rem,14rem)_minmax(0,1fr)]">
                                {changes.map(([path, [before, after]]) => (
                                  <div key={path} className="contents">
                                    <dt className="text-muted">{fieldLabel(path)}</dt>
                                    <dd className="min-w-0 break-words text-ink">
                                      <Change before={before} after={after} path={path} people={people} />
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </details>
                          ) : null}
                        </div>
                        <span className="hidden flex-none sm:block">
                          <AssigneeAvatar person={person ?? null} size={24} showEmpty />
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {entries.length === LIMIT ? <p className="text-[13px] text-faint">Showing the latest {LIMIT} entries.</p> : null}
        </div>
      ) : (
        <EmptyState title={filter.key === "all" ? "Nothing recorded yet" : "Nothing of this kind recorded yet"}>
          Changes to settings and the team, customer edits and deletions show up here from now on.
        </EmptyState>
      )}
    </div>
  );
}
