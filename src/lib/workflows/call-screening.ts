/**
 * Call screening: a forwarded call only counts as answered when a person at the office presses 1.
 *
 * Why: Twilio reports a forwarded call as "completed" as soon as anything picks up, including the
 * office phone's voicemail. Before screening, a voicemail pickup inside 20 seconds counted as
 * answered, so the caller got no text, no lead was made and nobody was alerted.
 *
 * Flow (all webhooks signature-checked):
 *   1. /api/twilio/voice          <Dial answerOnBridge> the office; the office leg first runs /screen.
 *   2. /api/twilio/voice/screen   whisper to the office: "ENQOR call. Press 1 to accept."
 *   3. /api/twilio/voice/screen-result  Digits=1 → record the call as accepted, connect the caller.
 *                                       anything else / no key → hang up the office leg.
 *   4. /api/twilio/voice/dial-status    accepted AND completed → answered; everything else → missed
 *                                       (voicemail, no answer, busy, failed, hung up during the whisper).
 */
import "server-only";
import twilio from "twilio";
import { env } from "@/lib/env";
import { adminDb } from "@/lib/supabase/admin";
import { isWithheldNumber, normalizePhone } from "@/lib/workflows/rules";

export const WHISPER = "ENQOR call. Press 1 to accept.";
export const RING_SECONDS = 20;
const ACCEPTED = "accepted";


/** Show the office the caller's real number; fall back to the ENQOR number when it's withheld. */
export function callerIdFor(from: string | undefined, enqorNumber: string): string {
  return isWithheldNumber(from) ? enqorNumber : normalizePhone(from)!;
}

const screenUrl = (orgId: string, step: "screen" | "screen-result") =>
  `${env.baseUrl()}/api/twilio/voice/${step}?org=${encodeURIComponent(orgId)}`;

/** Step 1: ring the office; when someone (or something) picks up, play the whisper first. */
export function forwardTwiml(o: { orgId: string; officePhone: string; from?: string; enqorNumber: string }): string {
  const vr = new twilio.twiml.VoiceResponse();
  const dial = vr.dial({
    timeout: RING_SECONDS,
    callerId: callerIdFor(o.from, o.enqorNumber),
    // The caller keeps hearing ringing (and isn't connected) until the office accepts.
    answerOnBridge: true,
    action: `${env.baseUrl()}/api/twilio/voice/dial-status`,
    method: "POST",
  });
  dial.number({ url: screenUrl(o.orgId, "screen"), method: "POST" }, o.officePhone);
  return vr.toString();
}

/** Step 2: the whisper, heard only by the office. No key within ~10 s (e.g. voicemail) → hang up. */
export function screenTwiml(orgId: string): string {
  const vr = new twilio.twiml.VoiceResponse();
  const g = vr.gather({ numDigits: 1, timeout: 5, action: screenUrl(orgId, "screen-result"), method: "POST", actionOnEmptyResult: false });
  g.say(WHISPER);
  g.pause({ length: 1 });
  g.say(WHISPER);
  vr.hangup();
  return vr.toString();
}

/** Step 3: 1 connects the caller (empty response = bridge). Anything else hangs up the office leg. */
export function screenResultTwiml(digits: string | undefined): string {
  const vr = new twilio.twiml.VoiceResponse();
  if (digits?.trim() !== "1") vr.hangup();
  return vr.toString();
}

/**
 * Records that a person accepted, keyed by the caller's call (ParentCallSid). dial-status fills in
 * the real numbers and duration when the call ends.
 */
export async function markAccepted(orgId: string, parentCallSid: string, legFrom: string, legTo: string) {
  // The call was usually recorded as "ringing" when it came in; flip that row to accepted.
  const { data: updated } = await adminDb()
    .from("calls")
    .update({ dial_status: ACCEPTED, missed: false })
    .eq("org_id", orgId)
    .eq("call_sid", parentCallSid)
    .select("id");
  if (updated?.length) return;
  await adminDb()
    .from("calls")
    .upsert(
      { org_id: orgId, call_sid: parentCallSid, from_number: legFrom || "unknown", to_number: legTo || "unknown", dial_status: ACCEPTED, missed: false },
      { onConflict: "call_sid", ignoreDuplicates: true },
    );
}

