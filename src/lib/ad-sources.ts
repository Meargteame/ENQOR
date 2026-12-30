import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { captureError } from "@/lib/monitoring";
import type { Lead } from "@/lib/types";
import { normalizePhone } from "@/lib/workflows/rules";
import { campaignFrom, type AdNumber, type Origin } from "./ad-source-rules";

/** How long after ringing an ad number someone's enquiry still counts for that ad. */
const RECENT_CALL_DAYS = 30;

/** The tables arrive with a migration the owner runs by hand; until then ad tracking is simply off. */
const notThereYet = (e: { code?: string; message: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205"));

/** This business's ad numbers, or null before the migration. */
export async function adNumbers(orgId: string): Promise<AdNumber[] | null> {
  const res = await adminDb().from("tracking_numbers").select("id, phone, name, monthly_cost, created_at").eq("org_id", orgId).order("created_at", { ascending: true });
  if (notThereYet(res.error)) return null;
  return (must(res, "the ad numbers") ?? []) as AdNumber[];
}

/** Which business an ad number belongs to. Throws when it can't be told, like loadOrgByNumber. */
export async function orgIdForAdNumber(phone: string): Promise<string | null> {
  const res = await adminDb().from("tracking_numbers").select("org_id").eq("phone", phone).maybeSingle();
  if (notThereYet(res.error)) return null;
  return (must(res, "the called number") as { org_id: string } | null)?.org_id ?? null;
}

/** What's known about how someone got in touch: the number they called or texted, or the page they wrote from. */
export type OriginHint = { to?: string | null; url?: string | null };

/**
 * Notes which ad a lead came from. The first ad known wins, so a later call to the main number doesn't
 * take it away. Never throws: a report must not cost anyone a lead.
 */
export async function recordOrigin(lead: Pick<Lead, "id" | "org_id" | "phone">, hint: OriginHint = {}): Promise<void> {
  try {
    const db = adminDb();
    const numbers = await adNumbers(lead.org_id);
    if (!numbers) return;
    const to = normalizePhone(hint.to);
    let number = numbers.find((n) => n.phone === to) ?? null;
    const campaign = number ? null : campaignFrom(hint.url);
    // They rang an ad, someone answered, and the office typed the lead in (or they wrote in later).
    if (!number && !campaign && numbers.length && lead.phone) {
      const calls = must(
        await db
          .from("calls")
          .select("to_number")
          .eq("org_id", lead.org_id)
          .eq("from_number", lead.phone)
          .in("to_number", numbers.map((n) => n.phone))
          .gte("created_at", new Date(Date.now() - RECENT_CALL_DAYS * 86_400_000).toISOString())
          .order("created_at", { ascending: true })
          .limit(1),
        "their calls",
      ) as Array<{ to_number: string }> | null;
      number = numbers.find((n) => n.phone === calls?.[0]?.to_number) ?? null;
    }
    const name = number?.name ?? campaign?.name;
    if (!name) return;
    const { error } = await db.from("lead_origins").upsert(
      {
        lead_id: lead.id,
        org_id: lead.org_id,
        number_id: number?.id ?? null,
        name,
        utm_source: campaign?.source ?? null,
        utm_medium: campaign?.medium ?? null,
        utm_campaign: campaign?.campaign ?? null,
      },
      { onConflict: "lead_id", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  } catch (e) {
    await captureError(e, { kind: "server", route: "ad-sources", orgId: lead.org_id });
  }
}

/** The ad behind one lead, with the ad's current name. */
export async function originOf(orgId: string, leadId: string): Promise<string | null> {
  const { data, error } = await adminDb().from("lead_origins").select("lead_id, number_id, name").eq("org_id", orgId).eq("lead_id", leadId).maybeSingle();
  if (error || !data) return null;
  const o = data as Origin;
  return (o.number_id ? (await adNumbers(orgId))?.find((n) => n.id === o.number_id)?.name : null) ?? o.name;
}
