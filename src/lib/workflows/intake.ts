/**
 * Questions by text. When a missed caller (or someone who texts in first) writes back, ENQOR asks for what
 * the team will need before calling: what's wrong, the address and the name, one at a time, skipping
 * anything already known.
 *
 *   "my AC is leaking" → "What address is this for?" → "12 Oak St" → "What name should we ask for?" → "Sam Lee" → done
 *
 * Fixed words, no AI. A person takes over the moment someone asks for one, asks a question, or a teammate
 * picks the lead up. Urgent messages alert the team at once and only get asked for the address. Gas and
 * carbon monoxide get the safety line and no questions.
 *
 * The team gets one alert with the answers: when they're all in, or a few minutes after the customer goes
 * quiet. The callback clock from the missed call keeps running the whole time.
 *
 * Nothing new in the database: each question, and what was learned so far, is a lead_events row.
 */
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Lead, Organization, ServiceType } from "@/lib/types";
import { enqueue, isOptedOut, loadLead, logEvent, settingsOf, withContactLock } from "./engine";
import { canInviteToBook } from "./booking";
import { isDanger, parseDetails, withBookingHint } from "./booking-rules";
import { cleanName, describeTime, firstName, guessServiceType, isBusinessOpen, nextOpenTime, urgentReason } from "./rules";
import { DANGER_REASON as GAS, safetyLine } from "./safety";
import { askText, closingText, findAddress, findProblem, notAJob, parseName, wantsPerson, type Ask } from "./intake-rules";

const MINUTE = 60_000;
/** An answer still counts this long after the question. */
const OPEN_FOR_MS = 24 * 60 * MINUTE;
/** The team hears what we have this long after the customer's last answer. */
export const QUIET_MS = 5 * MINUTE;

type Data = {
  sid: string;
  reply: string;
  /** Their first message: the team's usual "customer replied" steps still have to run. */
  first: boolean;
  urgent: string | null;
  ask?: Ask;
  tries?: number;
  problem: string | null;
  /** Something they wrote that didn't answer the question, for the team to read. */
  also?: string | null;
};
type Event = { type: string; actor: string; created_at: string; data: Partial<Data> };

export interface IntakeReply {
  reply: string;
  /** Their first message: run the "customer replied" steps too. */
  first: boolean;
  /** Why it's urgent, or null. Urgent messages alert the team straight away; the rest wait for the answers. */
  urgent: string | null;
}

const live = (org: Organization) => {
  const s = settingsOf(org);
  return s.intake.enabled && s.texting.live && !org.automation_paused;
};

/** Reads a customer's text. Null means "a person should read this", exactly as without this feature. */
export async function handleIntakeText(org: Organization, leadId: string, msg: { body: string; sid: string; photoOnly?: boolean }, isNew: boolean): Promise<IntakeReply | null> {
  if (!live(org)) return null;
  // Two texts in a row ("my AC is leaking", "12 Oak St") arrive together: take them one at a time.
  return withContactLock(org.id, `intake:${leadId}`, () => step(org, leadId, msg, isNew));
}

async function step(org: Organization, leadId: string, msg: { body: string; sid: string; photoOnly?: boolean }, isNew: boolean): Promise<IntakeReply | null> {
  const lead = await loadLead(leadId);
  if (!lead?.phone || lead.automation === "stopped" || (await isOptedOut(org.id, lead.phone))) return null;
  const events = ((must(
    await adminDb()
      .from("lead_events")
      .select("type, actor, created_at, data")
      .eq("lead_id", lead.id)
      .in("type", ["intake_asked", "intake_done", "safety_line", "booking_offered", "appointment_booked", "ai_call", "customer_replied"])
      .order("created_at", { ascending: false })
      .limit(20),
    "the questions so far",
  ) ?? []) as Event[]);

  // Twilio sent the same message again: give the same answer, change nothing.
  const again = events.find((e) => e.data.sid === msg.sid && e.data.reply && (e.type.startsWith("intake_") || e.type === "safety_line"));
  if (again) return { reply: again.data.reply!, first: Boolean(again.data.first), urgent: again.data.urgent ?? null };

  // Once a teammate has it, or it's booked or lost, ENQOR stays out of the conversation.
  if (lead.status !== "new" || lead.first_human_contact_at || lead.handed_off_at) return null;
  if (events.some((e) => ["safety_line", "booking_offered", "appointment_booked", "ai_call"].includes(e.type))) return null;

  const last = events.find((e) => e.type.startsWith("intake_"));
  if (last) {
    const open = last.type === "intake_asked" && Date.now() - new Date(last.created_at).getTime() < OPEN_FOR_MS;
    // A picture can show the problem, but it isn't an address or a name: leave that question open for their next text.
    if (msg.photoOnly && last.data.ask !== "problem") return null;
    return open ? answer(org, lead, msg, last.data as Data) : null;
  }
  return start(org, lead, msg, isNew, events);
}

