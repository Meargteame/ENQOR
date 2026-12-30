/**
 * Spam callers. Two separate tools:
 *
 * - The block list: a number a person at the business blocked. Its calls are refused and its texts get
 *   no answer, lead or alert.
 * - The key check (off by default): a caller the business doesn't know presses any key before the call
 *   goes on. Recorded calls can't. Only a caller who stays on the line without pressing is stopped: one
 *   who hangs up is still a missed call, because the job runner finds the call unfinished.
 *
 * A real customer must never disappear quietly, so every stopped call is kept and can be turned into a
 * lead, a text about gas or carbon monoxide always gets through, and a check that fails lets the call in.
 */
import "server-only";
import twilio from "twilio";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { captureError } from "@/lib/monitoring";
import { resolveSettings } from "@/lib/settings";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Lead, Organization } from "@/lib/types";
import { isOwnLine } from "./call-screening";
import { changeStatus, hasUpcomingVisit, logEvent, recordMissedCall } from "./engine";
import { isWithheldNumber, normalizePhone } from "./rules";

export const BLOCKED = "blocked";
export const NO_KEY = "no-key";
export const isStopped = (dialStatus: string | null | undefined) => dialStatus === BLOCKED || dialStatus === NO_KEY;
/** How far back stopped calls are listed. */
export const STOPPED_DAYS = 30;
const PAGE = 1000; // the most the database returns at once

