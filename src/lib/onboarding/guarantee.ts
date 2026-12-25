import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { OFFER } from "@/lib/offer";
import { addDays } from "@/lib/sales/model";
import { parseOptOut } from "@/lib/workflows/rules";

export type GuaranteeCheck = { texted: number; replied: number; ends: string; over: boolean; verdict: "refund" | "no_refund" | "too_few" | "running" };

/** The refund promise as a rule: enough missed calls from mobiles, the month over, and nobody replied. */
export function guaranteeVerdict(texted: number, replied: number, over: boolean): GuaranteeCheck["verdict"] {
  if (replied > 0) return "no_refund";
  if (!over) return "running";
  return texted >= OFFER.guaranteeMinCalls ? "refund" : "too_few";
}

/**
 * Counts what the promise is about, from the day texting went live. A text that bounced went to a
 * landline or a dead number, so only calls whose text wasn't refused count as "from mobiles".
 */
export async function checkGuarantee(orgId: string, liveOn: string, today: string): Promise<GuaranteeCheck> {
  const ends = addDays(liveOn, OFFER.guaranteeDays);
  const db = adminDb();
  const from = `${liveOn}T00:00:00Z`;
  const to = `${ends}T00:00:00Z`;
  const [{ data: calls }, { data: msgs }] = await Promise.all([
    db.from("calls").select("lead_id").eq("org_id", orgId).eq("missed", true).eq("simulated", false).gte("created_at", from).lte("created_at", to).limit(5000),
    db.from("messages").select("lead_id, direction, status, automated, body").eq("org_id", orgId).eq("channel", "sms").eq("audience", "customer").gte("created_at", from).lte("created_at", to).limit(10000),
  ]);
  const missed = ((calls ?? []) as Array<{ lead_id: string | null }>).map((c) => c.lead_id).filter((x): x is string => Boolean(x));
  const callers = new Set(missed);
  const reached = new Set<string>();
  const replied = new Set<string>();
  for (const m of (msgs ?? []) as Array<{ lead_id: string | null; direction: string; status: string; automated: boolean; body: string }>) {
    if (!m.lead_id || !callers.has(m.lead_id)) continue;
    if (m.direction === "inbound") {
      // Asking not to be texted isn't the kind of reply the promise means.
      if (parseOptOut(m.body ?? "") !== "stop") replied.add(m.lead_id);
    } else if (m.automated && !["failed", "undelivered", "queued"].includes(m.status)) reached.add(m.lead_id);
  }
  const texted = missed.filter((id) => reached.has(id)).length;
  const over = today >= ends;
  return { texted, replied: replied.size, ends, over, verdict: guaranteeVerdict(texted, replied.size, over) };
}
