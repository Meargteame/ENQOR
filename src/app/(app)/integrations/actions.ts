"use server";
import { assertFeature } from "@/lib/plan-gates";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireMember } from "@/lib/auth";
import { createApiKey, revokeApiKey } from "@/lib/integrations/api-keys";
import { PROVIDERS, deleteCredentials, saveCredentials, testCredentials } from "@/lib/integrations/credentials";
import { connectTwilioNumber } from "@/lib/integrations/twilio-account";
import { addAdNumber, removeAdNumber, updateAdNumber } from "@/lib/integrations/ad-numbers";
import { baseUrlProblem, isProduction } from "@/lib/env";
import { actorOf, logAudit } from "@/lib/audit";
import { dismissMail, makeLead, setTextBack } from "@/lib/workflows/lead-mail";
import { runDueJobs } from "@/lib/workflows/runner";
import { formatUsPhone } from "@/lib/workflows/rules";
import { createEndpoint, deleteEndpoint, retryDelivery, sendTestEvent, updateEndpoint } from "@/lib/integrations/webhooks";

const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

// ---- API keys (7.2) ----------------------------------------------------------------------------

export type CreateKeyState = { key?: string; name?: string; error?: string };

/** Owners and admins only. Returns the full key once; it is never stored or shown again. */
export async function createApiKeyAction(_prev: CreateKeyState, fd: FormData): Promise<CreateKeyState> {
  try {
    const { org, user } = await requireMember({ admin: true });
    const { key, row } = await createApiKey(org.id, String(fd.get("name") ?? ""), user.id);
    revalidatePath("/integrations", "layout");
    return { key, name: row.name };
  } catch (e) {
    return { error: msg(e, "Couldn't create the key.") };
  }
}

export async function revokeApiKeyAction(fd: FormData): Promise<void> {
  const { org, user } = await requireMember({ admin: true });
  await revokeApiKey(org.id, String(fd.get("id") ?? ""), user.id);
  revalidatePath("/integrations", "layout");
}

// ---- Ad tracking --------------------------------------------------------------------------------

export type AdState = { ok?: boolean; text?: string; at?: number; values?: Record<string, string> };

const refreshAds = () => {
  revalidatePath("/integrations", "layout");
  revalidatePath("/reports");
};

export async function addAdNumberAction(_prev: AdState, fd: FormData): Promise<AdState> {
  try {
    const { org, user, membership } = await requireMember({ admin: true });
    const phone = await addAdNumber(
      org,
      { numberSid: String(fd.get("number_sid") ?? "") || null, phone: String(fd.get("phone") ?? "") || null, name: fd.get("name"), cost: fd.get("cost") },
      { email: user.email, setWebhooks: !baseUrlProblem() && isProduction() },
    );
    await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "settings.changed", targetType: "organization", targetId: org.id, summary: `Added ad number ${phone}` });
    refreshAds();
    return { ok: true, at: Date.now(), text: `Added. Put ${phone} on that ad and nowhere else.` };
  } catch (e) {
    const values = Object.fromEntries(["number_sid", "phone", "name", "cost"].map((k) => [k, String(fd.get(k) ?? "")]));
    return { ok: false, at: Date.now(), text: msg(e, "Couldn't add the number."), values };
  }
}

export async function updateAdNumberAction(id: string, fd: FormData): Promise<void> {
  const { org } = await requireMember({ admin: true });
  await updateAdNumber(org.id, id, { name: fd.get("name"), cost: fd.get("cost") });
  refreshAds();
}

export async function removeAdNumberAction(id: string): Promise<void> {
  const { org, user, membership } = await requireMember({ admin: true });
  await removeAdNumber(org.id, id);
  await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "settings.changed", targetType: "organization", targetId: org.id, summary: "Removed an ad number" });
  refreshAds();
}

// ---- Lead emails (Angi, Yelp and so on) ---------------------------------------------------------

