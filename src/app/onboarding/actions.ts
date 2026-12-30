"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ORG_COOKIE, myOrgs, requireUser } from "@/lib/auth";
import { UserError, isUserError } from "@/lib/errors";
import { HOUR_DAYS, parseWindows } from "@/lib/hours-input";
import type { OrgSettings, SetupState } from "@/lib/settings";
import { resolveSettings } from "@/lib/settings";
import { JOBS, advance, cleanProfile, cleanWebsite, companyInSetup, inSetup, nextStep } from "@/lib/setup";
import { adminDb } from "@/lib/supabase/admin";
import { userDb } from "@/lib/supabase/server";
import { inviteTeammate } from "@/lib/team-invites";
import { normalizePhone } from "@/lib/workflows/rules";
import { ZONES } from "./zones";

/** What a step's form shows after a try: the problem, and the invitations that did go out. */
export type StepState = { error?: string; sent?: string[] };

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
const phone = (f: FormData, k: string) => {
  const typed = str(f, k);
  const n = normalizePhone(typed);
  if (typed && !n) throw new UserError(`"${typed}" isn't a phone number. Enter all 10 digits, with the area code.`);
  return n;
};

/** Turns a mistake in the form into words next to it. Anything else (and redirects) goes on up. */
async function telling(run: () => Promise<StepState>): Promise<StepState> {
  try {
    return await run();
  } catch (e) {
    if (isUserError(e)) return { error: (e as Error).message };
    throw e;
  }
}

/** The company being set up. Checked on every step: only its owner or an admin, and only while it's being set up. */
async function company(formData: FormData) {
  const user = await requireUser();
  const m = (await myOrgs()).find((o) => o.org_id === str(formData, "org"));
  if (!m || m.role === "staff" || !inSetup(m.organizations)) return redirect("/onboarding");
  return { user, membership: m, org: m.organizations };
}

async function saveOrg(id: string, patch: Record<string, unknown>) {
  const { error } = await adminDb().from("organizations").update(patch).eq("id", id);
  if (error) throw new Error(`Couldn't save: ${error.message}`);
}

const openCompany = async (id: string) => (await cookies()).set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/" });

export async function saveYou(_: StepState, formData: FormData): Promise<StepState> {
  return telling(async () => {
    const user = await requireUser();
    const full_name = str(formData, "full_name")?.slice(0, 80);
    if (!full_name) throw new UserError("Enter your name, so your team and customers know who's calling back.");
    const mobile = phone(formData, "phone");
    const job = JOBS.some(([k]) => k === formData.get("job")) ? String(formData.get("job")) : null;
    const { error } = await (await userDb()).auth.updateUser({ data: { full_name, phone: mobile, job } });
    if (error) throw new Error(`Couldn't save your name: ${error.message}`);
    // Going back to this step after the company was made: keep the team list the same.
    const org = str(formData, "org");
    if (org) await adminDb().from("memberships").update({ full_name, phone: mobile }).eq("org_id", org).eq("user_id", user.id);
    redirect(`/onboarding?step=company${formData.get("new") ? "&new=1" : ""}`);
  });
}

export async function saveCompany(_: StepState, formData: FormData): Promise<StepState> {
  return telling(async () => {
    const user = await requireUser();
    const name = str(formData, "name")?.slice(0, 80);
    if (!name) throw new UserError("Enter your company's name. It's in every text ENQOR sends for you.");
    const tz = str(formData, "timezone");
    const timezone = ZONES.some(([z]) => z === tz) ? tz! : "America/New_York";
    const website = str(formData, "website");
    if (website && !cleanWebsite(website)) throw new UserError(`"${website}" isn't a web address. It should look like riverahvac.com.`);
    const profile = cleanProfile({ trade: str(formData, "trade"), teamSize: str(formData, "team_size"), website, address: str(formData, "address") });
    // Going back in the browser shows the empty form again: that's the same company, not a second one.
    const started = formData.get("new") ? undefined : companyInSetup(await myOrgs(), (await cookies()).get(ORG_COOKIE)?.value);
    if (started) {
      const org = started.organizations;
      await saveOrg(org.id, { name, timezone, settings: { ...org.settings, profile, setup: advance(org.settings.setup, "hours") } });
    } else {
      const { data, error } = await (await userDb()).rpc("create_organization", { p_name: name, p_timezone: timezone });
      if (error || !data) throw new Error(error?.message ?? "Couldn't create the company");
      const id = String(data);
      const setup: SetupState = { step: "hours" };
      await saveOrg(id, { settings: { profile, setup } });
      const about = user.user_metadata ?? {};
      await adminDb()
        .from("memberships")
        .update({ full_name: about.full_name ?? null, phone: normalizePhone(about.phone) })
        .eq("org_id", id)
        .eq("user_id", user.id);
      await openCompany(id);
    }
    redirect("/onboarding?step=hours");
  });
}

