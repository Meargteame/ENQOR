import { requireLead } from "@/lib/auth";
import { env } from "@/lib/env";
import { twilioAccountFor } from "@/lib/integrations/twilio-account";
import { findPhotos, isDemoMedia, mediaHeaders, safeMediaUrl } from "@/lib/workflows/photos";

/**
 * Shows a photo a customer texted. Files stay in the business's Twilio account; this passes one to a
 * team member who may see the lead, fetching it with the business's own Twilio credentials.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; sid: string; n: string }> }) {
  const { id, sid, n } = await params;
  const notFound = () => new Response("Not found", { status: 404 });
  let ctx;
  try {
    ctx = await requireLead(id);
  } catch {
    return notFound();
  }
  const media = /^\d$/.test(n) ? (await findPhotos(ctx.lead.id, sid))?.media[Number(n)] : undefined;
  if (!media) return notFound();
  if (isDemoMedia(media)) return Response.redirect(`${env.baseUrl()}/demo-photo.jpg`, 302);
  const url = safeMediaUrl(media.url);
  const account = await twilioAccountFor(ctx.org.id);
  if (!url || !account || !url.includes(`/Accounts/${account.sid}/`)) return notFound();
  // Twilio answers with a redirect to its file store; fetch follows it and leaves our credentials behind.
  const res = await fetch(url, {
    headers: { authorization: "Basic " + Buffer.from(`${account.sid}:${account.token}`).toString("base64") },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok || !res.body) return new Response("This photo isn't available from Twilio right now.", { status: 502 });
  return new Response(res.body, { headers: mediaHeaders(media.type) });
}
