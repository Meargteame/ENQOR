import twilio from "twilio";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { forwardTwiml, noteIncomingCall } from "@/lib/workflows/call-screening";
import { recordMissedCall } from "@/lib/workflows/engine";
import { after } from "next/server";
import { runDueJobs } from "@/lib/workflows/runner";

/**
 * Twilio "A call comes in" webhook for the client's tracking number.
 * Forwards to the office with a press-1 screen; unless a person accepts, /dial-status records a missed call.
 */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const org = await orgForTwilio(p);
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
  // Call screening: the office must press 1 for the call to count as answered (see call-screening.ts).
  await noteIncomingCall(org.id, p.CallSid, p.From, p.To);
  return twiml(forwardTwiml({ orgId: org.id, officePhone: org.office_phone, from: p.From, enqorNumber: p.To }));
}
