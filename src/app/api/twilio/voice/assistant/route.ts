import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { handleTurn } from "@/lib/workflows/ai-answering";
import twilio from "twilio";

export const maxDuration = 20;

/**
 * One turn of a call the AI assistant took (see src/lib/workflows/ai-answering.ts): Twilio sends what the
 * caller said (SpeechResult) or pressed (Digits), and gets back what to say next. `turn` stops a repeated
 * request from doing anything twice.
 */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const org = await orgForTwilio(p);
  if (!org) {
    const vr = new twilio.twiml.VoiceResponse();
    vr.hangup();
    return twiml(vr.toString());
  }
  const turn = Number(new URL(req.url).searchParams.get("turn") ?? NaN);
  return twiml(await handleTurn(org, p, turn));
}