/** Their first message back. */
async function start(org: Organization, lead: Lead, msg: { body: string; sid: string }, isNew: boolean, events: Event[]): Promise<IntakeReply | null> {
  // Only people who rang or texted first. A web form has already asked its own questions.
  if (lead.source !== "missed_call" && lead.source !== "sms") return null;
  // They've written before, so a person is already reading. (A brand-new texter has no earlier reply.)
  if (!isNew && (lead.automation !== "active" || events.some((e) => e.type === "customer_replied"))) return null;
  if (isDanger(msg.body)) return danger(org, lead, msg);
  const service = guessServiceType(msg.body);
  // "How much is a visit?" needs a person. "Can you fix my AC? It's leaking" is a job.
  if (msg.body.includes("?") && service === "other") return null;

  const urgent = whyUrgent(org, lead, msg.body);
  if (notAJob(msg.body) || (wantsPerson(msg.body) && !urgent)) return null;
  const address = findAddress(msg.body);
  const problem = findProblem(msg.body, address);
  const known = await save(lead, { address, service });
  const data = { sid: msg.sid, first: true, urgent, problem };
  return next(org, lead, data, known);
}

/** Gas or carbon monoxide: the safety line, an alert, and no more questions. */
async function danger(org: Organization, lead: Lead, msg: { sid: string }): Promise<IntakeReply> {
  const reply = safetyLine(org);
  await logEvent(lead, "safety_line", { sid: msg.sid, reply, first: true, urgent: GAS }, "customer");
  return { reply, first: true, urgent: GAS };
}

/** An answer to the last question. */
async function answer(org: Organization, lead: Lead, msg: { body: string; sid: string }, was: Data): Promise<IntakeReply | null> {
  if (isDanger(msg.body)) return danger(org, lead, msg);
  const turned = was.urgent ? null : whyUrgent(org, lead, msg.body);
  const urgent = was.urgent ?? turned;
  const base = { sid: msg.sid, first: Boolean(turned), urgent, problem: was.problem };
  const giveUp = notAJob(msg.body) || wantsPerson(msg.body);

  if (!giveUp && was.ask === "problem") {
    const address = findAddress(msg.body);
    const problem = findProblem(msg.body, address);
    const service = guessServiceType(msg.body);
    if (problem || address || turned) {
      if (msg.body.includes("?") && service === "other") return finish(org, lead, { ...base, also: msg.body }, false);
      const known = await save(lead, { address, service });
      return next(org, lead, { ...base, problem: problem ?? "" }, known);
    }
  }
  if (!giveUp && was.ask === "address") {
    const got = parseDetails(msg.body);
    const address = got?.address ?? findAddress(msg.body);
    if (address) {
      const known = await save(lead, { address, name: got?.name });
      if (msg.body.includes("?")) return finish(org, known.lead, { ...base, also: msg.body }, false);
      return next(org, lead, base, known);
    }
    // Often the rest of a sentence they split over two texts. Keep it, and ask once more.
    if (!msg.body.includes("?") && !(was.tries ?? 0)) {
      if (turned) return next(org, lead, { ...base, problem: join(was.problem, msg.body) }, await save(lead, {}));
      await alertLater(org, lead, msg.sid);
      const reply = askText({ company: org.name, ask: "address", again: true });
      await logEvent(lead, "intake_asked", { ...base, problem: join(was.problem, msg.body), reply, ask: "address", tries: 1 }, "customer");
      return { reply, first: base.first, urgent };
    }
  }
  if (!giveUp && was.ask === "name") {
    const name = parseName(msg.body);
    if (name) return finish(org, (await save(lead, { name })).lead, base, true);
    if (turned) return next(org, lead, { ...base, problem: join(was.problem, msg.body) }, await save(lead, {}));
  }
  // A question, "just call me", or something we can't read: the team gets it, with what we have.
  return finish(org, lead, { ...base, also: msg.body }, false);
}

const join = (a: string | null, b: string) => [a, b.trim()].filter(Boolean).join(". ").slice(0, 300);

/** Their usual urgent words, or heating or cooling that has stopped. Already-urgent leads stay as they are. */
function whyUrgent(org: Organization, lead: Lead, body: string): string | null {
  const word = urgentReason(body, settingsOf(org).emergencyKeywords);
  if (word) return word;
  const service = guessServiceType(body);
  if (service === "no_heat" || service === "no_cool") return service === "no_heat" ? "no heat" : "no cooling";
  return lead.urgency === "emergency" ? "urgent" : null;
}

type Contact = { address: string | null; name: string | null };
/** What's known now (their customer record counts), and the lead with their answers on it. */
type Known = Contact & { lead: Lead };

