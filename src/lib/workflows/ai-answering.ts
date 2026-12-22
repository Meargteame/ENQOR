/**
 * AI call answering: when nobody at the business picks up, an AI assistant talks to the caller, takes
 * down what they need and, if booking is on, books a visit. Off unless three things are all true: the
 * server has AI_CALLS_LIVE=true, it has an Anthropic key, and whoever runs ENQOR switched it on for that
 * business in the operator console. While any is missing, calls go exactly where they went before.
 *
 * Flow (all webhooks signature-checked, see /api/twilio/voice/assistant):
 *   1. missed call → recordMissedCall as always (lead, call-back task, clock), with the caller's text and
 *      the team's alert held while the assistant is on the phone
 *   2. <Gather speech> plays a sentence, Twilio sends back the caller's words, one turn at a time
 *   3. each turn: fixed rules first (gas, a person, "don't record me"), then one question to the AI
 *   4. the end: the team gets a summary, and the caller a text that fits what happened
 *
 * If anything fails, the caller is offered voicemail and gets the usual text. Nothing new in the
 * database: the conversation is one "ai_call" event on the lead, like a voicemail.
 */
import "server-only";
import { after } from "next/server";
import twilio from "twilio";
import { aiReady, askForJson } from "@/lib/ai/claude";
import { env } from "@/lib/env";
import { captureError } from "@/lib/monitoring";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Appointment, Lead, Organization } from "@/lib/types";
import {
  MAX_MINUTES,
  MAX_TURNS,
  DANGER_LINE,
  TEXT_QUESTION,
  TURN_SCHEMA,
  asksIfAi,
  greeting,
  nextQuestion,
  readTurn,
  refusesTranscript,
  safeSay,
  saidNo,
  saidYes,
  spokenWindow,
  systemPrompt,
  turnInput,
  wantsPerson,
  type CallNotes,
  type Line,
} from "./ai-answering-rules";
import { allowVisitTexts, bookByPhone, findOpenSlots, hasScheduledVisit } from "./booking";
import { isDanger, type Slot } from "./booking-rules";
import { realCaller } from "./call-screening";
import { enqueue, isOptedOut, logEvent, recordMissedCall, settingsOf, startUrgentClock } from "./engine";
import { cleanName, describeTime, guessServiceType, isBusinessOpen, isTextableNumber, isWithheldNumber, nextOpenTime, normalizePhone, urgentReason } from "./rules";
import { leadForCall, missedCallReply, missedCallTwiml } from "./voicemail";

/** Read by Twilio itself, so it needs no voice provider. About a third of a cent per 100 letters. */
const VOICE = "Polly.Joanna-Neural";
/** With no word from Twilio for this long, the caller has hung up. A caller can talk for 60 s in one go. */
const GONE_MS = 90_000;
const CALLS_PER_CALLER_PER_DAY = 3;
const MAX_OPEN_TIMES = 20;

type Outcome = "booked" | "message" | "voicemail" | "hung_up" | "danger" | "declined" | "failed";

export interface AiCallData extends CallNotes {
  call_sid: string;
  from: string | null;
  status: "live" | "done";
  outcome: Outcome | null;
  turn: number;
  started_at: string;
  last_at: string;
  silences: number;
  stage: "talk" | "confirm_visit" | "confirm_texts";
  lines: Line[];
  /** The time read back to the caller, waiting for their yes. */
  picked: Slot | null;
  appointment: string | null;
  visit: Slot | null;
  /** Which of the lead's details came from this call, so only those are corrected or taken back. */
  filled: Array<"name" | "address" | "message" | "phone">;
  /** What Twilio was last told to say, so a repeated request gets the same answer. */
  say: string;
}
type Call = { id: number; data: AiCallData };

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------
/** Records a call nobody took, and says what the caller hears: the assistant if it's on, else what they always heard. */
export async function answerMissedCall(
  org: Organization,
  p: { CallSid: string; From: string; To: string },
  o: { dialStatus: string; opening?: "sorry" | "thanks" },
): Promise<string> {
  const from = realCaller(org, p.From);
  const assistant = await canAnswer(org, from);
  const r = await recordMissedCall(org, { callSid: p.CallSid, from: p.From, to: p.To, dialStatus: o.dialStatus, assistant });
  if (assistant) {
    try {
      const xml = await startCall(org, r.lead, p.CallSid, from);
      if (xml) return xml;
    } catch (e) {
      console.error("the assistant couldn't start", e);
    }
  }
  return missedCallReply(org, { willText: r.willText, from, opening: o.opening });
}

