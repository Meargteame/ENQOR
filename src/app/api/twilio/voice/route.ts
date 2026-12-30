import twilio from "twilio";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { noteIncomingCall } from "@/lib/workflows/call-screening";
import { connectCall } from "@/lib/workflows/incoming-call";
import { BLOCKED, isBlocked, keyCheckTwiml, mustPressKey, stopCall } from "@/lib/workflows/spam-calls";

/**
 * Twilio "A call comes in" webhook for the client's tracking number.
 * Blocked callers are refused, and with the key check on, callers nobody knows press a key first (/key).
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
  if (await isBlocked(org.id, p.From)) {
    await stopCall(org.id, p, BLOCKED).catch((e) => console.error("couldn't record a blocked call", e));
    vr.reject({ reason: "rejected" }); // never answered, so Twilio doesn't charge for it
    return twiml(vr.toString());
  }
  if (await mustPressKey(org, p.From)) {
    // Noted first: a caller who hangs up during the question is picked up as a missed call.
    await noteIncomingCall(org.id, p.CallSid, p.From, p.To);
    return twiml(keyCheckTwiml(org, p.ForwardedFrom));
  }
  return twiml(await connectCall(org, { CallSid: p.CallSid, From: p.From, To: p.To, ForwardedFrom: p.ForwardedFrom }));
}