/** Keeps what they told us on the lead and the customer record, never over something already there. */
async function save(lead: Lead, got: { address?: string | null; name?: string | null; service?: ServiceType }): Promise<Known> {
  const customer = lead.customer_id
    ? (must(await adminDb().from("customers").select("name, address").eq("id", lead.customer_id).maybeSingle(), "their record") as Contact | null)
    : null;
  const name = cleanName(got.name);
  const patch: Partial<Lead> = {
    ...(got.address && !lead.address ? { address: got.address } : {}),
    ...(name && !lead.name ? { name } : {}),
    ...(got.service && got.service !== "other" && lead.service_type === "other" ? { service_type: got.service } : {}),
  };
  if (Object.keys(patch).length) must(await adminDb().from("leads").update(patch).eq("id", lead.id), "their details");
  if (customer && lead.customer_id) {
    const fill = { ...(patch.address && !customer.address ? { address: patch.address } : {}), ...(patch.name && !customer.name ? { name: patch.name } : {}) };
    if (Object.keys(fill).length) must(await adminDb().from("customers").update(fill).eq("id", lead.customer_id), "their record");
  }
  const now = { ...lead, ...patch };
  return { address: now.address ?? customer?.address ?? null, name: now.name ?? customer?.name ?? null, lead: now };
}

/** Asks for the next thing we don't know, or closes. Urgent: only the address. */
async function next(org: Organization, lead: Lead, data: Omit<Data, "reply">, known: Known): Promise<IntakeReply> {
  const ask: Ask | null = data.urgent ? (known.address ? null : "address") : data.problem === null ? "problem" : !known.address ? "address" : !known.name ? "name" : null;
  if (!ask) return finish(org, known.lead, data, true);
  if (!data.urgent) await alertLater(org, lead, data.sid);
  const reply = askText({ company: org.name, ask, urgent: Boolean(data.urgent) });
  await logEvent(lead, "intake_asked", { ...data, reply, ask }, "customer");
  return { reply, first: data.first, urgent: data.urgent };
}

async function finish(org: Organization, lead: Lead, data: Omit<Data, "reply">, complete: boolean): Promise<IntakeReply> {
  const { businessHours } = settingsOf(org);
  const now = new Date();
  const opens = isBusinessOpen(now, org.timezone, businessHours) ? null : nextOpenTime(now, org.timezone, businessHours);
  const when = isBusinessOpen(now, org.timezone, businessHours) ? "shortly" : opens ? describeTime(opens, now, org.timezone) : "as soon as we can";
  let reply = closingText({ company: org.name, firstName: lead.name ? firstName(lead.name) : null, when, urgent: Boolean(data.urgent), complete });
  if (complete && !data.urgent && (await canInviteToBook(org, lead))) reply = withBookingHint(reply);
  // An urgent first message already alerts the team through the usual "customer replied" steps.
  if (!(data.first && data.urgent)) await alertNow(org, lead, data.sid);
  await logEvent(lead, "intake_done", { ...data, reply, complete }, "customer");
  return { reply, first: data.first, urgent: data.urgent };
}

const alertLater = (org: Organization, lead: Lead, sid: string) => alert(org, lead, sid, QUIET_MS);
const alertNow = (org: Organization, lead: Lead, sid: string) => alert(org, lead, sid, 0);

/** One alert per conversation: each answer replaces the one still waiting. The new one is queued first, so none is ever lost. */
async function alert(org: Organization, lead: Lead, sid: string, delay: number) {
  const dedupeKey = `notify:intake:${lead.id}:${sid}`;
  await enqueue({ orgId: org.id, leadId: lead.id, kind: "staff_notify", payload: { reason: "intake" }, runAt: new Date(Date.now() + delay), dedupeKey });
  await adminDb().from("jobs").update({ status: "cancelled", result: "replaced by a newer alert" }).eq("lead_id", lead.id).eq("status", "pending").eq("payload->>reason", "intake").neq("dedupe_key", dedupeKey);
}

/** For the team's alert: what they said, and what their customer record adds. Null when there's nothing to tell. */
export async function intakeSummary(lead: Lead): Promise<{ summary: string; name: string | null; address: string | null } | null> {
  const rows = must(await adminDb().from("lead_events").select("type, data, created_at").eq("lead_id", lead.id).in("type", ["intake_asked", "intake_done"]).order("created_at", { ascending: false }).limit(1), "their answers") as Event[] | null;
  const d = rows?.[0]?.data;
  if (!d) return null;
  const quote = (s: string) => `"${s.replace(/\s+/g, " ").trim().slice(0, 140)}"`;
  const known = await save(lead, {});
  return {
    summary: [d.problem ? `Needs: ${quote(d.problem)}.` : null, d.also ? `Last text: ${quote(d.also)}.` : null].filter(Boolean).join(" ") || "They haven't said what they need.",
    name: known.name,
    address: known.address,
  };
}
