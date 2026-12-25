"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { actorOf, logAudit } from "@/lib/audit";
import { resolveSettings } from "@/lib/settings";
import { readSetupForm, type FieldErrors } from "@/lib/onboarding/form";
import { CARRIERS } from "@/lib/onboarding/forwarding";
import { firstPaymentConfirmed } from "@/lib/onboarding/payment";
import { advanceSetup, emailOperators, phoneRoute } from "@/lib/onboarding/provision";
import { loadSetup, submitSetup } from "@/lib/onboarding/store";
import { formatUsPhone } from "@/lib/workflows/rules";
import { captureError } from "@/lib/monitoring";

export type SetupResult = { errors?: FieldErrors; problem?: string; at?: number };

/** The client's one form: saves it, fills in the settings it answers, and starts the phone setup. */
export async function submitSetupAction(_prev: SetupResult, fd: FormData): Promise<SetupResult> {
  const { org, user, membership } = await requireMember({ admin: true });
  if (!(await firstPaymentConfirmed(org.id))) return { problem: "Your first payment hasn't reached us yet. The form opens as soon as it does.", at: Date.now() };
  const before = await loadSetup(org.id);
  if (before && !before.formOpen) return { problem: "We already have your details. To change something, just tell us.", at: Date.now() };

  const read = readSetupForm((k) => String(fd.get(k) ?? ""));
  if (!read.ok) return { errors: read.errors, at: Date.now() };
  const f = read.form;

  const current = resolveSettings(org.settings);
  const separateMobile = f.mobile !== f.businessPhone ? f.mobile : null;
  const settings = {
    ...(org.settings ?? {}),
    businessHours: f.hours,
    // They keep their number: their phone company forwards missed calls here, so ENQOR never rings the office.
    calls: { ...current.calls, mode: "forwarded", callbackPhone: separateMobile ?? current.calls.callbackPhone },
  };
  const db = adminDb();
  const { error } = await db.from("organizations").update({ office_phone: f.businessPhone, timezone: f.timezone, settings }).eq("id", org.id);
  if (error) return { problem: "Couldn't save the form. Please try again.", at: Date.now() };
  // The person who fills it in gets urgent alerts until they add their team.
  if (!membership.phone && user.email?.toLowerCase() === f.email) {
    await db.from("memberships").update({ phone: f.mobile, on_call: true, full_name: membership.full_name ?? `${f.firstName} ${f.lastName}` }).eq("org_id", org.id).eq("user_id", user.id);
  }
  try {
    await submitSetup(org.id, f, user.id);
  } catch (e) {
    await captureError(e, { kind: "server", route: "setup", orgId: org.id });
    return { problem: "Couldn't save the form. Please try again.", at: Date.now() };
  }
  await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "settings.changed", summary: before ? "Corrected the setup form" : "Sent the setup form" });

  after(async () => {
    const managed = phoneRoute() === "managed";
    await emailOperators(
      `${before ? "Corrected setup form" : "Setup form"} from ${org.name}`,
      [
        `${f.firstName} ${f.lastName} sent the setup form for ${org.name}.`,
        "",
        `Business phone: ${formatUsPhone(f.businessPhone)} (${CARRIERS.find((c) => c.value === f.carrier)?.label})`,
        `Website: ${f.website}`,
        "",
        managed
          ? "Their number and texting registration are being set up now. You'll get an email if it stops, and when texting is live."
          : "Next: book a short call and set up their phone account with them. The steps are in docs/ONBOARDING.md.",
        "",
        `${env.baseUrl()}/crm/customers`,
      ].join("\n"),
    );
    await advanceSetup(org.id).catch((e) => captureError(e, { kind: "server", route: "setup:advance", orgId: org.id }));
  });
  revalidatePath("/setup");
  return { at: Date.now() };
}
