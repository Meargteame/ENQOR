import "server-only";
import { assertFeature } from "@/lib/plan-gates";
import { adNumbers } from "@/lib/ad-sources";
import { isSimulated } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { isOperator } from "@/lib/ops";
import { adminDb } from "@/lib/supabase/admin";
import type { Organization } from "@/lib/types";
import { formatUsPhone, normalizePhone } from "@/lib/workflows/rules";
import { getCredentials } from "./credentials";
import { backupUrlFor, listNumbers, pointNumberAtEnqor, type TwilioNumber } from "./twilio-account";

const MAX_AD_NUMBERS = 50;

async function ownAccount(orgId: string) {
  const own = await getCredentials(orgId, "twilio").catch(() => null);
  return own?.account_sid && own.auth_token ? { sid: own.account_sid, token: own.auth_token } : null;
}

/** Without their own Twilio account a number can't be proven theirs, so only ENQOR's operator (or demo mode) may type one. */
export const mayTypeNumber = (email: string | null | undefined) => isSimulated() || isOperator(email);

export type FreeNumbers = { connected: boolean; numbers: TwilioNumber[]; error: string | null };

/** Numbers on the business's Twilio account that aren't in use here yet. */
export async function freeNumbers(org: Organization): Promise<FreeNumbers> {
  const account = await ownAccount(org.id);
  if (!account) return { connected: false, numbers: [], error: null };
  try {
    const used = new Set([org.sms_number, ...((await adNumbers(org.id)) ?? []).map((n) => n.phone)]);
    return { connected: true, numbers: (await listNumbers(account)).filter((n) => !used.has(n.phone)), error: null };
  } catch (e) {
    return { connected: true, numbers: [], error: e instanceof Error ? e.message : "Couldn't reach Twilio." };
  }
}

export function adName(raw: unknown): string {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) throw new UserError("Give the ad a name, like Google Ads or Yard signs.");
  return name;
}

export function adCost(raw: unknown): number | null {
  const text = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!text) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new UserError("The monthly cost should be a number, like 500.");
  return Math.round(n * 100) / 100;
}

/** Makes a number an ad number. Its calls and texts must reach ENQOR first, so nothing is saved if Twilio refuses. */
export async function addAdNumber(org: Organization, input: { numberSid: string | null; phone: string | null; name: unknown; cost: unknown }, opts: { email: string | null | undefined; setWebhooks: boolean }): Promise<string> {
  assertFeature(org, "adTracking");
  const name = adName(input.name);
  const monthly_cost = adCost(input.cost);
  const existing = await adNumbers(org.id);
  if (!existing) throw new UserError("Ad tracking isn't switched on yet.");
  if (existing.length >= MAX_AD_NUMBERS) throw new UserError(`You can track up to ${MAX_AD_NUMBERS} numbers.`);

  let phone: string | null;
  let point: (() => Promise<void>) | null = null;
  if (input.numberSid) {
    const account = await ownAccount(org.id);
    if (!account) throw new UserError("Connect your Twilio account first.");
    const n = (await listNumbers(account).catch((e: Error) => { throw new UserError(e.message); })).find((x) => x.sid === input.numberSid);
    if (!n) throw new UserError("That number isn't on your Twilio account any more. Pick another.");
    phone = n.phone;
    if (opts.setWebhooks) point = () => pointNumberAtEnqor(account, n.sid, backupUrlFor(org.settings));
  } else {
    if (!mayTypeNumber(opts.email)) throw new UserError("Pick a number from your Twilio account.");
    phone = normalizePhone(input.phone);
    if (!phone) throw new UserError("Enter a full US or Canadian phone number.");
  }
  if (phone === normalizePhone(org.sms_number)) throw new UserError("That's your main ENQOR number. An ad needs a number of its own.");
  const db = adminDb();
  const { data: main, error: lookup } = await db.from("organizations").select("id").eq("sms_number", phone).maybeSingle();
  if (lookup) throw new Error(`Could not check the number: ${lookup.message}`);
  if (main) throw new UserError("That number already belongs to another business on ENQOR.");
  const { data: row, error } = await db.from("tracking_numbers").insert({ org_id: org.id, phone, name, monthly_cost }).select("id").single();
  if (error?.code === "23505") throw new UserError("That number is already used for an ad.");
  if (error || !row) throw new Error(`Could not save the ad number: ${error?.message}`);
  if (point) {
    try {
      await point();
    } catch (e) {
      await db.from("tracking_numbers").delete().eq("id", (row as { id: string }).id);
      throw new UserError(`Couldn't update the number in Twilio: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }
  return formatUsPhone(phone) ?? phone;
}

export async function updateAdNumber(orgId: string, id: string, input: { name: unknown; cost: unknown }) {
  const { error } = await adminDb().from("tracking_numbers").update({ name: adName(input.name), monthly_cost: adCost(input.cost) }).eq("org_id", orgId).eq("id", id);
  if (error) throw new Error(`Could not save the ad number: ${error.message}`);
}

/** The leads it brought keep the ad's current name. */
export async function removeAdNumber(orgId: string, id: string) {
  const n = (await adNumbers(orgId))?.find((x) => x.id === id);
  if (!n) return;
  const db = adminDb();
  const kept = await db.from("lead_origins").update({ name: n.name }).eq("org_id", orgId).eq("number_id", id);
  if (kept.error) throw new Error(`Could not keep the ad's name on its leads: ${kept.error.message}`);
  const { error } = await db.from("tracking_numbers").delete().eq("org_id", orgId).eq("id", id);
  if (error) throw new Error(`Could not remove the ad number: ${error.message}`);
}
