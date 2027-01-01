/**
 * Maintenance plans: who is on one, one reminder when a tune-up is due, and the next date once it's done.
 *
 * A reminder goes by text only to someone who agreed to texts about their plan, else by email, else not at all
 * (the Plans page then says to call). If a reminder's fate is unknown it is never sent again.
 */
import { assertFeature } from "@/lib/plan-gates";
import "server-only";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { sendEmail } from "@/lib/integrations/email";
import { ProviderError, sendSms } from "@/lib/integrations/sms";
import { captureError } from "@/lib/monitoring";
import { RENEW_SOON_DAYS, TOO_LATE_DAYS, VISITS, addDays, addMonths, isDay, nextAfterVisit, nextRenewal, reminderEmail, reminderText, today, type Plan, type PlanReminder } from "@/lib/plan-rules";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Appointment, Customer, Lead, Organization } from "@/lib/types";
import { isPlainNo, isPlainYes, mayTextNow } from "@/lib/winback-rules";
import { captureEnquiry, loadOrg, logEvent, settingsOf } from "./engine";
import { customerEmailSender, formatUsPhone, isTextableNumber } from "./rules";
import { blockedNumbers } from "./spam-calls";

const PAGE = 1000; // the most the database returns at once
const CHUNK = 200; // ids that fit in one request's address
const DAY = 86_400_000;
const STUCK_MS = 10 * 60_000;
const PER_MINUTE = 3;
const TRIES = 5;
/** Somebody who was just in touch is already talking to the team, so a reminder waits. */
const QUIET_DAYS = 7;
/** A text is an answer to a reminder for this long. A plan whose date was changed isn't reminded again sooner. */
const ANSWER_DAYS = 30;
const notThereYet = (e: { code?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703"));
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

type Res = { data: unknown; error: { code?: string; message: string } | null };
async function pages<T>(what: string, page: (from: number, to: number) => PromiseLike<Res>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = (must(await page(from, from + PAGE - 1), what) ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
async function byIds<T>(ids: string[], what: string, get: (ids: string[]) => PromiseLike<Res>): Promise<T[]> {
  const parts = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  return (await Promise.all(parts.map(async (p) => (must(await get(p), what) ?? []) as T[]))).flat();
}

/** False before the owner has run the migration: the feature is hidden until then. */
export async function plansReady(orgId: string): Promise<boolean> {
  const res = await adminDb().from("maintenance_plans").select("id").eq("org_id", orgId).limit(1);
  if (notThereYet(res.error)) return false;
  must(res, "the plans");
  return true;
}

type Member = Pick<Customer, "id" | "name" | "phone" | "email" | "address">;
export type PlanRow = Plan & { customer: Member; visit: string | null; reminder: PlanReminder | null; optedOut: boolean };

/** Plans with who they're for, the tune-up already on the schedule, and the reminder for the current due date. */
async function fill(orgId: string, plans: Plan[]): Promise<PlanRow[]> {
  if (!plans.length) return [];
  const db = adminDb();
  const ids = plans.map((p) => p.customer_id);
  const [people, visits, reminders, stops, blocked] = await Promise.all([
    byIds<Member>(ids, "customers", (x) => db.from("customers").select("id, name, phone, email, address").eq("org_id", orgId).in("id", x)),
    pages<{ customer_id: string; starts_at: string }>("visits", (a, b) => db.from("appointments").select("id, customer_id, starts_at").eq("org_id", orgId).eq("kind", "maintenance").eq("status", "scheduled").gte("starts_at", ago(1)).order("starts_at").order("id").range(a, b)),
    byIds<PlanReminder>(plans.map((p) => p.id), "reminders", (x) => db.from("plan_reminders").select("*").eq("org_id", orgId).in("plan_id", x).gte("due_on", addDays(new Date().toISOString().slice(0, 10), -400)).limit(PAGE)),
    pages<{ phone: string }>("the opt-out list", (a, b) => db.from("opt_outs").select("phone").eq("org_id", orgId).eq("channel", "sms").order("phone").range(a, b)),
    blockedNumbers(orgId),
  ]);
  const who = new Map(people.map((c) => [c.id, c]));
  const next = new Map<string, string>();
  for (const v of visits) if (v.customer_id && !next.has(v.customer_id)) next.set(v.customer_id, v.starts_at);
  const said = new Map(reminders.map((r) => [`${r.plan_id} ${r.due_on}`, r]));
  const stopped = new Set([...stops, ...(blocked ?? [])].map((s) => s.phone));
  return plans.flatMap((p) => {
    const customer = who.get(p.customer_id);
    return customer ? [{ ...p, customer, visit: next.get(p.customer_id) ?? null, reminder: said.get(`${p.id} ${p.next_visit_on}`) ?? null, optedOut: Boolean(customer.phone && stopped.has(customer.phone)) }] : [];
  });
}

/** Everyone on a plan now, soonest tune-up first. */
export async function openPlans(orgId: string): Promise<PlanRow[]> {
  const plans = await pages<Plan>("the plans", (a, b) => adminDb().from("maintenance_plans").select("*").eq("org_id", orgId).is("ended_at", null).order("next_visit_on").order("id").range(a, b));
  return fill(orgId, plans);
}

/** This customer's plan (or null), and undefined while the feature isn't there yet. */
export async function planOf(orgId: string, customerId: string): Promise<PlanRow | null | undefined> {
  const res = await adminDb().from("maintenance_plans").select("*").eq("org_id", orgId).eq("customer_id", customerId).is("ended_at", null).limit(1);
  if (notThereYet(res.error)) return undefined;
  return (await fill(orgId, (must(res, "their plan") ?? []) as Plan[]))[0] ?? null;
}

/** How a reminder would reach them, or why it can't. */
export function reminderRoute(p: Pick<PlanRow, "customer" | "texts_ok_at" | "optedOut">, texting: boolean): { channel: "sms" | "email"; to: string } | { why: string } {
  const { phone, email } = p.customer;
  if (texting && p.texts_ok_at && phone && isTextableNumber(phone) && !p.optedOut) return { channel: "sms", to: phone };
  if (email) return { channel: "email", to: email };
  return { why: p.optedOut ? "replied STOP, and no email address" : p.texts_ok_at && !texting ? "texting isn't approved for your number yet, and no email address" : "no yes to texts, and no email address" };
}

export const isDue = (p: Pick<PlanRow, "next_visit_on" | "visit">, now: string, leadDays: number) => !p.visit && p.next_visit_on <= addDays(now, leadDays);
export const renewsSoon = (p: Pick<Plan, "renews_on">, now: string) => p.renews_on <= addDays(now, RENEW_SOON_DAYS);

// ---------------------------------------------------------------------------
// Adding, changing and ending
// ---------------------------------------------------------------------------
export type PlanInput = { name: string; price: number | null; billed: string; visits: number; started: string; next: string; renews: string | null; consent: string | null };

/** Adds a customer's plan, or changes the one they have. */
export async function savePlan(org: Organization, customerId: string, by: { id: string; name: string }, input: PlanInput): Promise<{ plan: Plan; added: boolean }> {
  assertFeature(org, "maintenancePlans");
  const db = adminDb();
  const name = input.name.replace(/\s+/g, " ").trim();
  if (!name || name.length > 40) throw new UserError("Give the plan a name of up to 40 characters.");
  if (input.price !== null && !(input.price >= 0 && input.price < 100_000)) throw new UserError("Enter the price as a number, like 189.");
  if (input.billed !== "year" && input.billed !== "month") throw new UserError("Choose whether the price is per year or per month.");
  if (!VISITS.some((v) => v.n === input.visits)) throw new UserError("Choose how many tune-ups a year.");
  if (!isDay(input.started) || !isDay(input.next)) throw new UserError("Pick the start date and the next tune-up.");
  const renews = input.renews || addMonths(input.started, 12);
  if (!isDay(renews) || renews <= input.started) throw new UserError("The renewal date must be after the start date.");
  const customer = must(await db.from("customers").select("id, phone").eq("org_id", org.id).eq("id", customerId).maybeSingle(), "the customer") as Pick<Customer, "id" | "phone"> | null;
  if (!customer) throw new UserError("Customer not found.");
  const had = must(await db.from("maintenance_plans").select("*").eq("org_id", org.id).eq("customer_id", customerId).is("ended_at", null).maybeSingle(), "their plan") as Plan | null;

  const how = input.consent?.trim().slice(0, 200) || null;
  if (how && !customer.phone) throw new UserError("Add their phone number first, or leave the question about texts empty.");
  const consent = !how
    ? { texts_ok_at: null, texts_ok_source: null }
    : how === had?.texts_ok_source
      ? {}
      : { texts_ok_at: new Date().toISOString(), texts_ok_source: had?.texts_ok_source ? how : `${how} (recorded by ${by.name})` };
  const row = { name, price: input.price, billed: input.billed, visits_per_year: input.visits, started_on: input.started, next_visit_on: input.next, renews_on: renews, ...consent };
  const res = had
    ? await db.from("maintenance_plans").update(row).eq("id", had.id).is("ended_at", null).select("*").single()
    : await db.from("maintenance_plans").insert({ org_id: org.id, customer_id: customerId, created_by: by.id, ...row }).select("*").single();
  if (res.error?.code === "23505") throw new UserError("They already have a plan. Reload the page to see it.");
  return { plan: must(res, "the plan") as Plan, added: !had };
}

export async function endPlan(orgId: string, planId: string): Promise<Plan | null> {
  return ((must(await adminDb().from("maintenance_plans").update({ ended_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", planId).is("ended_at", null).select("*"), "the plan") ?? []) as Plan[])[0] ?? null;
}

/** They paid for another year. Pressing it twice on the same page renews once. */
export async function renewPlan(org: Organization, planId: string, from: string): Promise<Plan | null> {
  if (!isDay(from)) return null;
  return ((must(await adminDb().from("maintenance_plans").update({ renews_on: nextRenewal(from, today(org.timezone)) }).eq("org_id", org.id).eq("id", planId).eq("renews_on", from).is("ended_at", null).select("*"), "the plan") ?? []) as Plan[])[0] ?? null;
}

/** Opens a lead to put the tune-up on the schedule. The customer isn't messaged: the team started this. */
export async function bookPlanVisit(org: Organization, planId: string, by: { id: string }): Promise<Lead> {
  const db = adminDb();
  const plan = must(await db.from("maintenance_plans").select("*").eq("org_id", org.id).eq("id", planId).is("ended_at", null).maybeSingle(), "the plan") as Plan | null;
  if (!plan) throw new UserError("This plan has ended.");
  const open = must(await db.from("leads").select("*").eq("org_id", org.id).eq("customer_id", plan.customer_id).eq("service_type", "maintenance").not("status", "in", "(booked,lost)").order("created_at", { ascending: false }).limit(1), "their enquiries") as Lead[] | null;
  if (open?.[0]) return open[0];
  const c = must(await db.from("customers").select("*").eq("id", plan.customer_id).single(), "the customer") as Customer;
  const { lead } = await captureEnquiry(org, {
    customerId: c.id,
    byTeam: by.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    address: c.address,
    message: `Tune-up due on their ${plan.name}`,
    serviceType: "maintenance",
    source: "manual",
    smsConsent: Boolean(plan.texts_ok_at),
    consentText: plan.texts_ok_source,
    consentSource: `staff:${by.id}`,
  });
  return lead;
}

/** A tune-up was marked done: move the plan to its next one. Never stops the visit from being saved. */
export async function planVisitDone(org: Organization, appt: Appointment) {
  if (appt.kind !== "maintenance") return;
  try {
    const db = adminDb();
    const customerId = appt.customer_id ?? (must(await db.from("leads").select("customer_id").eq("id", appt.lead_id).maybeSingle(), "the lead") as Pick<Lead, "customer_id"> | null)?.customer_id;
    if (!customerId) return;
    const res = await db.from("maintenance_plans").select("*").eq("org_id", org.id).eq("customer_id", customerId).is("ended_at", null).limit(1);
    if (notThereYet(res.error)) return;
    const plan = (must(res, "their plan") as Plan[] | null)?.[0];
    if (!plan) return;
    const done = today(org.timezone, new Date(appt.starts_at));
    const next = nextAfterVisit(plan.next_visit_on, done, plan.visits_per_year);
    if (!next) return;
    // Only from the date we just read, so two visits closed together can't skip a tune-up.
    must(await db.from("maintenance_plans").update({ next_visit_on: next, last_visit_on: done }).eq("id", plan.id).eq("next_visit_on", plan.next_visit_on), "the plan");
    await logEvent({ id: appt.lead_id, org_id: appt.org_id }, "plan_visit_done", { plan: plan.id, name: plan.name, next });
  } catch (e) {
    await captureError(e, { kind: "server", route: "plans:visit", orgId: org.id });
  }
}

/** They have a new number, so the yes given for the old one no longer counts. */
export async function forgetPlanTexts(orgId: string, customerId: string) {
  const res = await adminDb().from("maintenance_plans").update({ texts_ok_at: null, texts_ok_source: null }).eq("org_id", orgId).eq("customer_id", customerId).is("ended_at", null);
  if (!notThereYet(res.error)) must(res, "their plan");
}

/** Customers on a plan now. Win-back texts leave them out: they get their own reminders. */
export async function membersOf(orgId: string): Promise<Set<string>> {
  if (!(await plansReady(orgId))) return new Set();
  const rows = await pages<{ customer_id: string }>("the plans", (a, b) => adminDb().from("maintenance_plans").select("id, customer_id").eq("org_id", orgId).is("ended_at", null).order("id").range(a, b));
  return new Set(rows.map((r) => r.customer_id));
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------
/** Sends the reminders that are due, a few per business. Called every minute; safe if two runs overlap. */
export async function sendPlanReminders(until = Date.now() + 20_000): Promise<{ sent: number }> {
  const res = await adminDb().from("organizations").select("*").eq("settings->plans->>remind", "true").eq("automation_paused", false).order("id").limit(PAGE);
  let sent = 0;
  for (const org of (must(res, "businesses with reminders on") ?? []) as Organization[]) {
    if (Date.now() > until) break;
    // One business's trouble must not hold up the others.
    sent += await remind(org, until).catch(async (e) => {
      await captureError(e, { kind: "cron", route: "plans", orgId: org.id });
      return 0;
    });
  }
  return { sent };
}

async function remind(org: Organization, until: number): Promise<number> {
  const db = adminDb();
  const settings = settingsOf(org);
  const now = new Date();
  if (!settings.plans.remind || !mayTextNow(now, org.timezone, settings)) return 0;
  const day = today(org.timezone, now);
  const res = await db
    .from("maintenance_plans")
    .select("*")
    .eq("org_id", org.id)
    .is("ended_at", null)
    .gte("renews_on", day) // someone whose plan ran out needs a call about that first
    .gte("next_visit_on", addDays(day, -TOO_LATE_DAYS))
    .lte("next_visit_on", addDays(day, settings.plans.leadDays))
    .order("next_visit_on")
    .order("id")
    .limit(PAGE);
  if (notThereYet(res.error)) return 0;
  const plans = (must(res, "the plans that are due") ?? []) as Plan[];
  if (!plans.length) return 0;

  must(await db.from("plan_reminders").update({ status: "failed", reason: "We couldn't tell if this one was sent, so it wasn't tried again" }).eq("org_id", org.id).eq("status", "sending").lt("claimed_at", new Date(now.getTime() - STUCK_MS).toISOString()), "the reminders");
  const recent = await pages<PlanReminder>("recent reminders", (a, b) => db.from("plan_reminders").select("*").eq("org_id", org.id).gte("claimed_at", ago(120)).order("id").range(a, b));
  const had = new Set(recent.filter((r) => r.status !== "retry").map((r) => `${r.plan_id} ${r.due_on}`));
  const lately = new Set(recent.filter((r) => r.sent_at && r.sent_at > ago(ANSWER_DAYS)).map((r) => r.plan_id));
  const todo = plans.filter((p) => !had.has(`${p.id} ${p.next_visit_on}`) && !lately.has(p.id));
  if (!todo.length) return 0;

  const [touch, wrote] = await Promise.all(
    ["created_at", "last_inbound_at"].map((col) => pages<Pick<Lead, "customer_id">>("recent leads", (a, b) => db.from("leads").select("id, customer_id").eq("org_id", org.id).gte(col, ago(QUIET_DAYS)).order("id").range(a, b))),
  );
  const busy = new Set([...touch, ...wrote].map((l) => l.customer_id));
  const due = (await fill(org.id, todo.filter((p) => !busy.has(p.customer_id)))).filter((p) => !p.visit);

  let sent = 0;
  for (const p of due) {
    if (sent >= PER_MINUTE || Date.now() >= until) break;
    const route = reminderRoute(p, settings.texting.live);
    if ("why" in route) continue; // the Plans page says to call
    const before = recent.find((r) => r.plan_id === p.id && r.due_on === p.next_visit_on);
    const claim = { status: "sending", channel: route.channel, to_addr: route.to, claimed_at: new Date().toISOString(), consent: route.channel === "sms" ? p.texts_ok_source : null };
    const got = before
      ? await db.from("plan_reminders").update({ ...claim, attempts: before.attempts + 1 }).eq("id", before.id).eq("status", "retry").select("id")
      : await db.from("plan_reminders").insert({ org_id: org.id, plan_id: p.id, customer_id: p.customer_id, due_on: p.next_visit_on, attempts: 1, ...claim }).select("id");
    if (got.error?.code === "23505") continue; // another run has it
    const id = (must(got, "the reminder") as Array<{ id: string }> | null)?.[0]?.id;
    if (!id) continue;
    const from = route.channel === "sms" ? org.sms_number : customerEmailSender(org, env.defaultEmailFrom());
    const callUs = org.office_phone ?? org.sms_number;
    const mail = reminderEmail(org.name, p.name, p.customer.name, callUs ? formatUsPhone(callUs) : null);
    const body = route.channel === "sms" ? reminderText(org.name, p.name, p.customer.name) : mail.text;
    let out;
    try {
      out = route.channel === "sms" ? await sendSms({ to: route.to, from, body, orgId: org.id }) : await sendEmail({ to: route.to, from, subject: mail.subject, text: body });
    } catch (e) {
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      const again = e instanceof ProviderError && e.retryable && (before?.attempts ?? 0) + 1 < TRIES;
      must(await db.from("plan_reminders").update({ status: again ? "retry" : "failed", reason }).eq("id", id), "the reminder");
      if (!(e instanceof ProviderError)) throw e;
      if (e.retryable) return sent; // the provider is having trouble: leave it a minute
      continue;
    }
    must(await db.from("plan_reminders").update({ status: "sent", sent_at: new Date().toISOString(), provider_id: out.providerId, reason: null }).eq("id", id), "the reminder");
    sent++;
    const { error } = await db.from("messages").insert({ org_id: org.id, lead_id: null, direction: "outbound", channel: route.channel, audience: "customer", to_addr: route.to, from_addr: from, ...(route.channel === "email" ? { subject: mail.subject } : {}), body, status: out.status, provider_id: out.providerId, automated: true });
    if (error) await captureError(new Error(`Reminder sent but not in the message log: ${error.message}`), { kind: "cron", route: "plans", orgId: org.id });
  }
  return sent;
}

/** A text that bounced: the plan then says to call instead. */
export async function planUndelivered(orgId: string, providerId: string, error: string | null) {
  const res = await adminDb().from("plan_reminders").update({ status: "failed", reason: error ?? "Not delivered" }).eq("org_id", orgId).eq("provider_id", providerId);
  if (!notThereYet(res.error)) must(res, "the reminder");
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------
type LastReminder = { id: string; plan_id: string; sent_at: string; plan: string; name: string | null; address: string | null };

/** The reminder text this number got in the last 30 days and hasn't answered yet. Never throws: an answer must always get through. */
export async function lastPlanReminder(orgId: string, phone: string): Promise<LastReminder | null> {
  try {
    const db = adminDb();
    const res = await db.from("plan_reminders").select("*").eq("org_id", orgId).eq("channel", "sms").eq("to_addr", phone).is("answer", null).gte("sent_at", ago(ANSWER_DAYS)).order("sent_at", { ascending: false }).limit(1);
    if (notThereYet(res.error)) return null;
    const r = (must(res, "their reminder") as PlanReminder[] | null)?.[0];
    if (!r) return null;
    const [c, p] = await Promise.all([db.from("customers").select("name, address").eq("id", r.customer_id).maybeSingle(), db.from("maintenance_plans").select("name").eq("id", r.plan_id).maybeSingle()]);
    const who = must(c, "their record") as Pick<Customer, "name" | "address"> | null;
    return { id: r.id, plan_id: r.plan_id, sent_at: r.sent_at!, plan: (must(p, "their plan") as Pick<Plan, "name"> | null)?.name ?? "maintenance plan", name: who?.name ?? null, address: who?.address ?? null };
  } catch (e) {
    await captureError(e, { kind: "server", route: "plans:reply", orgId });
    return null;
  }
}

async function answered(orgId: string, r: LastReminder, answer: "reply" | "no" | "stop") {
  const { error } = await adminDb().from("plan_reminders").update({ answer }).eq("id", r.id);
  if (error) await captureError(new Error(`Could not save an answer: ${error.message}`), { kind: "server", route: "plans:reply", orgId });
}

export async function planStopped(orgId: string, phone: string) {
  const r = await lastPlanReminder(orgId, phone);
  if (r) await answered(orgId, r, "stop");
}

/** "Not now" to a reminder isn't an enquiry. The Plans page shows it. */
export async function planDeclined(orgId: string, r: LastReminder | null, body: string): Promise<boolean> {
  if (!r || !isPlainNo(body)) return false;
  await answered(orgId, r, "no");
  return true;
}

/** Their answer is on a lead: show the team what it answers. True for a bare "yes", which needs a call, not questions. */
export async function planAnswered(lead: Lead, r: LastReminder | null, body: string): Promise<boolean> {
  if (!r) return false;
  try {
    await answered(lead.org_id, r, "reply");
    const org = await loadOrg(lead.org_id);
    await logEvent(lead, "plan_answered", { plan: r.plan_id, text: reminderText(org.name, r.plan, r.name), sent_at: r.sent_at });
  } catch (e) {
    await captureError(e, { kind: "server", route: "plans:reply", orgId: lead.org_id });
  }
  return isPlainYes(body);
}

/** Deleting someone's last lead deletes their record. Not while they're paying for a plan. */
export async function assertNoOpenPlan(orgId: string, customerId: string) {
  const res = await adminDb().from("maintenance_plans").select("id").eq("org_id", orgId).eq("customer_id", customerId).is("ended_at", null).limit(1);
  if (notThereYet(res.error)) return;
  if ((must(res, "their plan") as unknown[] | null)?.length) throw new UserError("This customer is on a maintenance plan, and deleting this lead would delete them too. End the plan on their customer page first.");
}

