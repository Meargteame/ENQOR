/**
 * Sales CRM data access. Server only, service role: every caller must have passed
 * requireOperator() first (pages and actions under /crm do).
 */
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import {
  ACTIVITY_LABEL,
  DEFAULT_TEMPLATES,
  RETIRED_TEMPLATES,
  STAGE_LABEL,
  isOptedOut,
  localDate,
  quickLogPatch,
  sameCompany,
  stagePatch,
  MAX_GOAL,
  type Activity,
  type ActivityType,
  type Company,
  type CompanyInput,
  type QuickLog,
  type SalesSettings,
  type Stage,
  type Template,
  fromHtmlBackup,
} from "./model";
import { DEFAULT_TASKS } from "./tasks";
import { sameLead } from "./contact";

const db = () => adminDb();
const must = <T>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

/** The database hands out at most 1,000 rows at a time, so a longer list is read page by page. */
const PAGE = 1000;
async function every<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = must(await page(out.length, out.length + PAGE - 1)) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

// ---------------------------------------------------------------------------
// Settings + first-run seed
// ---------------------------------------------------------------------------
export const DEFAULT_SETTINGS: SalesSettings = {
  your_name: null, address: null, youtube: null, daily_goal: 10, followup_days: 4, timezone: "Africa/Addis_Ababa", morning_email: true, digest_hour: 7, last_digest_on: null,
};
export async function getSettings(): Promise<SalesSettings> {
  const row = must(await db().from("sales_settings").select("*").eq("id", 1).maybeSingle()) as SalesSettings | null;
  if (row) return { ...DEFAULT_SETTINGS, ...row, daily_goal: Math.min(MAX_GOAL, row.daily_goal) };
  await db().from("sales_settings").upsert({ id: 1 }, { onConflict: "id", ignoreDuplicates: true });
  return DEFAULT_SETTINGS;
}
export async function updateSettings(patch: Partial<SalesSettings>) {
  must(await db().from("sales_settings").upsert({ id: 1, ...patch, updated_at: new Date().toISOString() }, { onConflict: "id" }));
}

let seeded = false;
/** Default templates on first use, and any built-in task not there yet (by key). Cheap after the first call. */
export async function ensureSeeded() {
  if (seeded) return;
  const { count } = await db().from("sales_templates").select("id", { count: "exact", head: true });
  if (!count) must(await db().from("sales_templates").insert(DEFAULT_TEMPLATES));
  // Built-in tasks: add new ones and refresh the wording of existing ones. Only key, section, title,
  // how and position are written, so your ticks (done_at) and notes are kept.
  must(await db().from("sales_tasks").upsert(DEFAULT_TASKS.map((t, i) => ({ ...t, how: t.how ?? null, position: i })), { onConflict: "key" }));
  seeded = true;
}

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------
const normalize = (c: Company): Company => ({ ...c, price: c.price === null ? null : Number(c.price), job_value: c.job_value === null ? null : Number(c.job_value), setup: c.setup ?? {} });

export async function listCompanies(): Promise<Company[]> {
  const rows = await every<Company>((a, b) => db().from("sales_companies").select("*").order("id").range(a, b));
  return rows.map(normalize).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
export async function getCompany(id: string): Promise<Company | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const row = must(await db().from("sales_companies").select("*").eq("id", id).maybeSingle()) as Company | null;
  return row ? normalize(row) : null;
}
export async function findDuplicate(input: Pick<CompanyInput, "name" | "email">, exceptId?: string): Promise<Pick<Company, "id" | "name"> | null> {
  const all = await every<Pick<Company, "id" | "name" | "email">>((a, b) => db().from("sales_companies").select("id, name, email").order("id").range(a, b));
  return all.find((c) => c.id !== exceptId && sameCompany(c, input)) ?? null;
}

/** The company that asked for no more emails, if this is the same one: by place, email, phone, or name and state. */
export async function findOptedOut(input: Parameters<typeof sameLead>[1], exceptId?: string): Promise<Company | null> {
  return (await listCompanies()).find((c) => c.id !== exceptId && isOptedOut(c) && sameLead(c, input)) ?? null;
}

export async function createCompany(input: CompanyInput, by: string): Promise<string> {
  const now = new Date().toISOString();
  const row = must(await db().from("sales_companies").insert({ ...input, stage: input.stage ?? "prospect", created_at: now, updated_at: now }).select("id").single()) as { id: string };
  await logActivity(row.id, "stage", `Added · ${STAGE_LABEL[input.stage ?? "prospect"]}`, by);
  return row.id;
}
export async function updateCompany(id: string, patch: Partial<Company>) {
  must(await db().from("sales_companies").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id));
}
export async function deleteCompany(id: string) {
  must(await db().from("sales_companies").delete().eq("id", id));
}

