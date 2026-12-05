import twilio from "twilio";
import { env } from "@/lib/env";
import { forbidden, readTwilio, twiml } from "@/lib/http/twilio";
import { loadOrgByNumber, recordMissedCall } from "@/lib/workflows/engine";
import { after } from "next/server";
import { runDueJobs } from "@/lib/workflows/runner";

/**
 * Twilio "A call comes in" webhook for the client's tracking number.
 * Forwards to the office; if nobody answers, /dial-status records a missed call.
 */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const org = await loadOrgByNumber(p.To);
  const vr = new twilio.twiml.VoiceResponse();
  if (!org) {
    vr.say("Sorry, this number is not configured.");
    return twiml(vr.toString());
  }
  if (!org.office_phone) {
    // No forwarding number: every call is treated as missed.
    await recordMissedCall(org, { callSid: p.CallSid, from: p.From, to: p.To, dialStatus: "no-forwarding" });
    after(() => runDueJobs().catch(console.error));
    vr.say(`Thanks for calling ${org.name}. We'll text you right back.`);
    vr.hangup();
    return twiml(vr.toString());
  }
  const dial = vr.dial({
    timeout: 20,
    callerId: p.To,
    action: `${env.baseUrl()}/api/twilio/voice/dial-status`,
    method: "POST",
  });
  dial.number(org.office_phone);
  return twiml(vr.toString());
}