/** Is the assistant on for this business, and inside its limits? Anything unclear means no. */
async function canAnswer(org: Organization, from: string): Promise<boolean> {
  const { aiAnswering } = settingsOf(org);
  if (!aiAnswering.enabled || !aiReady() || org.automation_paused) return false;
  try {
    const now = new Date();
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const rows = must(
      await adminDb().from("lead_events").select("created_at, data").eq("org_id", org.id).eq("type", "ai_call").gte("created_at", month).limit(aiAnswering.monthlyCalls),
      "this month's assistant calls",
    ) as Array<{ created_at: string; data: AiCallData }> | null;
    if ((rows?.length ?? 0) >= aiAnswering.monthlyCalls) return false;
    const number = normalizePhone(from);
    const today = (rows ?? []).filter((e) => number && e.data.from === number && now.getTime() - new Date(e.created_at).getTime() < 86_400_000);
    return today.length < CALLS_PER_CALLER_PER_DAY;
  } catch (e) {
    console.error("couldn't check the assistant's limits", e);
    return false;
  }
}

async function startCall(org: Organization, lead: Lead | null, callSid: string, from: string): Promise<string | null> {
  lead ??= await leadForCall(org.id, callSid);
  if (!lead) return null;
  const before = await findCall(lead.id, callSid);
  if (before) return before.data.status === "live" ? listen(before.data) : null; // Twilio asked twice
  const data: AiCallData = {
    call_sid: callSid,
    from: isWithheldNumber(from) ? null : normalizePhone(from),
    status: "live",
    outcome: null,
    turn: 0,
    started_at: new Date().toISOString(),
    last_at: new Date().toISOString(),
    silences: 0,
    stage: "talk",
    lines: [],
    name: lead.name,
    address: lead.address,
    callback: null,
    problem: null,
    urgent: lead.urgency === "emergency",
    picked: null,
    appointment: null,
    visit: null,
    filled: [],
    say: greeting(org.name),
  };
  await logEvent(lead, "ai_call", data as unknown as Record<string, unknown>, "customer");
  // logEvent never throws. Without its record the call couldn't be followed, so voicemail takes it.
  return (await findCall(lead.id, callSid)) ? listen(data) : null;
}

// ---------------------------------------------------------------------------
// One turn
// ---------------------------------------------------------------------------
export async function handleTurn(org: Organization, p: { CallSid?: string; SpeechResult?: string; Digits?: string }, turn: number): Promise<string> {
  const lead = p.CallSid ? await leadForCall(org.id, p.CallSid) : null;
  const call = lead ? await findCall(lead.id, p.CallSid!) : null;
  if (!lead || !call) return hangUp(`Sorry, something went wrong. ${org.name} will call you back. Goodbye.`);
  if (call.data.status === "done") return hangUp("Goodbye.");
  if (turn !== call.data.turn) return listen(call.data); // the same request again: same words, nothing done twice
  try {
    return await takeTurn(org, lead, call, (p.SpeechResult ?? "").replace(/\s+/g, " ").trim().slice(0, 1200), p.Digits?.trim() ?? "");
  } catch (e) {
    // Whoever runs ENQOR must hear about this (a used-up AI balance looks just like it).
    await captureError(e, { kind: "server", route: "/api/twilio/voice/assistant", orgId: org.id }).catch(() => undefined);
    return toVoicemail(org, lead, call, "failed", "I'm sorry, I can't take the rest down myself.");
  }
}