const notThereYet = (e: { code?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205"));

// ---------------------------------------------------------------------------
// The block list
// ---------------------------------------------------------------------------
export type BlockedNumber = { phone: string; blocked_by: string | null; created_at: string };

/** Newest first. Null before the owner has run the migration: the feature is hidden until then. */
export async function blockedNumbers(orgId: string): Promise<BlockedNumber[] | null> {
  const out: BlockedNumber[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await adminDb().from("blocked_numbers").select("phone, blocked_by, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).order("phone").range(from, from + PAGE - 1);
    if (notThereYet(res.error)) return null;
    const rows = (must(res, "the blocked numbers") ?? []) as BlockedNumber[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Is this number blocked? Null before the migration has run. */
export async function blockState(orgId: string, phone: string): Promise<boolean | null> {
  const res = await adminDb().from("blocked_numbers").select("phone").eq("org_id", orgId).eq("phone", phone).maybeSingle();
  if (notThereYet(res.error)) return null;
  return Boolean(must(res, "the blocked numbers"));
}

/** For calls and texts as they come in. A check that fails lets them through. */
export async function isBlocked(orgId: string, from: string | null | undefined): Promise<boolean> {
  const phone = isWithheldNumber(from) ? null : normalizePhone(from);
  if (!phone) return false;
  try {
    return (await blockState(orgId, phone)) === true;
  } catch (e) {
    await captureError(e, { kind: "server", route: "blocked-numbers", orgId });
    return false;
  }
}

export async function blockNumber(org: Organization, typed: string, userId: string): Promise<string> {
  const phone = isWithheldNumber(typed) ? null : normalizePhone(typed);
  if (!phone) throw new UserError("Enter the phone number with its area code.");
  if (isOwnLine(org, phone)) throw new UserError("That's one of your own numbers.");
  const team = must(await adminDb().from("memberships").select("user_id").eq("org_id", org.id).eq("phone", phone).limit(1), "the team") as unknown[] | null;
  if (team?.length) throw new UserError("That number belongs to someone on your team.");
  const { error } = await adminDb().from("blocked_numbers").upsert({ org_id: org.id, phone, blocked_by: userId }, { onConflict: "org_id,phone", ignoreDuplicates: true });
  if (error) throw new Error(`Could not block the number: ${error.message}`);
  return phone;
}

export async function unblockNumber(orgId: string, phone: string): Promise<boolean> {
  const gone = must(await adminDb().from("blocked_numbers").delete().eq("org_id", orgId).eq("phone", phone).select("phone"), "the blocked number") as unknown[] | null;
  return Boolean(gone?.length);
}

const OPEN: Lead["status"][] = ["new", "contacted", "qualified", "quote_sent"];

/** Blocks the caller behind a lead and closes their open leads as spam. Someone with booked work isn't spam. */
export async function blockLead(org: Organization, lead: Lead, userId: string): Promise<string> {
  if (!lead.phone) throw new UserError("This lead has no phone number to block.");
  const same = (must(await adminDb().from("leads").select("*").eq("org_id", org.id).eq("phone", lead.phone), "their leads") ?? []) as Lead[];
  for (const l of same) {
    if (l.status === "booked" || (await hasUpcomingVisit(l.id))) throw new UserError("They have a booked job, so this looks like a real customer. If it isn't, block the number in Settings → Calls.");
  }
  const phone = await blockNumber(org, lead.phone, userId);
  await logEvent(lead, "number_blocked", {}, "user", userId);
  for (const l of same) if (OPEN.includes(l.status)) await changeStatus(org, l, "lost", userId, { lostReason: "spam" });
  return phone;
}

// ---------------------------------------------------------------------------
// Calls that were stopped
// ---------------------------------------------------------------------------
export type StoppedCall = { id: string; from_number: string; to_number: string; dial_status: string; created_at: string };

/** Keeps a record of a call that isn't let in. It isn't a missed call: no lead, text or alert. */
export async function stopCall(orgId: string, p: Record<string, string>, why: typeof BLOCKED | typeof NO_KEY): Promise<void> {
  const { error } = await adminDb()
    .from("calls")
    .upsert({ org_id: orgId, call_sid: p.CallSid, from_number: normalizePhone(p.From) ?? (p.From || "unknown"), to_number: p.To || "unknown", dial_status: why, missed: false }, { onConflict: "call_sid" });
  if (error) throw new Error(`Could not record the stopped call: ${error.message}`);
}

export async function stoppedCalls(orgId: string): Promise<StoppedCall[]> {
  const res = await adminDb()
    .from("calls")
    .select("id, from_number, to_number, dial_status, created_at")
    .eq("org_id", orgId)
    .in("dial_status", [BLOCKED, NO_KEY])
    .gte("created_at", new Date(Date.now() - STOPPED_DAYS * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(PAGE);
  return (must(res, "the stopped calls") ?? []) as StoppedCall[];
}

/** It was a customer after all: unblock them and make the call a lead. No text goes out, it's too late to say "sorry we missed you". */
export async function restoreCall(org: Organization, callId: string): Promise<Lead | null> {
  const call = must(await adminDb().from("calls").select("call_sid, from_number, to_number, dial_status").eq("org_id", org.id).eq("id", callId).maybeSingle(), "the call") as
    | (Omit<StoppedCall, "id" | "created_at"> & { call_sid: string })
    | null;
  if (!call || !isStopped(call.dial_status)) return null; // someone else already did it
  await unblockNumber(org.id, call.from_number);
  const { lead } = await recordMissedCall(org, { callSid: call.call_sid, from: call.from_number, to: call.to_number, dialStatus: "let-back-in", noText: true });
  return lead;
}

// ---------------------------------------------------------------------------
// The key check
// ---------------------------------------------------------------------------
/** Should this caller press a key first? Not when the business knows them, and not when that can't be checked. */
export async function mustPressKey(org: Organization, from: string | undefined): Promise<boolean> {
  if (!resolveSettings(org.settings).calls.keyCheck) return false;
  const phone = isWithheldNumber(from) ? null : normalizePhone(from);
  // No number, or the phone system shows one of our own lines: could be anyone.
  if (!phone || isOwnLine(org, phone)) return true;
  try {
    const known = await Promise.all(
      ["leads", "customers", "memberships"].map(async (t) => must(await adminDb().from(t).select("phone").eq("org_id", org.id).eq("phone", phone).limit(1), "who is calling") as unknown[] | null),
    );
    return !known.some((rows) => rows?.length);
  } catch (e) {
    await captureError(e, { kind: "server", route: "key-check", orgId: org.id });
    return false;
  }
}

/**
 * `forwardedFrom` travels in the address as "office" or "other", because Twilio only promises it on the
 * first request and it decides whether the office may be rung.
 */
export function keyCheckTwiml(org: Pick<Organization, "name" | "office_phone">, forwardedFrom: string | undefined): string {
  const via = !forwardedFrom ? "" : normalizePhone(forwardedFrom) === normalizePhone(org.office_phone) ? "?via=office" : "?via=other";
  const vr = new twilio.twiml.VoiceResponse();
  // finishOnKey "" so that # counts as a key too. Silence is sent on as well, as an empty answer.
  const g = vr.gather({ input: ["dtmf"], numDigits: 1, finishOnKey: "", timeout: 6, actionOnEmptyResult: true, action: `${env.baseUrl()}/api/twilio/voice/key${via}`, method: "POST" });
  const ask = "To continue, press any key on your phone.";
  g.say(`Thanks for calling ${org.name}. ${ask}`);
  g.pause({ length: 4 });
  g.say(ask);
  return vr.toString();
}