export async function leadMailTextBackAction(fd: FormData): Promise<void> {
  const { org, user, membership } = await requireMember({ admin: true });
  const on = fd.get("on") === "1";
  await setTextBack(org.id, on);
  await logAudit({ orgId: org.id, actor: actorOf(user, membership), action: "settings.changed", targetType: "organization", targetId: org.id, summary: on ? "Turned on texting leads from other sites, confirming those customers agreed to texts" : "Turned off texting leads from other sites" });
  revalidatePath("/integrations/lead-emails");
}

export async function makeLeadAction(id: string): Promise<void> {
  const { org } = await requireMember({ admin: true });
  const lead = await makeLead(org, id);
  after(() => runDueJobs().catch(console.error));
  revalidatePath("/integrations/lead-emails");
  redirect(`/leads/${lead.id}`);
}

export async function dismissLeadMailAction(id: string): Promise<void> {
  const { org } = await requireMember({ admin: true });
  await dismissMail(org.id, id);
  revalidatePath("/integrations/lead-emails");
}

// ---- Webhooks (7.1) ----------------------------------------------------------------------------

export type CreateEndpointState = { secret?: string; url?: string; error?: string; at?: number; values?: { url: string; description: string; events: string[] } };

export async function createEndpointAction(_prev: CreateEndpointState, fd: FormData): Promise<CreateEndpointState> {
  try {
    const { org, user } = await requireMember({ admin: true });
    const { secret, row } = await createEndpoint(
      org.id,
      { url: fd.get("url"), description: fd.get("description"), events: fd.getAll("events") },
      user.id,
    );
    revalidatePath("/integrations", "layout");
    return { secret, url: row.url, at: Date.now() };
  } catch (e) {
    const values = { url: String(fd.get("url") ?? ""), description: String(fd.get("description") ?? ""), events: fd.getAll("events").map(String) };
    return { error: msg(e, "Couldn't add the endpoint."), at: Date.now(), values };
  }
}

export async function toggleEndpointAction(fd: FormData): Promise<void> {
  const { org } = await requireMember({ admin: true });
  await updateEndpoint(org.id, String(fd.get("id") ?? ""), { enabled: fd.get("enabled") === "true" });
  revalidatePath("/integrations", "layout");
}

export async function deleteEndpointAction(fd: FormData): Promise<void> {
  const { org } = await requireMember({ admin: true });
  await deleteEndpoint(org.id, String(fd.get("id") ?? ""));
  revalidatePath("/integrations", "layout");
}

export type SendResult = { ok?: boolean; text?: string; at?: number };

function describe(d: { status: string; last_status_code: number | null; last_error: string | null; last_duration_ms: number | null }): SendResult {
  if (d.status === "succeeded") return { ok: true, text: `Delivered · ${d.last_status_code} · ${d.last_duration_ms ?? 0} ms` };
  return { ok: false, text: d.last_error ?? "Not delivered" };
}

export async function sendTestAction(_prev: SendResult, fd: FormData): Promise<SendResult> {
  try {
    const { org } = await requireMember({ admin: true });
    const d = await sendTestEvent(org.id, String(fd.get("id") ?? ""));
    revalidatePath("/integrations", "layout");
    return { ...describe(d), at: Date.now() };
  } catch (e) {
    return { ok: false, text: msg(e, "Couldn't send the test."), at: Date.now() };
  }
}

export async function retryDeliveryAction(fd: FormData): Promise<void> {
  const { org } = await requireMember({ admin: true });
  await retryDelivery(org.id, String(fd.get("id") ?? ""));
  revalidatePath("/integrations", "layout");
}

// ---- Provider accounts (R.3) -------------------------------------------------------------------

export type CredState = { ok?: boolean; text?: string; at?: number; values?: Record<string, string> };