export async function changeStage(id: string, to: Stage, by: string, extra: Partial<Company> = {}) {
  const c = await getCompany(id);
  if (!c || c.stage === to || isOptedOut(c)) return;
  const s = await getSettings();
  await updateCompany(id, { ...stagePatch(c, to, localDate(new Date(), s.timezone)), ...extra });
  await logActivity(id, "stage", `${STAGE_LABEL[c.stage]} → ${STAGE_LABEL[to]}${extra.lost_reason ? ` (${extra.lost_reason})` : ""}`, by);
}

export async function quickLog(id: string, type: QuickLog, by: string, body?: string | null) {
  const c = await getCompany(id);
  if (!c || (isOptedOut(c) && (type === "email" || type === "followup"))) return;
  const s = await getSettings();
  const patch = quickLogPatch(c, type, localDate(new Date(), s.timezone), s.followup_days);
  await logActivity(id, type, body ?? null, by);
  if (patch.stage && patch.stage !== c.stage) await logActivity(id, "stage", `${STAGE_LABEL[c.stage]} → ${STAGE_LABEL[patch.stage]}`, by);
  await updateCompany(id, patch);
}

/**
 * Takes a company for one email: only the request that moves it on from `from` gets true, so two
 * presses, or two open tabs, can't both send.
 */
export async function claimForEmail(id: string, from: Stage, patch: Partial<Company>): Promise<boolean> {
  const rows = must(await db().from("sales_companies").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).eq("stage", from).select("id")) as unknown[];
  return rows.length > 0;
}
/** When the first sales email went out. */
export async function firstEmailAt(): Promise<string | null> {
  const row = must(await db().from("sales_activities").select("at").eq("type", "email").order("at").limit(1).maybeSingle()) as { at: string } | null;
  return row?.at ?? null;
}
/** Emails logged today, in the operator's timezone. */
export async function emailsSentToday(tz: string, now = new Date()): Promise<number> {
  const today = localDate(now, tz);
  const acts = await activitiesSince(new Date(now.getTime() - 26 * 3600_000).toISOString());
  return acts.filter((a) => (a.type === "email" || a.type === "followup") && localDate(new Date(a.at), tz) === today).length;
}

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------
export async function logActivity(companyId: string, type: ActivityType, body: string | null, by: string | null, at?: string) {
  must(await db().from("sales_activities").insert({ company_id: companyId, type, body: body ? body.slice(0, 5000) : null, created_by: by, ...(at ? { at } : {}) }));
}
export async function activitiesFor(companyId: string): Promise<Activity[]> {
  return must(await db().from("sales_activities").select("*").eq("company_id", companyId).order("at", { ascending: false }).limit(300)) as Activity[];
}
/** The history of a page of companies at once, newest first. */
export async function activitiesOf(ids: string[]): Promise<Activity[]> {
  const groups = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  return (await Promise.all(groups.map((g) => every<Activity>((a, b) => db().from("sales_activities").select("*").in("company_id", g).order("at", { ascending: false }).order("id").range(a, b))))).flat();
}
export async function activitiesSince(iso: string): Promise<Activity[]> {
  return every<Activity>((a, b) => db().from("sales_activities").select("*").gte("at", iso).order("at", { ascending: false }).order("id").range(a, b));
}
export async function recentActivities(limit = 12): Promise<Activity[]> {
  return must(await db().from("sales_activities").select("*").order("at", { ascending: false }).limit(limit)) as Activity[];
}
export const activityTitle = (a: Pick<Activity, "type">) => ACTIVITY_LABEL[a.type] ?? a.type;

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
export async function listTemplates(): Promise<Template[]> {
  return must(await db().from("sales_templates").select("*").order("position").order("created_at")) as Template[];
}
export async function saveTemplate(t: Partial<Template> & { id?: string }) {
  const clean = { name: (t.name ?? "").slice(0, 120) || "Untitled", subject: (t.subject ?? "").slice(0, 300), body: (t.body ?? "").slice(0, 20000) };
  if (t.id) must(await db().from("sales_templates").update(clean).eq("id", t.id));
  else {
    const all = await listTemplates();
    must(await db().from("sales_templates").insert({ ...clean, position: all.length }));
  }
}
/**
 * Brings the standard emails up to the current offer: rewrites the ones with a standard name, adds the
 * missing ones and removes those from earlier offers. Emails you added yourself aren't touched.
 */
export async function applyCurrentOffer(): Promise<void> {
  const have = await listTemplates();
  for (const t of DEFAULT_TEMPLATES) {
    const old = have.find((x) => x.name === t.name);
    must(old ? await db().from("sales_templates").update(t).eq("id", old.id) : await db().from("sales_templates").insert(t));
  }
  for (const t of have) if (RETIRED_TEMPLATES.includes(t.name)) await deleteTemplate(t.id);
}
export async function deleteTemplate(id: string) {
  must(await db().from("sales_templates").delete().eq("id", id));
}

