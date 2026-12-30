import twilio from "twilio";
import { after } from "next/server";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { handleInboundSms } from "@/lib/workflows/engine";
import { mediaFrom } from "@/lib/workflows/photos";
import { runDueJobs } from "@/lib/workflows/runner";

/** Twilio "A message comes in" webhook. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const mr = new twilio.twiml.MessagingResponse();
  const org = await orgForTwilio(p);
  if (!org) return twiml(mr.toString());
  const { reply } = await handleInboundSms(org, { from: p.From, to: p.To, body: p.Body ?? "", sid: p.MessageSid, media: mediaFrom(p) });
  // Someone texting an ad number is answered from the main one: it's registered for texting, and later texts come from it too.
  if (reply) mr.message(org.sms_number && p.To !== org.sms_number ? { from: org.sms_number } : {}, reply);
  after(() => runDueJobs().catch(console.error));
  return twiml(mr.toString());
}
