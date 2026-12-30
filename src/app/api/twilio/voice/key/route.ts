import twilio from "twilio";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { connectCall } from "@/lib/workflows/incoming-call";
import { NO_KEY, stopCall } from "@/lib/workflows/spam-calls";

/** The answer to "press any key". A key lets the call in; staying on the line in silence stops it. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const org = await orgForTwilio(p);
  if (!org) return forbidden();
  if (p.Digits) {
    const via = new URL(req.url).searchParams.get("via");
    const ForwardedFrom = via === "office" ? (org.office_phone ?? "other") : via ? "other" : undefined;
    return twiml(await connectCall(org, { CallSid: p.CallSid, From: p.From, To: p.To, ForwardedFrom }));
  }
  await stopCall(org.id, p, NO_KEY);
  const vr = new twilio.twiml.VoiceResponse();
  vr.say("Sorry, we didn't hear a key. Goodbye.");
  vr.hangup();
  return twiml(vr.toString());
}