export type CallRoute =
  | { ring: true }
  | { ring: false; dialStatus: "forwarded" | "forwarded-back" | "no-forwarding"; say: string };

/**
 * What to do with a call arriving at the ENQOR number (R-2).
 * - "forwarded" mode: the business's own number forwarded an unanswered call here, so it is already
 *   missed. Ringing the office would loop straight back, so text back at once instead.
 * - Twilio's ForwardedFrom equal to the office phone means the office forwarded the call back to us
 *   (forwarding set up without switching the mode): treat it as missed too, never ring again.
 * - No office phone: nothing to ring, so it's missed.
 */
export function routeIncomingCall(
  org: { name: string; office_phone: string | null; settings?: { calls?: { mode?: string } } | null },
  p: { ForwardedFrom?: string },
): CallRoute {
  const sorry = `Sorry we missed your call. ${org.name} will text you right away and call you back as soon as possible.`;
  if (org.settings?.calls?.mode === "forwarded") return { ring: false, dialStatus: "forwarded", say: sorry };
  if (!org.office_phone) return { ring: false, dialStatus: "no-forwarding", say: `Thanks for calling ${org.name}. We'll text you right back.` };
  const forwardedFrom = normalizePhone(p.ForwardedFrom);
  if (forwardedFrom && forwardedFrom === normalizePhone(org.office_phone)) return { ring: false, dialStatus: "forwarded-back", say: sorry };
  return { ring: true };
}

/**
 * Some phone systems forward a call showing the business's own number as the caller ID. Texting that
 * "caller" would text the business itself, so treat it like a withheld number (lead + alert, no text).
 */
export function realCaller(org: { office_phone: string | null; sms_number: string | null }, from: string | undefined): string {
  const n = normalizePhone(from);
  if (n && (n === normalizePhone(org.office_phone) || n === normalizePhone(org.sms_number))) return "anonymous";
  return from ?? "";
}

export const RINGING = "ringing";

/**
 * Step 0: note the call as soon as it comes in (FIX-LIST B-11). If Twilio's end-of-call request to
 * /dial-status never arrives, the job runner finds the call still "ringing" and records it as missed:
 * nobody pressed 1 (that would have made it "accepted"), so it can't have been answered.
 * Never throws: failing to note the call must not stop it ringing through.
 */
export async function noteIncomingCall(orgId: string, callSid: string, from: string, to: string) {
  try {
    await adminDb()
      .from("calls")
      .upsert(
        { org_id: orgId, call_sid: callSid, from_number: normalizePhone(from) ?? (from || "unknown"), to_number: to || "unknown", dial_status: RINGING, missed: false },
        { onConflict: "call_sid", ignoreDuplicates: true },
      );
  } catch (e) {
    console.error("couldn't note incoming call", e);
  }
}

export type DialOutcome = { answered: true } | { answered: false; reason: string };

/**
 * Step 4: answered only if a person pressed 1 AND the call then completed. Twilio says "completed"
 * whenever anything picked up, so on its own that proves nothing.
 */
export function classifyDial(dialCallStatus: string | undefined, accepted: boolean): DialOutcome {
  const status = dialCallStatus || "unknown";
  if (status === "completed" && accepted) return { answered: true };
  return { answered: false, reason: status === "completed" ? "not-accepted" : status };
}

/** Loads the "accepted" marker for this call, if a person pressed 1. */
export async function wasAccepted(orgId: string, callSid: string): Promise<boolean> {
  const { data } = await adminDb().from("calls").select("dial_status").eq("org_id", orgId).eq("call_sid", callSid).maybeSingle();
  return (data as { dial_status?: string } | null)?.dial_status === ACCEPTED;
}

/** A press of 1 that didn't end in a connected call (e.g. the caller hung up at that moment). */
export async function clearAccepted(orgId: string, callSid: string) {
  await adminDb().from("calls").delete().eq("org_id", orgId).eq("call_sid", callSid).eq("dial_status", ACCEPTED);
}