// ---------------------------------------------------------------------------
// My tasks
// ---------------------------------------------------------------------------
export type SalesTask = { id: string; key: string | null; section: string; title: string; how: string | null; done_at: string | null; note: string | null; position: number };
export async function listTasks(): Promise<SalesTask[]> {
  return must(await db().from("sales_tasks").select("*").order("position").order("created_at")) as SalesTask[];
}
export async function setTaskDone(id: string, done: boolean) {
  must(await db().from("sales_tasks").update({ done_at: done ? new Date().toISOString() : null }).eq("id", id));
}
export async function setTaskNote(id: string, note: string) {
  must(await db().from("sales_tasks").update({ note: note.trim().slice(0, 2000) || null }).eq("id", id));
}
export async function addTask(title: string, section = "mine") {
  must(await db().from("sales_tasks").insert({ title: title.trim().slice(0, 200), section, position: 1000 + Date.now() % 1_000_000 }));
}
/** Only your own tasks can be deleted; built-in ones can only be ticked. */
export async function deleteTask(id: string) {
  must(await db().from("sales_tasks").delete().eq("id", id).is("key", null));
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------
export async function importCompanies(inputs: CompanyInput[], by: string): Promise<{ added: number; skipped: number }> {
  const existing = await every<Pick<Company, "id" | "name" | "email" | "phone" | "state" | "place_id">>((a, b) => db().from("sales_companies").select("id, name, email, phone, state, place_id").order("id").range(a, b));
  const seen: Array<Parameters<typeof sameLead>[0]> = [...existing];
  const fresh: CompanyInput[] = [];
  let skipped = 0;
  for (const i of inputs) {
    if (!i.name || seen.some((c) => sameLead(c, i))) { skipped++; continue; }
    seen.push(i);
    fresh.push(i);
  }
  const now = new Date().toISOString();
  for (let k = 0; k < fresh.length; k += 200) {
    const rows = must(await db().from("sales_companies").insert(fresh.slice(k, k + 200).map((i) => ({ ...i, stage: i.stage ?? "prospect", created_at: now, updated_at: now }))).select("id, stage")) as Array<{ id: string; stage: Stage }>;
    must(await db().from("sales_activities").insert(rows.map((r) => ({ company_id: r.id, type: "stage", body: `Imported · ${STAGE_LABEL[r.stage]}`, created_by: by }))));
  }
  return { added: fresh.length, skipped };
}

export async function importHtmlBackup(json: unknown, by: string): Promise<{ added: number; skipped: number; activities: number; templates: number; error?: string }> {
  const b = fromHtmlBackup(json);
  if (b.error) return { added: 0, skipped: 0, activities: 0, templates: 0, error: b.error };
  const existing = await every<Pick<Company, "id" | "name" | "email">>((a, b) => db().from("sales_companies").select("id, name, email").order("id").range(a, b));
  const idMap = new Map<string, string>();
  let added = 0, skipped = 0;
  for (const c of b.companies) {
    if (!c.input.name || existing.some((e) => sameCompany(e, c.input))) { skipped++; continue; }
    const now = new Date().toISOString();
    const row = must(await db().from("sales_companies").insert({ ...c.input, ...c.extra, created_at: now, updated_at: now }).select("id, name, email").single()) as Pick<Company, "id" | "name" | "email">;
    existing.push(row);
    if (c.oldId) idMap.set(c.oldId, row.id);
    added++;
  }
  const acts = b.activities.filter((a) => idMap.has(a.oldCompanyId)).map((a) => ({ company_id: idMap.get(a.oldCompanyId)!, type: a.type, body: a.body, at: a.at, created_by: by }));
  for (let k = 0; k < acts.length; k += 500) must(await db().from("sales_activities").insert(acts.slice(k, k + 500)));
  const have = new Set((await listTemplates()).map((t) => t.name.trim().toLowerCase()));
  const newTpl = b.templates.filter((t) => !have.has(t.name.trim().toLowerCase()));
  if (newTpl.length) must(await db().from("sales_templates").insert(newTpl.map((t, i) => ({ ...t, position: 100 + i }))));
  // Settings: only fill what's still empty here.
  const s = await getSettings();
  const fill: Partial<SalesSettings> = {};
  if (!s.your_name && b.settings.your_name) fill.your_name = b.settings.your_name;
  if (!s.address && b.settings.address) fill.address = b.settings.address;
  if (!s.youtube && b.settings.youtube) fill.youtube = b.settings.youtube;
  if (Object.keys(fill).length) await updateSettings(fill);
  return { added, skipped, activities: acts.length, templates: newTpl.length };
}

// ---------------------------------------------------------------------------
// Linking to a real ENQOR business
// ---------------------------------------------------------------------------
export async function orgOptions(): Promise<Array<{ id: string; name: string }>> {
  return must(await db().from("organizations").select("id, name").order("name").limit(1000)) as Array<{ id: string; name: string }>;
}
