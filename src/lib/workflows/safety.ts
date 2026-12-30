/**
 * Gas and carbon monoxide by text. Anyone who mentions either gets one fixed safety line straight away,
 * for every business. It doesn't depend on booking or questions by text being turned on.
 */
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Lead, Organization } from "@/lib/types";
import { isDanger } from "./booking-rules";
import { isOptedOut, logEvent, settingsOf } from "./engine";

const DAY = 24 * 3_600_000;

export const DANGER_REASON = "gas or carbon monoxide";
/** The advice on its own, for messages that already say who they're from. */
export const SAFETY_ADVICE = "If you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility.";

export const safetyLine = (org: Pick<Organization, "name">) =>
  `${org.name}: if you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility. We've alerted our team. Reply STOP to opt out.`;

/**
 * The safety line for a customer's text, or null when it isn't about gas or carbon monoxide, when texts
 * to them are off, or when they already got it in the last 24 hours.
 */
export async function safetyReply(org: Organization, lead: Lead, msg: { body: string; sid: string }): Promise<string | null> {
  if (!isDanger(msg.body)) return null;
  if (!settingsOf(org).texting.live || org.automation_paused) return null;
  if (!lead.phone || lead.automation === "stopped" || (await isOptedOut(org.id, lead.phone))) return null;

  const sent = (must(
    await adminDb().from("lead_events").select("created_at, data").eq("lead_id", lead.id).eq("type", "safety_line").order("created_at", { ascending: false }).limit(1),
    "the last safety line",
  ) ?? []) as { created_at: string; data: { sid?: string } }[];
  // Twilio delivering the same text again gets the same answer.
  if (sent[0] && sent[0].data.sid === msg.sid) return safetyLine(org);
  if (sent[0] && Date.now() - new Date(sent[0].created_at).getTime() < DAY) return null;

  await logEvent(lead, "safety_line", { sid: msg.sid }, "customer");
  return safetyLine(org);
}
