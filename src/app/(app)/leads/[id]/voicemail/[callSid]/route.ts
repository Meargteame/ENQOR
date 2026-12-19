import { requireLead } from "@/lib/auth";
import { twilioAccountFor } from "@/lib/integrations/twilio-account";
import { findVoicemail, safeRecordingUrl } from "@/lib/workflows/voicemail";

/**
 * Plays a voicemail (R-3). Recordings stay in the business's Twilio account; this streams one to a
 * team member who may see the lead, fetching it with the business's own Twilio credentials.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; callSid: string }> }) {
  const { id, callSid } = await params;
  const notFound = () => new Response("Not found", { status: 404 });
  let ctx;
  try {
    ctx = await requireLead(id);
  } catch {
    return notFound();
  }
  const vm = await findVoicemail(ctx.lead.id, callSid);
  const url = safeRecordingUrl(vm?.data.recording_url);
  const account = await twilioAccountFor(ctx.org.id);
  if (!vm || !url || !account || !url.includes(`/Accounts/${account.sid}/`)) return notFound();
  const res = await fetch(`${url}.mp3`, {
    headers: { authorization: "Basic " + Buffer.from(`${account.sid}:${account.token}`).toString("base64") },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok || !res.body) return new Response("The recording isn't available from Twilio right now.", { status: 502 });
  return new Response(res.body, {
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "private, max-age=3600",
      "content-disposition": `inline; filename="voicemail-${callSid}.mp3"`,
    },
  });
}
