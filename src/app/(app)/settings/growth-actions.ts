"use server";
/** Settings → Questions by text, Booking and Reviews. */
import { assertFeature } from "@/lib/plan-gates";
import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { actorOf, diff, logAudit } from "@/lib/audit";
import { UserError } from "@/lib/errors";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings, type BookingSettings, type Day, type IntakeSettings, type OrgSettings, type ReviewSettings, type Window } from "@/lib/settings";
import { reviewUrlProblem } from "@/lib/workflows/reviews";
import { DAYS } from "@/lib/workflows/rules";
import { validWindow } from "@/lib/workflows/booking-rules";

type Ctx = Awaited<ReturnType<typeof requireMember>>;

async function save(ctx: Ctx, part: "booking" | "reviews" | "intake", value: BookingSettings | ReviewSettings | IntakeSettings, summary: string) {
  const before = resolveSettings(ctx.org.settings)[part];
  const { error } = await adminDb().from("organizations").update({ settings: { ...ctx.org.settings, [part]: value } as Partial<OrgSettings> }).eq("id", ctx.org.id);
  if (error) throw new Error(`Couldn't save: ${error.message}`);
  const changes = diff({ [part]: before }, { [part]: value });
  if (Object.keys(changes).length) {
    await logAudit({ orgId: ctx.org.id, actor: actorOf(ctx.user, ctx.membership), action: "settings.changed", targetType: "settings", targetId: part, summary, changes });
  }
  revalidatePath("/settings");
}

const whole = (f: FormData, k: string, min: number, max: number, fallback: number) => {
  const n = Number(String(f.get(k) ?? "").trim() || NaN);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** "2026-12-25, 1/1/2027" → ["2026-12-25", "2027-01-01"]; anything that isn't a real date is refused by name. */
function parseDates(raw: string): string[] {
  const out = new Set<string>();
  for (const typed of raw.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(typed);
    const iso = us ? `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}` : typed;
    const t = Date.parse(`${iso}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso) {
      throw new UserError(`"${typed}" isn't a date we can read. Use month/day/year, like 12/25/2026.`);
    }
    out.add(iso);
  }
  return [...out].sort().slice(0, 60);
}

export async function saveIntake(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  const enabled = formData.get("intake_on") === "on";
  await save(ctx, "intake", { enabled }, enabled ? "Turned questions by text on" : "Turned questions by text off");
}

export async function saveBooking(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  assertFeature(ctx.org, "booking");
  const now = resolveSettings(ctx.org.settings).booking;
  const enabled = formData.get("booking_on") === "on";
  const online = formData.get("booking_online") === "on";
  const days = DAYS.filter((d) => formData.getAll("booking_day").includes(d)) as Day[];
  const windows = [...new Set(formData.getAll("booking_window").map(String))].map((w) => w.split("-") as Window).filter(validWindow).sort((a, b) => a[0].localeCompare(b[0]));
  if ((enabled || online) && (!days.length || !windows.length)) throw new UserError("Pick at least one day and one arrival window, or turn booking off.");
  const fee = String(formData.get("booking_fee") ?? "").replace(/\s+/g, " ").trim();
  if (fee.length > 100) throw new UserError("Keep the price line under 100 characters, so the text stays short.");
  if (/https?:|www\.|\{\{/i.test(fee)) throw new UserError("The price line can't have a link or a placeholder in it.");
  await save(
    ctx,
    "booking",
    {
      enabled,
      online,
      days,
      windows,
      perWindow: whole(formData, "booking_per", 1, 50, now.perWindow),
      noticeHours: whole(formData, "booking_notice", 0, 168, now.noticeHours),
      daysAhead: whole(formData, "booking_ahead", 1, 30, now.daysAhead),
      feeNote: fee || null,
      daysOff: parseDates(String(formData.get("booking_off") ?? "")),
    },
    [
      enabled !== now.enabled ? `Turned booking by text ${enabled ? "on" : "off"}` : null,
      online !== now.online ? `Turned the booking page ${online ? "on" : "off"}` : null,
    ].filter(Boolean).join(". ") || "Changed the booking times",
  );
}

export async function saveReviews(formData: FormData) {
  const ctx = await requireMember({ admin: true });
  assertFeature(ctx.org, "reviews");
  const now = resolveSettings(ctx.org.settings).reviews;
  const enabled = formData.get("reviews_on") === "on";
  const url = String(formData.get("reviews_url") ?? "").trim() || null;
  const wrong = url ? reviewUrlProblem(url) : null;
  if (wrong) throw new UserError(wrong);
  if (enabled && !url) throw new UserError("Add your review link first, or turn review requests off.");
  await save(
    ctx,
    "reviews",
    { enabled, url, delayHours: whole(formData, "reviews_delay", 0, 72, now.delayHours) },
    enabled === now.enabled ? "Changed review requests" : enabled ? "Turned review requests on" : "Turned review requests off",
  );
}
