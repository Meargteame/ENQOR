import twilio from "twilio";
import { after } from "next/server";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { recordMissedCall, recordReturnedCall } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { adminDb } from "@/lib/supabase/admin";
import { normalizePhone } from "@/lib/workflows/rules";
import { callbackPhone, classifyDial, clearAccepted, realCaller, wasAccepted } from "@/lib/workflows/call-screening";
import { resolveSettings } from "@/lib/settings";
import { missedCallReply } from "@/lib/workflows/voicemail";

/**
 * Called by Twilio when the forwarded call ends. It only counts as answered when a person at the
 * office pressed 1 (call screening). Voicemail, no answer, busy, failed, or a hang-up during the
 * whisper are all missed calls: text-back, lead and alert, like any other missed call.
 */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const vr = new twilio.twiml.VoiceResponse();
  const org = await orgForTwilio(p);
  if (!org) {
    vr.hangup();
    return twiml(vr.toString());
  }
  const accepted = await wasAccepted(org.id, p.CallSid);
  const outcome = classifyDial(p.DialCallStatus, accepted);
  if (outcome.answered) {
    await adminDb()
      .from("calls")
      .update({
        from_number: normalizePhone(p.From) ?? p.From,
        to_number: p.To,
        dial_status: "completed",
        duration_s: Number(p.DialCallDuration ?? 0),
        missed: false,
      })
      .eq("org_id", org.id)
      .eq("call_sid", p.CallSid);
    // In forwarded mode only a customer returning our text ever gets through, so they've been reached.
    // Best effort: Twilio must still get a clean answer, or it would ring the backup after a good call.
    if (resolveSettings(org.settings).calls.mode === "forwarded") {
      await callbackPhone(org)
        .then((mobile) => recordReturnedCall(org, p.From, mobile))
        .catch((e) => console.error("couldn't mark the returned call as reached", e));
    }
    vr.hangup();
    return twiml(vr.toString());
  }
  // Someone pressed 1 but the call never connected (e.g. the caller hung up at that moment).
  if (accepted) await clearAccepted(org.id, p.CallSid);
  const from = realCaller(org, p.From);
  const { willText } = await recordMissedCall(org, { callSid: p.CallSid, from: p.From, to: p.To, dialStatus: outcome.reason });
  after(() => runDueJobs().catch(console.error));
  return twiml(missedCallReply(org, { willText, from }));
}