async function takeTurn(org: Organization, lead: Lead, call: Call, speech: string, digits: string): Promise<string> {
  const d = call.data;

  if (!speech && !digits) {
    if (d.silences >= 1) return finish(org, lead, call, d.appointment ? "booked" : "hung_up", `I can't hear you, so I'll end the call here. ${await callBackLine(org, d)} Goodbye.`);
    d.silences++;
    return say(call, `Sorry, I didn't hear anything. ${d.stage === "confirm_texts" ? TEXT_QUESTION : d.stage === "confirm_visit" && d.picked ? visitQuestion(d.picked, org.timezone) : nextQuestion(d, needsCallback(lead))}`);
  }
  d.silences = 0;

  // Fixed rules come before the AI hears anything.
  if (speech && isDanger(speech)) {
    d.lines.push({ who: "caller", text: speech });
    await markUrgent(org, lead, d, "gas or carbon monoxide", { tellNow: false }); // the call ends here, so its summary goes now
    await fillLead(lead, d, { problem: speech });
    return finish(org, lead, call, "danger", DANGER_LINE);
  }
  if (refusesTranscript(speech)) {
    d.lines = [];
    if (d.appointment) return finish(org, lead, call, "booked", `Understood. I'll stop here. ${await callBackLine(org, d)} Goodbye.`);
    await forget(lead, d);
    return finish(org, lead, call, "declined", `Understood. I'll stop here, and what you said won't be kept. ${await callBackLine(org, d)} Goodbye.`);
  }
  if (asksIfAi(speech)) {
    d.lines.push({ who: "caller", text: speech });
    d.stage = d.stage === "confirm_texts" ? d.stage : "talk";
    d.picked = null;
    if (d.stage === "confirm_texts") return say(call, `I'm an AI assistant for ${org.name}, not a person. ${TEXT_QUESTION}`);
    return say(call, `I'm an AI assistant for ${org.name}, not a person. You can say "person" to leave a message, or I can take the details. ${nextQuestion(d, needsCallback(lead))}`);
  }
  if (digits === "0" || wantsPerson(speech)) {
    if (speech) d.lines.push({ who: "caller", text: speech });
    return toVoicemail(org, lead, call, "voicemail", "Of course. Nobody can pick up right now.");
  }

  if (d.stage === "confirm_texts") {
    if (speech) d.lines.push({ who: "caller", text: speech });
    const yes = digits === "1" || saidYes(speech);
    if (yes) await allowVisitTexts(lead, d.appointment!, TEXT_QUESTION);
    return finish(org, lead, call, "booked", `${yes ? "Thanks, that's on its way." : "No problem, we won't text you about it."} ${org.name} will see you ${spokenWindow(d.visit!, org.timezone)}. Goodbye.`);
  }

  if (speech) d.lines.push({ who: "caller", text: speech });
  const { emergencyKeywords } = settingsOf(org);
  const word = urgentReason(speech, emergencyKeywords);
  if (word) await markUrgent(org, lead, d, word);

  if (d.stage === "confirm_visit" && d.picked) {
    const slot = d.picked;
    if (digits === "1" || saidYes(speech)) return book(org, lead, call, slot);
    d.picked = null;
    d.stage = "talk";
    if (digits === "2" || (saidNo(speech) && speech.split(" ").length < 3)) return say(call, "No problem. What day or time would suit you better?");
  }

  const callerTurns = d.lines.filter((l) => l.who === "caller").length;
  if (callerTurns > MAX_TURNS || Date.now() - Date.parse(d.started_at) > MAX_MINUTES * 60_000) return finish(org, lead, call, "message", await goodbye(org, d));

  // --- the AI's turn ---------------------------------------------------------
  const settings = settingsOf(org);
  const visitAlready = await hasScheduledVisit(lead);
  // Someone without heat needs the on-call person tonight, not a window on Thursday.
  const canBook = settings.booking.enabled && settings.booking.windows.length > 0 && !visitAlready && !d.urgent;
  const open = canBook ? (await findOpenSlots(org)).slice(0, MAX_OPEN_TIMES) : [];
  const answer = readTurn(
    await askForJson({
      system: systemPrompt({ company: org.name, facts: settings.aiAnswering.facts, feeNote: settings.booking.feeNote }),
      user: turnInput({ notes: d, needsCallback: needsCallback(lead), openTimes: open.map((s) => spokenWindow(s, org.timezone)), visit: visitAlready ? "They already have a visit booked" : null, lines: d.lines }),
      schema: TURN_SCHEMA,
    }),
  );
  if (!answer) throw new Error("the AI's answer wasn't usable");

  await fillLead(lead, d, { name: answer.name, address: answer.address, problem: answer.problem, callback: answer.callback_number });
  if (answer.urgent && !d.urgent) await markUrgent(org, lead, d, "sounded urgent on the call");

  const slot = !d.urgent && answer.slot > 0 ? open[answer.slot - 1] : undefined;
  if (slot) {
    // The AI only suggests a time. The visit is booked after a fixed question and the caller's own yes.
    if (!d.address) return say(call, `I can do ${spokenWindow(slot, org.timezone)}. ${d.name ? "What's the address for the visit?" : "What's your name, and the address for the visit?"}`);
    d.picked = slot;
    d.stage = "confirm_visit";
    return say(call, visitQuestion(slot, org.timezone, d.address));
  }
  const missing = !d.problem || (needsCallback(lead) && !d.callback);
  if (answer.done && !missing) return finish(org, lead, call, "message", await goodbye(org, d));
  return say(call, safeSay(answer.say, { allowed: `${settings.aiAnswering.facts ?? ""} ${settings.booking.feeNote ?? ""}`, next: nextQuestion(d, needsCallback(lead)) }));
}

