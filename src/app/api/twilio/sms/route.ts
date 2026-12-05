import twilio from "twilio";
import { after } from "next/server";
import { forbidden, readTwilio, twiml } from "@/lib/http/twilio";
import { handleInboundSms, loadOrgByNumber } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";

/** Twilio "A message comes in" webhook. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const mr = new twilio.twiml.MessagingResponse();
  const org = await loadOrgByNumber(p.To);
  if (!org) return twiml(mr.toString());
  const { reply } = await handleInboundSms(org, { from: p.From, to: p.To, body: p.Body ?? "", sid: p.MessageSid });
  if (reply) mr.message(reply);
  after(() => runDueJobs().catch(console.error));
  return twiml(mr.toString());
}
