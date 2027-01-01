/**
 * Review requests. When a visit is marked done, the customer gets one message with the business's own
 * review link. A person on the team can also send it from a booked lead.
 *
 * Everyone is asked in the same words. Google's policy bars asking only happy customers and offering
 * anything in return, so there is no "were you happy?" step and no way to skip one customer for their mood.
 * It needs the customer's yes to texts; without it, it goes by email, and without an email not at all.
 */
import { assertFeature } from "@/lib/plan-gates";
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { UserError } from "@/lib/errors";
import { settingsOf, enqueue, isOptedOut } from "./engine";
import type { Appointment, Lead, Organization } from "@/lib/types";
import { visitTextConsent } from "./booking";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** One request per customer in this time, however many visits they have. */
export const REVIEW_GAP_DAYS = 180;
/** Catching up on old visits must not text people about work from last month. */
const RECENT_DAYS = 14;

/** Checks a review link: https, a real host, no sign-in details. Returns what's wrong, or null. */
export function reviewUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "The review link should start with https://, like https://g.page/r/…/review.";
  }
  if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password) return "The review link should be an ordinary https:// address.";
  if (/^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly)$/i.test(u.hostname)) return "Phone companies block shortened links. Paste the full link from your Google Business Profile instead.";
  return raw.length > 300 ? "That link is too long to text." : null;
}

const live = (org: Organization) => {
  const r = settingsOf(org).reviews;
  return r.enabled && Boolean(r.url);
};

/** Called when a visit is marked done. Estimate visits aren't finished work, so nobody is asked about those. */
export async function queueReviewRequest(org: Organization, appt: Appointment) {
  if (!live(org) || appt.kind === "estimate" || Date.now() - new Date(appt.ends_at).getTime() > RECENT_DAYS * DAY) return;
  await enqueue({
    orgId: org.id,
    leadId: appt.lead_id,
    kind: "customer_message",
    payload: { purpose: "review", appointmentId: appt.id },
    runAt: new Date(Date.now() + settingsOf(org).reviews.delayHours * HOUR),
    dedupeKey: `review:${appt.id}`,
  });
}

/** How this customer can be asked right now, or why they can't. The job runner asks this again when it sends. */
export async function reviewRoute(org: Organization, lead: Lead, appointmentId: string | null): Promise<{ channel: "sms" | "email" } | { skip: string }> {
  if (!live(org)) return { skip: "review requests are off" };
  if (lead.automation === "stopped") return { skip: "contact opted out" };
  if (await alreadyAsked(lead)) return { skip: `already asked in the last ${REVIEW_GAP_DAYS} days` };
  const canText = settingsOf(org).texting.live && lead.phone && !(await isOptedOut(org.id, lead.phone)) && (lead.sms_consent || (appointmentId && (await visitTextConsent(lead.id, appointmentId)).review));
  if (canText) return { channel: "sms" };
  return lead.email ? { channel: "email" } : { skip: "they haven't said texts are OK, and there's no email address" };
}

/** Asked before, on this enquiry or any other from the same customer? */
async function alreadyAsked(lead: Lead): Promise<boolean> {
  let ids = [lead.id];
  if (lead.customer_id) {
    const rows = must(await adminDb().from("leads").select("id").eq("org_id", lead.org_id).eq("customer_id", lead.customer_id), "their other enquiries") as Array<{ id: string }> | null;
    ids = [...new Set([...ids, ...(rows ?? []).map((r) => r.id)])];
  }
  const since = new Date(Date.now() - REVIEW_GAP_DAYS * DAY).toISOString();
  const hits = must(await adminDb().from("lead_events").select("id").in("lead_id", ids).eq("type", "review_requested").gte("created_at", since).limit(1), "earlier review requests") as unknown[] | null;
  return Boolean(hits?.length);
}

/** "Ask for a review" on a booked lead, for work that was never put on the Schedule. */
export async function requestReviewNow(org: Organization, lead: Lead) {
  assertFeature(org, "reviews");
  if (lead.status !== "booked") throw new UserError("You can ask for a review once the job is booked and done.");
  const appt = must(
    await adminDb().from("appointments").select("id").eq("lead_id", lead.id).eq("status", "completed").order("starts_at", { ascending: false }).limit(1),
    "their visits",
  ) as Array<{ id: string }> | null;
  const appointmentId = appt?.[0]?.id ?? null;
  const route = await reviewRoute(org, lead, appointmentId);
  if ("skip" in route) throw new UserError(`Not sent: ${route.skip}.`);
  await enqueue({
    orgId: org.id,
    leadId: lead.id,
    kind: "customer_message",
    payload: { purpose: "review", ...(appointmentId ? { appointmentId } : {}) },
    dedupeKey: `review:lead:${lead.id}:${new Date().toISOString().slice(0, 10)}`,
  });
}
