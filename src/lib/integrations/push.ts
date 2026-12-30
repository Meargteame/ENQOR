import "server-only";
import webpush from "web-push";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { captureError } from "@/lib/monitoring";
import { env } from "@/lib/env";

export type PushDevice = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; label: string; last_ok_at: string | null; created_at: string };
export type PushNote = { title: string; body: string; url: string; tag: string };

/** The key browsers need to subscribe, or null when phone alerts aren't set up on this server. */
export function pushPublicKey(): string | null {
  const keys = env.vapid();
  return keys ? keys.publicKey : null;
}

export async function devicesOf(userId: string): Promise<PushDevice[]> {
  return (must(await adminDb().from("push_devices").select("*").eq("user_id", userId).order("created_at"), "the devices") ?? []) as PushDevice[];
}

/**
 * Sends one alert to every device of a person and says how many took it. Never throws: phone alerts
 * are on top of texts and emails, so trouble here must not hold those up or send them twice.
 */
export async function pushToUser(userId: string, note: PushNote): Promise<number> {
  const keys = env.vapid();
  if (!keys) return 0;
  try {
    const devices = await devicesOf(userId);
    const results = await Promise.all(devices.map((d) => pushToDevice(d, note, keys)));
    return results.filter(Boolean).length;
  } catch (e) {
    await captureError(e, { kind: "job", route: "push" });
    return 0;
  }
}

async function pushToDevice(d: PushDevice, note: PushNote, keys: { publicKey: string; privateKey: string }): Promise<boolean> {
  try {
    await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(note), {
      vapidDetails: { subject: env.baseUrl().startsWith("https://") ? env.baseUrl() : "https://www.enqor.site", ...keys },
      // An alert about a missed call is no use hours later.
      TTL: 4 * 3600,
      urgency: "high",
      timeout: 10_000,
    });
    await adminDb().from("push_devices").update({ last_ok_at: new Date().toISOString() }).eq("id", d.id);
    return true;
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    // The app was removed or notifications were turned off in the phone's settings: forget the device.
    if (status === 404 || status === 410) await adminDb().from("push_devices").delete().eq("id", d.id);
    else await captureError(e, { kind: "job", route: "push" });
    return false;
  }
}