export async function saveHours(_: StepState, formData: FormData): Promise<StepState> {
  return telling(async () => {
    const { user, org } = await company(formData);
    const settings: Partial<OrgSettings> = { ...org.settings, setup: advance(org.settings.setup, nextStep("hours")) };
    if (!formData.get("skip")) {
      const businessHours = { ...resolveSettings(org.settings).businessHours };
      for (const d of HOUR_DAYS) businessHours[d] = parseWindows(str(formData, `hours_${d}`));
      if (!HOUR_DAYS.some((d) => businessHours[d].length)) throw new UserError("Open at least one day. With every day closed, callers are never told when you'll call back.");
      settings.businessHours = businessHours;
      await adminDb().from("memberships").update({ on_call: formData.get("on_call") === "on" }).eq("org_id", org.id).eq("user_id", user.id);
    }
    await saveOrg(org.id, { settings });
    redirect("/onboarding?step=phones");
  });
}

export async function savePhones(_: StepState, formData: FormData): Promise<StepState> {
  return telling(async () => {
    const { org } = await company(formData);
    const settings: Partial<OrgSettings> = { ...org.settings, setup: advance(org.settings.setup, nextStep("phones")) };
    const patch: Record<string, unknown> = { settings };
    if (!formData.get("skip")) {
      patch.office_phone = phone(formData, "office_phone");
      if (!patch.office_phone) throw new UserError("Enter your office number, or skip this step for now.");
      settings.calls = { ...resolveSettings(org.settings).calls, mode: formData.get("call_mode") === "ring_office" ? "ring_office" : "forwarded" };
    }
    await saveOrg(org.id, patch);
    redirect("/onboarding?step=team");
  });
}

export async function saveTeam(before: StepState, formData: FormData): Promise<StepState> {
  const sent = [...(before.sent ?? [])];
  const result = await telling(async () => {
    const { user, org, membership } = await company(formData);
    if (!formData.get("skip")) {
      const roles = formData.getAll("role");
      const people = formData
        .getAll("email")
        .map((e, i) => ({ email: String(e).trim().toLowerCase(), role: roles[i] === "admin" ? ("admin" as const) : ("staff" as const) }))
        .filter((p, i, all) => p.email && !sent.includes(p.email) && all.findIndex((x) => x.email === p.email) === i)
        .slice(0, 5);
      const wrong = people.find((p) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email));
      if (wrong) throw new UserError(`"${wrong.email}" isn't an email address.`);
      for (const p of people) {
        const { emailFailed } = await inviteTeammate({ org, user, membership }, p);
        sent.push(p.email);
        if (emailFailed) throw new UserError(`${p.email} was invited, but the email didn't send. Ask them to sign in to ENQOR with that address.`);
      }
    }
    await saveOrg(org.id, { settings: { ...org.settings, setup: advance(org.settings.setup, nextStep("team")) } });
    redirect("/onboarding?step=try");
  });
  return { ...result, sent };
}

/** The last step's button, and "Finish later" on every step once the company exists. */
export async function leaveSetup(formData: FormData) {
  const { org } = await company(formData);
  const setup: SetupState = formData.get("later") ? { ...org.settings.setup!, later: true } : { ...org.settings.setup, step: "done" };
  await saveOrg(org.id, { settings: { ...org.settings, setup } });
  await openCompany(org.id);
  redirect("/leads");
}

/** Puts the "Finish setup" list on the Leads page away, for everyone in the company. */
export async function hideSetupList(orgId: string) {
  await requireUser();
  const m = (await myOrgs()).find((o) => o.org_id === orgId);
  if (!m || m.role === "staff") return;
  const { settings } = m.organizations;
  await saveOrg(orgId, { settings: { ...settings, setup: { ...(settings.setup ?? { step: "done" }), hideList: true } } });
  redirect("/leads");
}
