import { isMediaPlaceholder, mediaKind, type PhotosData } from "@/lib/workflows/photos";
import type { TimelineItem } from "../[id]/_components/conversation";

type EventRow = { type: string; created_at: string; actor_user_id: string | null; data: Record<string, unknown> | null };
type MessageRow = { created_at: string; audience: string; direction: string; channel: string; body: string; status: string; automated: boolean; subject: string | null; to_addr: string; provider_id: string | null };
type MemberRow = { user_id: string; full_name: string | null; email: string | null; phone: string | null };

/** What they first wrote, unless the thread already holds that text as a message: a lead made from a text has both. */
export function openingMessage(message: string | null, items: TimelineItem[]): string | null {
  const text = message?.trim();
  if (!text) return null;
  return items.some((i) => i.kind === "message" && i.direction === "inbound" && i.body.trim() === text) ? null : message;
}

/** Everything that happened on a lead, oldest first, for the conversation on the lead page and in the inbox. */
export function buildTimeline(events: EventRow[], messages: MessageRow[], members: MemberRow[]): TimelineItem[] {
  const who = (m: MemberRow | undefined) => (m ? m.full_name || m.email : null);
  // Photos show inside the text they came with. A teammate's texts aren't in the thread, so theirs show on their own.
  const photosBySid = new Map(
    events
      .filter((e) => e.type === "photos")
      .map((e) => e.data as unknown as PhotosData)
      .map((d) => [d.sid, { sid: d.sid, kinds: d.media.map((m) => mediaKind(m.type)) }]),
  );
  const customerSids = new Set(messages.filter((m) => m.audience !== "staff").map((m) => m.provider_id));
  return [
    ...events
      .filter((e) => !["auto_message_sent", "manual_sms", "on_my_way", "staff_notified"].includes(e.type) && !(e.type === "photos" && customerSids.has(String(e.data?.sid))))
      .map((e) => ({
        at: e.created_at,
        kind: "event" as const,
        type: e.type,
        data: e.data ?? {},
        who: who(members.find((x) => x.user_id === e.actor_user_id)),
        photos: e.type === "photos" ? photosBySid.get(String(e.data?.sid)) : undefined,
      })),
    ...messages.map((m) => {
      if (m.audience === "staff") return { at: m.created_at, kind: "staff" as const, channel: m.channel, to: m.to_addr, who: who(members.find((x) => x.phone === m.to_addr || x.email === m.to_addr)) };
      const photos = photosBySid.get(m.provider_id ?? "");
      return {
        at: m.created_at,
        kind: "message" as const,
        direction: m.direction,
        channel: m.channel,
        body: photos && isMediaPlaceholder(m.body) ? "" : m.body,
        photos,
        status: m.status,
        automated: m.automated,
        subject: m.subject,
      };
    }),
  ].sort((a, b) => a.at.localeCompare(b.at));
}
