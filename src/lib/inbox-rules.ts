/** Pure rules for the inbox list, shared by the server and the tests. */
export type InboxItem =
  | { at: string; kind: "message"; inbound: boolean; automated: boolean; text: string }
  | { at: string; kind: "event"; type: string; text: string | null };

/**
 * The line under a name. While someone waits it's what they last sent, not our automatic reply to it,
 * because that's what the person opening it has to answer.
 */
export function previewOf(items: InboxItem[], waiting: boolean): string {
  const newest = [...items].sort((a, b) => b.at.localeCompare(a.at));
  const said = (i: InboxItem) => i.kind === "event" || i.inbound;
  // A form's or first text's words are on "created"; without words that event says nothing by itself.
  const useful = newest.filter((i) => i.kind === "message" || i.type !== "created" || i.text);
  const pick = (waiting ? useful.find(said) : undefined) ?? useful[0];
  if (!pick) return "New enquiry";
  const text = pick.text?.replace(/\s+/g, " ").trim() ?? "";
  if (pick.kind === "message") return pick.inbound ? text : `${pick.automated ? "Automatic" : "You"}: ${text}`;
  if (pick.type === "voicemail") return text ? `Voicemail: ${text}` : "Left a voicemail";
  if (pick.type === "missed_call") return "Missed call";
  if (pick.type === "ai_call") return "Spoke to the AI assistant";
  return text || "Got in touch again";
}

/** "now", "12m", "3h", "2d": short enough for a list row. */
export function shortAge(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / 1440)}d`;
}
