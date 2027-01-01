import "server-only";
import { assertFeature } from "@/lib/plan-gates";
import { UserError } from "@/lib/errors";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Appointment, Lead, Organization } from "@/lib/types";
import { logEvent, sendManualSms, settingsOf } from "./engine";
import { etaOf, isVisitToday, onTheWayByVisit, type OnTheWay } from "./on-my-way-rules";
import { firstName, renderTemplate } from "./rules";

const DOUBLE_TAP_MS = 60_000;

/** The last "on my way" text of each visit. */
export async function onTheWay(orgId: string, appts: Pick<Appointment, "id" | "lead_id" | "starts_at">[]): Promise<Map<string, OnTheWay>> {
  if (!appts.length) return new Map();
  const events = must(
    await adminDb()
      .from("lead_events")
      .select("type, created_at, data")
      .eq("org_id", orgId)
      .eq("type", "on_my_way")
      .in("lead_id", [...new Set(appts.map((a) => a.lead_id))]),
    "the on-my-way texts",
  );
  return onTheWayByVisit((events ?? []) as Parameters<typeof onTheWayByVisit>[0], appts);
}

/**
 * The technician taps "On my way" and the customer gets one text. A person sends it, about a visit
 * happening now, so it goes out straight away like any text they'd type: no queue and no quiet hours.
 */
export async function sendOnMyWay(org: Organization, lead: Lead, appt: Appointment, eta: number | null, userId: string) {
  assertFeature(org, "schedule");
  if (appt.status !== "scheduled") throw new UserError("This visit is already closed.");
  if (!isVisitToday(appt, new Date(), org.timezone)) throw new UserError("You can send this on the day of the visit.");
  const last = (await onTheWay(org.id, [appt])).get(appt.id);
  const minutes = etaOf(eta);
  // Tapped twice on a slow connection: the customer already has this one.
  if (last && last.eta === minutes && Date.now() - new Date(last.at).getTime() < DOUBLE_TAP_MS) return;

  const tech = appt.technician_id
    ? (must(await adminDb().from("memberships").select("full_name").eq("org_id", org.id).eq("user_id", appt.technician_id).maybeSingle(), "the technician") as { full_name: string | null } | null)
    : null;
  const body = renderTemplate(settingsOf(org).templates[last ? "on_my_way_update_sms" : "on_my_way_sms"] ?? "", {
    first_name: firstName(lead.name),
    company: org.name,
    technician: tech?.full_name?.trim() ? firstName(tech.full_name) : "our technician",
    eta: minutes ? `and should be with you in about ${minutes} minutes` : "to you now",
  });
  await sendManualSms(org, lead, userId, body);
  await logEvent(lead, "on_my_way", { appointment: appt.id, starts_at: appt.starts_at, eta: minutes, technician: appt.technician_id }, "user", userId);
}
