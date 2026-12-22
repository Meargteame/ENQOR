import twilio from "twilio";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { forwardTwiml, noteIncomingCall, realCaller, returnCallPhone, routeIncomingCall } from "@/lib/workflows/call-screening";
import { recordMissedCall } from "@/lib/workflows/engine";
import { after } from "next/server";
import { runDueJobs } from "@/lib/workflows/runner";
import { missedCallReply } from "@/lib/workflows/voicemail";

/**
 * Twilio "A call comes in" webhook for the client's tracking number.
 * Ring-office mode: forwards to the office with a press-1 screen; unless a person accepts, /dial-status
 * records a missed call. Forwarded mode (the business kept its own number, R-2), a call bounced back by
 * the office, or no office phone: the call is already missed, so record it and text back at once.
 * In forwarded mode a customer ringing the texting number back rings a mobile first (returnCallPhone).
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
  const route = routeIncomingCall(org, p);
  if (!route.ring || !org.office_phone) {
    const mobile = await returnCallPhone(org, { From: p.From, CallSid: p.CallSid, ForwardedFrom: p.ForwardedFrom });
    if (mobile) {
      await noteIncomingCall(org.id, p.CallSid, p.From, p.To);
      return twiml(forwardTwiml({ orgId: org.id, officePhone: mobile, from: p.From, enqorNumber: p.To }));
    }
    const dialStatus = route.ring ? "no-forwarding" : route.dialStatus;
    const from = realCaller(org, p.From);
    const { willText } = await recordMissedCall(org, { callSid: p.CallSid, from: p.From, to: p.To, dialStatus });
    after(() => runDueJobs().catch(console.error));
    return twiml(missedCallReply(org, { willText, from, opening: dialStatus === "no-forwarding" ? "thanks" : "sorry" }));
  }
  // Call screening: the office must press 1 for the call to count as answered (see call-screening.ts).
  await noteIncomingCall(org.id, p.CallSid, p.From, p.To);
  return twiml(forwardTwiml({ orgId: org.id, officePhone: org.office_phone, from: p.From, enqorNumber: p.To }));
}
