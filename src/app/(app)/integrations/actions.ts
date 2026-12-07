"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { createApiKey, revokeApiKey } from "@/lib/integrations/api-keys";
import { PROVIDERS, deleteCredentials, saveCredentials, testCredentials } from "@/lib/integrations/credentials";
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
