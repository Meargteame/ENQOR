"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { devicesOf, pushPublicKey, pushToUser } from "@/lib/integrations/push";
import { deviceLabel, isPushEndpoint } from "@/lib/integrations/push-rules";

const Subscription = z.object({
  endpoint: z.string().max(2000).refine(isPushEndpoint),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}={0,2}$/), auth: z.string().regex(/^[\w-]{16,40}={0,2}$/) }),
});

const MAX_DEVICES = 10;

/** Turns alerts on for the browser that sent this. Whoever is signed in owns the device, even if someone else had it before. */
export async function savePushDevice(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const { user } = await requireMember();
  if (!pushPublicKey()) return { ok: false, error: "Phone alerts aren't set up on this server yet." };
  const parsed = Subscription.safeParse(input);
  if (!parsed.success) return { ok: false, error: "This browser's alert service isn't supported. Try Chrome, Safari, Edge or Firefox." };
  const { endpoint, keys } = parsed.data;
  const mine = await devicesOf(user.id);
  if (mine.length >= MAX_DEVICES && !mine.some((d) => d.endpoint === endpoint)) {
    return { ok: false, error: `You already have ${MAX_DEVICES} devices. Remove one first.` };
  }
  must(
    await adminDb()
      .from("push_devices")
      .upsert({ user_id: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, label: deviceLabel((await headers()).get("user-agent")) }, { onConflict: "endpoint" }),
    "the device",
  );
  revalidatePath("/settings");
  return { ok: true };
}

/** Turns alerts off for one of your own devices, by its id (the list) or its address (this browser). */
export async function removePushDevice(which: { id?: string; endpoint?: string }): Promise<{ ok: boolean }> {
  const { user } = await requireMember();
  const col = typeof which?.id === "string" ? "id" : "endpoint";
  const value = which?.[col];
  if (typeof value !== "string") return { ok: false };
  must(await adminDb().from("push_devices").delete().eq("user_id", user.id).eq(col, value), "the device");
  revalidatePath("/settings");
  return { ok: true };
}

export async function sendTestPush(): Promise<{ ok: boolean; error?: string }> {
  const { user, org } = await requireMember();
  const sent = await pushToUser(user.id, { title: org.name, body: "Test alert. New leads and missed calls will show up like this.", url: "/leads", tag: "test" });
  revalidatePath("/settings");
  return sent ? { ok: true } : { ok: false, error: "The test didn't go through. Turn alerts off and on again on this device." };
}