const visitQuestion = (s: Slot, tz: string, address?: string | null) => `So that's ${spokenWindow(s, tz)}${address ? `, at ${address}` : ""}. Shall I book it? Please say yes or no.`;

async function book(org: Organization, lead: Lead, call: Call, slot: Slot): Promise<string> {
  const d = call.data;
  const appt = await bookByPhone(org, lead, slot, d.call_sid);
  d.picked = null;
  d.stage = "talk";
  if (!appt) return say(call, "Sorry, that time has just gone. What other day or time would suit you?");
  d.appointment = appt.id;
  d.visit = slot;
  const canText = settingsOf(org).texting.live && d.from !== null && d.from === normalizePhone(lead.phone) && isTextableNumber(lead.phone) && !(await isOptedOut(org.id, lead.phone!).catch(() => true));
  if (!canText) return finish(org, lead, call, "booked", `You're booked for ${spokenWindow(slot, org.timezone)}. If anything changes, please call us again. Goodbye.`);
  d.stage = "confirm_texts";
  return say(call, `You're booked for ${spokenWindow(slot, org.timezone)}. ${TEXT_QUESTION}`);
}

/** We need a number from callers who hid theirs. */
const needsCallback = (lead: Lead) => !lead.phone;

async function markUrgent(org: Organization, lead: Lead, d: AiCallData, word: string, { tellNow } = { tellNow: true }) {
  if (d.urgent && lead.urgency === "emergency") return;
  d.urgent = true;
  if (lead.urgency !== "emergency") {
    must(await adminDb().from("leads").update({ urgency: "emergency" }).eq("id", lead.id), "the lead");
    lead.urgency = "emergency";
    await startUrgentClock(lead, { word, channel: "call" });
  }
  if (!tellNow) return;
  // The on-call person hears now, not when the call ends.
  await alertTeam(org, lead, d.call_sid, "urgent");
  runSoon();
}

/** Puts what the caller said on the lead. Never replaces something the business already had. */
async function fillLead(lead: Lead, d: AiCallData, got: { name?: string; address?: string; problem?: string; callback?: string }) {
  const patch: Partial<Lead> = {};
  const put = (field: "name" | "address" | "message" | "phone", value: string) => {
    if (lead[field] && !d.filled.includes(field)) return;
    patch[field] = value;
    if (!d.filled.includes(field)) d.filled.push(field);
  };
  const name = cleanName(got.name);
  if (name) put("name", (d.name = name));
  if (got.address && /\d/.test(got.address)) put("address", (d.address = got.address));
  if (got.problem) {
    put("message", got.problem);
    if (lead.service_type === "other") {
      const type = guessServiceType(got.problem);
      if (type !== "other") patch.service_type = type;
    }
    d.problem = got.problem;
  }
  const number = normalizePhone(got.callback);
  if (number && isTextableNumber(number)) {
    d.callback = number;
    put("phone", number);
  }
  for (const k of Object.keys(patch) as Array<keyof Lead>) if (patch[k] === lead[k]) delete patch[k];
  if (!Object.keys(patch).length) return;
  must(await adminDb().from("leads").update(patch).eq("id", lead.id), "the caller's details");
  Object.assign(lead, patch);
  if (lead.customer_id && (patch.name || patch.address)) {
    const c = must(await adminDb().from("customers").select("name, address").eq("id", lead.customer_id).maybeSingle(), "their record") as { name: string | null; address: string | null } | null;
    const fill = { ...(c && !c.name && patch.name ? { name: patch.name } : {}), ...(c && !c.address && patch.address ? { address: patch.address } : {}) };
    if (Object.keys(fill).length) must(await adminDb().from("customers").update(fill).eq("id", lead.customer_id), "their record");
  }
}

