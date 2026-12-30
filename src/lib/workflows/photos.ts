/**
 * Photos by text: pictures (and videos or files) people text to the business number.
 *
 * Like voicemails, the files stay in the business's own Twilio account and nothing new is needed in the
 * database: a "photos" event on the lead says which text they came with and where Twilio keeps them.
 * /leads/[id]/media/[sid]/[n] shows one to a teammate who may see the lead.
 */
import "server-only";
import { isSimulated } from "@/lib/env";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Lead } from "@/lib/types";

export type Media = { url: string; type: string };
export type PhotosData = { sid: string; media: Media[] };

/** Stands in for a real Twilio file in demo mode. */
export const DEMO_MEDIA: Media = { url: "demo", type: "image/jpeg" };
/** Twilio's own limit per message. */
const MAX_MEDIA = 10;

/** Twilio's media address, checked to be a file in Twilio's API before we ever fetch it. */
export function safeMediaUrl(raw: string | undefined): string | null {
  try {
    const u = new URL(raw ?? "");
    if (u.protocol !== "https:" || u.host !== "api.twilio.com" || u.username || u.password) return null;
    if (!/^\/2010-04-01\/Accounts\/AC[0-9a-fA-F]{32}\/Messages\/(?:MM|SM)[0-9a-fA-F]{32}\/Media\/ME[0-9a-fA-F]{32}$/.test(u.pathname)) return null;
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

/** The files on a Twilio "message comes in" webhook (NumMedia, MediaUrl0, MediaContentType0…). */
export function mediaFrom(p: Record<string, string>): Media[] {
  const n = Math.min(MAX_MEDIA, Math.max(0, Number.parseInt(p.NumMedia ?? "0", 10) || 0));
  return Array.from({ length: n }, (_, i) => ({ url: safeMediaUrl(p[`MediaUrl${i}`]), type: (p[`MediaContentType${i}`] ?? "").toLowerCase().split(";")[0]!.trim() }))
    .filter((m): m is Media => m.url !== null);
}

const PLACEHOLDER = /^\(sent (?:a photo|photos|a video|a file|files)\)$/;
/** What a text without words says in alerts and on the lead. No numbers, so it's never read as an answer such as "2". */
export function mediaPlaceholder(media: Media[]): string {
  if (media.every((m) => m.type.startsWith("image/"))) return media.length > 1 ? "(sent photos)" : "(sent a photo)";
  if (media.length > 1) return "(sent files)";
  return media[0]?.type.startsWith("video/") ? "(sent a video)" : "(sent a file)";
}
export const isMediaPlaceholder = (body: string) => PLACEHOLDER.test(body);

/** Puts a text's files on the lead that text ended up on. Twilio retries are no-ops. */
export async function savePhotos(lead: Pick<Lead, "id" | "org_id">, sid: string, media: Media[], actor: "customer" | "user", userId?: string): Promise<void> {
  if (await findPhotos(lead.id, sid)) return;
  // Not logEvent(): that only notes a failure, and here the caller has to know to try again.
  must(
    await adminDb().from("lead_events").insert({ org_id: lead.org_id, lead_id: lead.id, type: "photos", actor, actor_user_id: userId ?? null, data: { sid, media } satisfies PhotosData }),
    "the photos",
  );
}

export async function findPhotos(leadId: string, sid: string): Promise<PhotosData | null> {
  const rows = must(await adminDb().from("lead_events").select("data").eq("lead_id", leadId).eq("type", "photos"), "the photos") as Array<{ data: PhotosData }> | null;
  return rows?.find((e) => e.data?.sid === sid)?.data ?? null;
}

/** Shown in the page. Anything else is only offered as a download, so a file can never run as a page of ours. */
const INLINE = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4", "video/3gpp", "video/quicktime"]);

export function mediaHeaders(type: string): Record<string, string> {
  const inline = INLINE.has(type);
  return {
    "content-type": inline ? type : "application/octet-stream",
    "content-disposition": inline ? "inline" : `attachment; filename="file${EXTENSION[type] ?? ""}"`,
    "cache-control": "private, max-age=3600",
    "x-content-type-options": "nosniff",
  };
}
const EXTENSION: Record<string, string> = { "image/heic": ".heic", "image/heif": ".heif", "application/pdf": ".pdf", "text/vcard": ".vcf", "text/x-vcard": ".vcf", "audio/mpeg": ".mp3", "audio/amr": ".amr" };

export const mediaKind = (type: string): "image" | "video" | "file" => (!INLINE.has(type) ? "file" : type.startsWith("video/") ? "video" : "image");
export const isDemoMedia = (m: Media) => m.url === "demo" && isSimulated();
