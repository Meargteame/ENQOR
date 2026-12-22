/**
 * Has a live business gone quiet? If its phone company drops the call forwarding (or its number stops
 * ringing through), nothing fails: ENQOR simply stops hearing from it. So once an hour, look for
 * businesses that used to get calls and have had none for a few working days, and tell the people
 * running ENQOR. The business sees the same notice on its Activity page. One notice per quiet spell.
 */
import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/integrations/email";
import { captureError } from "@/lib/monitoring";
import { operatorEmails } from "@/lib/ops";
import { resolveSettings, type OrgSettings } from "@/lib/settings";
import type { Organization } from "@/lib/types";
import { localParts } from "@/lib/workflows/rules";

const DAY = 24 * 3_600_000;
export const QUIET_ALERT = "calls_quiet";

/** Whole working days between two moments, not counting the day of either. Every weekday counts if no hours are set. */
export function workingDaysBetween(from: Date, to: Date, tz: string, hours: OrgSettings["businessHours"]): number {
  const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, dateStyle: "short" }).format(d);
  const anyOpen = Object.values(hours).some((w) => w.length);
  const last = dayKey(to);
  let day = dayKey(from);
  let n = 0;
  // Half-day steps, so a 23- or 25-hour clock-change day is neither skipped nor counted twice.
  for (let t = from.getTime(); n < 366; t += DAY / 2) {
    const d = new Date(t);
    const key = dayKey(d);
    if (key >= last) break;
    if (key === day) continue;
    day = key;
    const weekday = localParts(d, tz).day;
    if (anyOpen ? hours[weekday].length : weekday !== "sat" && weekday !== "sun") n++;
  }
  return n;
}

export async function checkQuietBusinesses(now = new Date()): Promise<{ checked: number; quiet: number }> {
  const db = adminDb();
  const orgs = must(await db.from("organizations").select("*").not("sms_number", "is", null), "businesses") as Organization[];
  let checked = 0;
  let quiet = 0;
  for (const org of orgs ?? []) {
    try {
      const s = resolveSettings(org.settings);
      const limit = s.calls.quietDays ?? 0;
      if (limit < 1) continue;
      const calls = must(
        await db.from("calls").select("created_at").eq("org_id", org.id).eq("simulated", false).order("created_at", { ascending: false }).limit(1),
        "calls",
      ) as Array<{ created_at: string }>;
      const last = calls?.[0]?.created_at;
      if (!last) continue; // never had a call: still being set up, not gone quiet
      checked++;
      const days = workingDaysBetween(new Date(last), now, org.timezone, s.businessHours);
      if (days < limit) continue;
      quiet++;
      const told = must(await db.from("alerts").select("id").eq("org_id", org.id).eq("kind", QUIET_ALERT).gte("created_at", last).limit(1), "alerts") as unknown[];
      if (told?.length) continue;
      const since = new Intl.DateTimeFormat("en-US", { timeZone: org.timezone, dateStyle: "medium" }).format(new Date(last));
      const check =
        s.calls.mode === "forwarded"
          ? "The phone company may have dropped the call forwarding. To check, call the business's usual number from another phone, let it ring out, and see whether the call shows up in ENQOR."
          : "To check, call the ENQOR number from another phone and see whether the office rings.";
      // The notice is what stops a repeat next hour, so without it no email goes out either.
      must(
        await db.from("alerts").insert({ org_id: org.id, lead_id: null, severity: "warning", kind: QUIET_ALERT, message: `No calls have reached ENQOR since ${since} (${days} working days). ${check}` }),
        "saving the notice",
      );
      for (const to of operatorEmails()) {
        await sendEmail({
          to,
          subject: `[ENQOR] No calls from ${org.name} for ${days} working days`,
          text: [
            `The last call for ${org.name} reached ENQOR on ${since}.`,
            "",
            check,
            "",
            "It may just be a slow week. You won't get another email about this unless calls come back and stop again.",
            `${env.baseUrl()}/ops/${org.id}`,
          ].join("\n"),
        }).catch((e) => captureError(e, { kind: "cron", route: "quiet-calls:email", orgId: org.id }));
      }
    } catch (e) {
      await captureError(e, { kind: "cron", route: "quiet-calls", orgId: org.id });
    }
  }
  return { checked, quiet };
}