/** They didn't want the call written down: takes back what this call added to the lead. */
async function forget(lead: Lead, d: AiCallData) {
  if (d.filled.length) must(await adminDb().from("leads").update(Object.fromEntries(d.filled.map((f) => [f, null]))).eq("id", lead.id), "the caller's details");
  Object.assign(d, { filled: [], name: null, address: null, callback: null, problem: null, picked: null, say: "" });
}

// ---------------------------------------------------------------------------
// What Twilio hears back
// ---------------------------------------------------------------------------
/** Says the current line and listens for the answer. Silence comes back as an empty turn. */
function listen(d: AiCallData): string {
  const vr = new twilio.twiml.VoiceResponse();
  const g = vr.gather({
    input: ["speech", "dtmf"],
    numDigits: 1,
    timeout: 6,
    speechTimeout: "auto",
    language: "en-US",
    actionOnEmptyResult: true,
    action: `${env.baseUrl()}/api/twilio/voice/assistant?turn=${d.turn}`,
    method: "POST",
  });
  g.say({ voice: VOICE }, d.say);
  return vr.toString();
}

function hangUp(text: string): string {
  const vr = new twilio.twiml.VoiceResponse();
  vr.say({ voice: VOICE }, text);
  vr.hangup();
  return vr.toString();
}

async function say(call: Call, text: string): Promise<string> {
  const d = call.data;
  d.say = text;
  d.lines.push({ who: "assistant", text });
  d.turn++;
  await save(call);
  return listen(d);
}

async function callBackLine(org: Organization, d: AiCallData): Promise<string> {
  if (d.appointment && d.visit) return `You're booked for ${spokenWindow(d.visit, org.timezone)}.`;
  if (d.urgent) return "Our on-call team has been alerted.";
  const now = new Date();
  const { businessHours } = settingsOf(org);
  if (isBusinessOpen(now, org.timezone, businessHours)) return `${org.name} will call you back shortly.`;
  const next = nextOpenTime(now, org.timezone, businessHours);
  return next ? `${org.name} will call you back ${describeTime(next, now, org.timezone)}.` : `${org.name} will call you back.`;
}

const goodbye = async (org: Organization, d: AiCallData) => `Thank you${d.name ? `, ${d.name.split(" ")[0]}` : ""}. I've passed that on. ${await callBackLine(org, d)} Goodbye.`;

/** Hands over to the voicemail the business already has (or a plain goodbye when voicemail is off). */
async function toVoicemail(org: Organization, lead: Lead, call: Call, outcome: "voicemail" | "failed", why: string): Promise<string> {
  await close(org, lead, call, call.data.appointment ? "booked" : outcome).catch((e) => console.error("couldn't close the assistant's call", e));
  return missedCallTwiml(org, `${why} ${await callBackLine(org, call.data)}`, "Please leave a message after the beep.");
}

async function finish(org: Organization, lead: Lead, call: Call, outcome: Outcome, last: string): Promise<string> {
  call.data.lines.push({ who: "assistant", text: last });
  await close(org, lead, call, outcome);
  return hangUp(last);
}