export async function saveCredentialsAction(_prev: CredState, fd: FormData): Promise<CredState> {
  try {
    const { org, user } = await requireMember({ admin: true });
    const provider = String(fd.get("provider") ?? "");
    if (provider === "housecallpro" || provider === "jobber") assertFeature(org, "fieldCrm");
    await saveCredentials(org.id, provider, Object.fromEntries(fd.entries()), user.id);
    revalidatePath("/integrations", "layout");
    return { ok: true, text: "Saved. Test the connection to check the details.", at: Date.now() };
  } catch (e) {
    // Give back what was typed (never the secret fields) so a typo doesn't wipe the form.
    const spec = PROVIDERS[String(fd.get("provider") ?? "") as keyof typeof PROVIDERS];
    const values = Object.fromEntries((spec?.fields ?? []).filter((f) => !f.secret).map((f) => [f.key, String(fd.get(f.key) ?? "")]));
    return { ok: false, text: msg(e, "Couldn't save."), at: Date.now(), values };
  }
}

export async function testCredentialsAction(_prev: CredState, fd: FormData): Promise<CredState> {
  try {
    const { org } = await requireMember({ admin: true });
    const s = await testCredentials(org.id, String(fd.get("provider") ?? ""));
    revalidatePath("/integrations", "layout");
    return s.status === "ok" ? { ok: true, text: "Connection works.", at: Date.now() } : { ok: false, text: s.last_error ?? "Check failed.", at: Date.now() };
  } catch (e) {
    return { ok: false, text: msg(e, "Couldn't run the check."), at: Date.now() };
  }
}

export async function deleteCredentialsAction(fd: FormData): Promise<void> {
  const { org } = await requireMember({ admin: true });
  await deleteCredentials(org.id, String(fd.get("provider") ?? ""));
  revalidatePath("/integrations", "layout");
  redirect("/integrations");
}

// ---- Twilio: connect in one step (BACKLOG §1) ---------------------------------------------------

export type ConnectState = {
  ok?: boolean;
  text?: string;
  at?: number;
  choose?: Array<{ sid: string; phone: string; name: string }>;
  values?: Record<string, string>;
};

/**
 * Saves the Twilio details (if typed), then connects: checks them, finds the number, points it at
 * ENQOR and makes it this business's number. With several numbers, returns them to pick from.
 */
export async function connectTwilioAction(_prev: ConnectState, fd: FormData): Promise<ConnectState> {
  const typed = { account_sid: String(fd.get("account_sid") ?? ""), messaging_service_sid: String(fd.get("messaging_service_sid") ?? "") };
  try {
    const { org, user, membership } = await requireMember({ admin: true });
    if (fd.get("account_sid") !== null) {
      await saveCredentials(org.id, "twilio", Object.fromEntries(fd.entries()), user.id);
    }
    const r = await connectTwilioNumber(org, String(fd.get("number_sid") ?? "") || null, { setWebhooks: !baseUrlProblem() && isProduction() });
    revalidatePath("/integrations", "layout");
    revalidatePath("/settings");
    if ("choose" in r) {
      return { ok: true, text: "Your Twilio account has more than one number. Which one should customers call and text?", at: Date.now(), choose: r.choose.map(({ sid, phone, name }) => ({ sid, phone, name })) };
    }
    if (!r.ok) return { ok: false, text: r.error, at: Date.now(), values: typed };
    if (org.sms_number !== r.phone) {
      await logAudit({
        orgId: org.id,
        actor: actorOf(user, membership),
        action: "settings.changed",
        targetType: "organization",
        targetId: org.id,
        summary: `Connected Twilio number ${r.phone}`,
        changes: { sms_number: [org.sms_number, r.phone] },
      });
    }
    return {
      ok: true,
      at: Date.now(),
      text: r.webhooksSet
        ? `Connected. Calls and texts to ${formatUsPhone(r.phone) ?? r.phone} now come to ENQOR.`
        : `Saved ${formatUsPhone(r.phone) ?? r.phone} as your number. ${r.note ?? ""}`.trim(),
    };
  } catch (e) {
    return { ok: false, text: msg(e, "Couldn't connect."), at: Date.now(), values: typed };
  }
}
