import twilio from "twilio";
import { forbidden, orgForTwilio, readTwilio, twiml } from "@/lib/http/twilio";
import { saveTranscript, saveVoicemail } from "@/lib/workflows/voicemail";

/**
 * R-3. Twilio calls this twice per voicemail (see src/lib/workflows/voicemail.ts):
 * - as the <Record> action when the recording ends (RecordingUrl, RecordingDuration) → hang up;
 * - as the transcribeCallback when the transcript is ready (TranscriptionText, TranscriptionStatus).
 */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return forbidden();
  const vr = new twilio.twiml.VoiceResponse();
  vr.hangup();
  const org = await orgForTwilio(p);
  if (!org) return twiml(vr.toString());
  if (p.TranscriptionStatus) {
    await saveTranscript(org, p);
  } else {
    // The team alert is a delayed job (it waits for the transcript); the every-minute runner sends it.
    await saveVoicemail(org, p);
  }
  return twiml(vr.toString());
}