// ---------------------------------------------------------------------------
// The end of a call
// ---------------------------------------------------------------------------
async function close(org: Organization, lead: Lead, call: Call, outcome: Outcome, now = true) {
  call.data.status = "done";
  call.data.outcome = outcome;
  await save(call);
  if (spoke(call.data)) await alertTeam(org, lead, call.data.call_sid, "end");
  // The caller's text and the team's missed-call alert waited for this.
  const held = must(await adminDb().from("jobs").select("id, payload").eq("lead_id", lead.id).eq("status", "pending"), "what was held for the call") as Array<{ id: string; payload: { assistantCall?: string } }> | null;
  const ids = (held ?? []).filter((j) => j.payload?.assistantCall === call.data.call_sid).map((j) => j.id);
  if (ids.length) await adminDb().from("jobs").update({ run_at: new Date().toISOString() }).in("id", ids).eq("status", "pending");
  if (now) runSoon();
}

/** Did they say anything worth passing on? */
const spoke = (d: AiCallData) => d.outcome === "danger" || Boolean(d.appointment) || d.lines.some((l) => l.who === "caller");

const alertTeam = (org: Organization, lead: Lead, callSid: string, when: "urgent" | "end") =>
  enqueue({ orgId: org.id, leadId: lead.id, kind: "staff_notify", payload: { reason: "ai_call", callSid }, dedupeKey: `notify:ai:${callSid}:${when}` });

function runSoon() {
  after(async () => {
    const { runDueJobs } = await import("./runner");
    await runDueJobs().catch(console.error);
  });
}

/**
 * For the job runner: what became of the call a message is waiting for. Also notices a caller who hung
 * up, since Twilio doesn't say so. Null = the assistant never took the call, so everything goes as usual.
 */
export async function settleCall(org: Organization, lead: Lead, callSid: string): Promise<{ live: boolean; spoke: boolean; data: AiCallData } | null> {
  const call = await findCall(lead.id, callSid);
  if (!call) return null;
  if (call.data.status === "live") {
    if (Date.now() - Date.parse(call.data.last_at) < GONE_MS) return { live: true, spoke: false, data: call.data };
    await close(org, lead, call, call.data.appointment ? "booked" : "hung_up", false);
  }
  return { live: false, spoke: spoke(call.data), data: call.data };
}

/** The team's alert, in plain words. */
export function callSummary(d: AiCallData, lead: Pick<Lead, "address" | "name">, visit: string | null, callback: string | null): string {
  const parts = [d.problem ? `${/[.!?]$/.test(d.problem) ? d.problem : `${d.problem}.`}` : d.outcome === "danger" ? "They mentioned gas or carbon monoxide." : "They didn't say what they need."];
  if (d.status === "live") parts.push("They're on the phone with the assistant now.");
  else if (d.outcome === "danger") parts.push("They were told to leave the home and call 911.");
  else if (visit) parts.push(`Booked: ${visit}.`);
  else if (d.outcome === "hung_up") parts.push("They hung up before the end.");
  else if (d.outcome === "voicemail") parts.push("They asked for a person.");
  else if (d.outcome === "failed") parts.push("The assistant had to stop part way.");
  if (d.name && d.name !== lead.name) parts.push(`They gave the name ${d.name}.`);
  if (d.address && d.address !== lead.address) parts.push(`They gave the address ${d.address}.`);
  if (callback) parts.push(`They asked to be called on ${callback}.`);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------
export async function findCall(leadId: string, callSid: string): Promise<Call | null> {
  const rows = must(await adminDb().from("lead_events").select("id, data").eq("lead_id", leadId).eq("type", "ai_call"), "the assistant's call") as Call[] | null;
  return (rows ?? []).find((e) => e.data?.call_sid === callSid) ?? null;
}

async function save(call: Call) {
  call.data.last_at = new Date().toISOString();
  must(await adminDb().from("lead_events").update({ data: call.data }).eq("id", call.id), "the assistant's call");
}

/** For the alert: the visit booked on this call, if it still stands. */
export async function visitFromCall(d: AiCallData): Promise<Appointment | null> {
  if (!d.appointment) return null;
  return (must(await adminDb().from("appointments").select("*").eq("id", d.appointment).eq("status", "scheduled").maybeSingle(), "the visit") as Appointment | null) ?? null;
}

