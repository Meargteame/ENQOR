import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Perms } from "@/lib/permissions";
import type { Lead } from "@/lib/types";
import { previewOf, type InboxItem } from "@/lib/inbox-rules";

/** One inbox (docs/PRODUCT_FACTS.md): which conversations there are and which wait for a person. The rule itself is in SQL. */
export const INBOX_DAYS = 30;
const MAX_THREADS = 50;
const since = () => new Date(Date.now() - INBOX_DAYS * 86_400_000).toISOString();
/** Staff who may not see every lead get their own and the ones nobody has. */
const scope = (perms: Perms, userId: string) => (perms.allLeads ? null : userId);

/** For the menu. Null when it can't be told (the migration hasn't run yet): the menu then leaves the inbox out. */
export async function inboxWaiting(orgId: string, perms: Perms, userId: string): Promise<number | null> {
  const { data, error } = await adminDb().rpc("inbox_waiting", { p_org: orgId, p_since: since(), p_user: scope(perms, userId) });
  return error ? null : ((data as number | null) ?? 0);
}

export type Thread = {
  lead: Pick<Lead, "id" | "name" | "phone" | "email" | "status" | "urgency" | "assigned_to">;
  lastAt: string;
  waitingSince: string | null;
  preview: string;
};

export async function inboxThreads(orgId: string, perms: Perms, userId: string, waitingOnly: boolean): Promise<Thread[]> {
  const db = adminDb();
  const rows = (must(await db.rpc("inbox_threads", { p_org: orgId, p_since: since(), p_user: scope(perms, userId), p_waiting: waitingOnly, p_limit: MAX_THREADS }), "the inbox") ?? []) as Array<{ lead_id: string; last_at: string; waiting_since: string | null }>;
  if (!rows.length) return [];
  const ids = rows.map((r) => r.lead_id);
  const [leads, messages, events] = await Promise.all([
    db.from("leads").select("id, name, phone, email, status, urgency, assigned_to, message").eq("org_id", orgId).in("id", ids),
    db.from("messages").select("lead_id, direction, automated, body, created_at").eq("audience", "customer").in("lead_id", ids).order("created_at", { ascending: false }).limit(1000),
    db.from("lead_events").select("lead_id, type, data, created_at").in("lead_id", ids).in("type", ["created", "missed_call", "voicemail", "ai_call", "duplicate_enquiry"]).order("created_at", { ascending: false }).limit(1000),
  ]);
  const leadById = new Map(((must(leads, "the leads") ?? []) as Array<Thread["lead"] & { message: string | null }>).map((l) => [l.id, l]));
  const items = new Map<string, InboxItem[]>();
  const add = (id: string, item: InboxItem) => items.set(id, [...(items.get(id) ?? []), item]);
  for (const m of (must(messages, "the messages") ?? []) as Array<{ lead_id: string; direction: string; automated: boolean; body: string; created_at: string }>) {
    add(m.lead_id, { at: m.created_at, kind: "message", inbound: m.direction === "inbound", automated: m.automated, text: m.body });
  }
  for (const e of (must(events, "what happened") ?? []) as Array<{ lead_id: string; type: string; data: Record<string, unknown> | null; created_at: string }>) {
    const text = e.type === "created" ? leadById.get(e.lead_id)?.message : e.type === "voicemail" ? e.data?.transcript : e.type === "duplicate_enquiry" ? e.data?.message : null;
    add(e.lead_id, { at: e.created_at, kind: "event", type: e.type, text: typeof text === "string" ? text : null });
  }
  return rows.flatMap((r) => {
    const lead = leadById.get(r.lead_id);
    return lead ? [{ lead, lastAt: r.last_at, waitingSince: r.waiting_since, preview: previewOf(items.get(r.lead_id) ?? [], Boolean(r.waiting_since)) }] : [];
  });
}
