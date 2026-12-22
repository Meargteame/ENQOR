import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { baseUrlProblem, env, isProduction } from "@/lib/env";
import { saveCredentials } from "@/lib/integrations/credentials";
import { connectTwilioNumber } from "@/lib/integrations/twilio-account";
import { sendEmail } from "@/lib/integrations/email";
import { captureError } from "@/lib/monitoring";
import { operatorEmails } from "@/lib/ops";
import { formatUsPhone } from "@/lib/workflows/rules";
import type { OrgSettings } from "@/lib/settings";
import type { Organization } from "@/lib/types";
import { OFFER } from "@/lib/offer";
import { addDays } from "@/lib/sales/model";
import { firstPaymentConfirmed } from "./payment";
import { claimSetup, openSetups, releaseSetup, saveSetup, type SetupState, type Step } from "./store";
import * as tw from "./twilio-setup";

/**
 * Turns the client's one form into a working phone line: their own account under ENQOR's Twilio, a local
 * number pointed at ENQOR, and the US texting registration. It moves one step at a time, saves after
 * each, and carries on where it stopped. Carriers take days, so the every-minute job checks back.
 *
 * It does nothing at all unless:
 *   1. the client's first payment is confirmed (see payment.ts), and
 *   2. the owner has switched it on: PHONE_ACCOUNTS=managed, with ENQOR's own Twilio keys and its approved
 *      business profile (TWILIO_PRIMARY_PROFILE_SID). Twilio must have agreed to ENQOR holding accounts
 *      for clients first; see docs/ONBOARDING.md.
 * Otherwise the form is saved, and the operator sets the line up with the client in the client's own
 * Twilio account (Integrations → Twilio).
 */
export type PhoneRoute = "managed" | "client_account";

export function phoneRoute(): PhoneRoute {
  const on =
    process.env.PHONE_ACCOUNTS === "managed" &&
    /^AC[0-9a-f]{32}$/i.test(process.env.TWILIO_ACCOUNT_SID ?? "") &&
    Boolean(process.env.TWILIO_AUTH_TOKEN) &&
    /^BU[0-9a-f]{32}$/i.test(process.env.TWILIO_PRIMARY_PROFILE_SID ?? "");
  // Never from a preview or a laptop: those would buy real numbers pointed at the wrong address.
  return on && isProduction() && !baseUrlProblem() && env.smsProvider() === "twilio" ? "managed" : "client_account";
}

const noticesTo = () => operatorEmails()[0] ?? process.env.OPS_ALERT_EMAIL ?? "";
const HOUR = 3_600_000;
const BRAND_CHECK = HOUR;
const CAMPAIGN_CHECK = 2 * HOUR;
const MAX_TRIES = 12;

type Next = { step: Step; waitMs?: number };

async function runStep(s: SetupState, org: Organization): Promise<Next> {
  const main: tw.Keys = { sid: process.env.TWILIO_ACCOUNT_SID!, token: process.env.TWILIO_AUTH_TOKEN! };
  const m = s.made;
  const k: tw.Keys = { sid: m.account_sid ?? "", token: m.auth_token ?? "" };
  const name = `ENQOR ${org.id}`;
  /** Creates a thing once: remembers it straight away, so a run that dies here doesn't make a second. */
  const once = async (key: Exclude<keyof typeof m, "profile_sent" | "trust_sent">, make: () => Promise<string>): Promise<string> => {
    if (!m[key]) {
      m[key] = await make();
      await saveSetup(s);
    }
    return m[key]!;
  };

  switch (s.step) {
    case "account": {
      if (!m.account_sid) Object.assign(m, await tw.findOrCreateAccount(main, name));
      await saveSetup(s);
      await saveCredentials(org.id, "twilio", { account_sid: m.account_sid, auth_token: m.auth_token }, null);
      return { step: "number" };
    }
    case "number": {
      if (!m.number_sid) Object.assign(m, await tw.findOrBuyNumber(k, s.form.businessPhone, s.form.state));
      await saveSetup(s);
      const r = await connectTwilioNumber(org, m.number_sid);
      if (!r.ok) throw new tw.TryLater("error" in r ? r.error : "The number couldn't be connected.");
      return { step: "profile" };
    }
    case "profile": {
      const p = tw.profileParts(s.form);
      const profile = await once("profile_sid", () => tw.createProfile(k, name, noticesTo()));
      const business = await once("business_sid", () => tw.createPart(k, "customer_profile_business_information", p.business, `${name} business`));
      const person = await once("person_sid", () => tw.createPart(k, "authorized_representative_1", p.person, `${name} person`));
      const address = await once("address_sid", () => tw.createAddress(k, p.address));
      const doc = await once("document_sid", () => tw.createDocument(k, address, `${name} address`));
      if (!m.profile_sent) {
        await tw.sendBundle(k, "CustomerProfiles", profile, [business, person, doc, process.env.TWILIO_PRIMARY_PROFILE_SID!]);
        m.profile_sent = true;
      }
      return { step: "trust" };
    }
    case "trust": {
      const trust = await once("trust_sid", () => tw.createTrustProduct(k, `${name} texting`, noticesTo()));
      const part = await once("messaging_sid", () => tw.createPart(k, "us_a2p_messaging_profile_information", { company_type: "private" }, `${name} texting`));
      if (!m.trust_sent) {
        await tw.sendBundle(k, "TrustProducts", trust, [part, m.profile_sid!]);
        m.trust_sent = true;
      }
      return { step: "brand" };
    }
    case "brand":
      await once("brand_sid", () => tw.findOrRegisterBrand(k, m.profile_sid!, m.trust_sid!));
      return { step: "brand_wait", waitMs: 5 * 60_000 };
    case "brand_wait": {
      const b = await tw.brandStatus(k, m.brand_sid!);
      if (b.state === "refused") throw new tw.NeedsPerson(`Carriers didn't accept the business details: ${b.why}`);
      return b.state === "approved" ? { step: "service" } : { step: "brand_wait", waitMs: BRAND_CHECK };
    }
    case "service":
      await once("service_sid", () => tw.findOrCreateService(k, name, `${env.baseUrl()}/api/twilio/sms`, m.number_sid!));
      return { step: "campaign" };
    case "campaign": {
      const urls = { privacy: `${env.baseUrl()}/privacy`, terms: `${env.baseUrl()}/sms-terms` };
      const text = tw.campaignText(org.name, `${env.baseUrl()}/f/${org.public_key}`, urls);
      await once("campaign_sid", () => tw.findOrCreateCampaign(k, m.service_sid!, m.brand_sid!, text, urls));
      return { step: "campaign_wait", waitMs: CAMPAIGN_CHECK };
    }
    case "campaign_wait": {
      const c = await tw.campaignStatus(k, m.service_sid!);
      if (c.state === "refused") throw new tw.NeedsPerson(`Carriers didn't accept the texting campaign: ${c.why}`);
      if (c.state === "waiting") return { step: "campaign_wait", waitMs: CAMPAIGN_CHECK };
      await saveCredentials(org.id, "twilio", { account_sid: m.account_sid, auth_token: m.auth_token, messaging_service_sid: m.service_sid }, null);
      await switchTextingOn(org);
      await startFirstMonth(org.id);
      return { step: "done" };
    }
    case "done":
      return { step: "done" };
  }
}

/** The first month of texting, and the refund promise, count from today. */
async function startFirstMonth(orgId: string) {
  const { data } = await adminDb().from("sales_companies").select("id, setup, pilot_start").eq("org_id", orgId);
  const today = new Date().toISOString().slice(0, 10);
  for (const c of (data ?? []) as Array<{ id: string; setup: Record<string, boolean> | null; pilot_start: string | null }>) {
    if (c.pilot_start) continue;
    await adminDb().from("sales_companies").update({ pilot_start: today, pilot_end: addDays(today, OFFER.guaranteeDays), setup: { ...(c.setup ?? {}), a2pok: true, texton: true } }).eq("id", c.id);
  }
}

async function switchTextingOn(org: Organization) {
  const { data } = await adminDb().from("organizations").select("settings").eq("id", org.id).maybeSingle();
  const settings = { ...((data?.settings ?? {}) as Partial<OrgSettings>), texting: { live: true } };
  const { error } = await adminDb().from("organizations").update({ settings }).eq("id", org.id);
  if (error) throw new tw.TryLater("Couldn't switch texting on.");
}

/** Moves one client's setup as far as it can go now. Safe to call as often as you like. */
export async function advanceSetup(orgId: string, now = new Date()): Promise<"not_ready" | "busy" | "waiting" | "needs_you" | "done"> {
  if (phoneRoute() !== "managed" || !(await firstPaymentConfirmed(orgId))) return "not_ready";
  const s = await claimSetup(orgId, now);
  if (!s) return "busy";
  try {
    const { data } = await adminDb().from("organizations").select("*").eq("id", orgId).maybeSingle();
    const org = data as Organization | null;
    if (!org) return "not_ready";
    // The client may have connected their own Twilio already. Then there's nothing to buy.
    if (!s.made.account_sid && org.sms_number) {
      Object.assign(s, { status: "needs_you", problem: "This business already has a number connected, so no new one was bought." });
      await saveSetup(s);
      return "needs_you";
    }
    for (;;) {
      try {
        const next = await runStep(s, org);
        const moved = next.step !== s.step;
        Object.assign(s, { step: next.step, tries: moved ? 0 : s.tries, problem: null, nextAt: next.waitMs ? new Date(now.getTime() + next.waitMs).toISOString() : null });
        if (s.step === "done") {
          s.status = "done";
          s.form.ein = ""; // only needed for the registration, so it isn't kept
        }
        await saveSetup(s);
        if (s.step === "done") {
          await tellEveryone(org, s);
          return "done";
        }
        if (next.waitMs) return "waiting";
      } catch (e) {
        const passing = e instanceof tw.TryLater;
        if (!passing && !(e instanceof tw.NeedsPerson)) await captureError(e, { kind: "cron", route: "onboarding:provision", orgId });
        s.tries += 1;
        s.problem = e instanceof Error ? e.message : "Something went wrong.";
        if (passing && s.tries < MAX_TRIES) {
          s.nextAt = new Date(now.getTime() + Math.min(2 ** s.tries, 60) * 60_000).toISOString();
          await saveSetup(s);
          return "waiting";
        }
        s.status = "needs_you";
        await saveSetup(s);
        await emailOperators(`ENQOR setup stopped: ${org.name}`, `${org.name}'s phone setup stopped and needs you.\n\nWhat happened: ${s.problem}\n\nOpen their page in the CRM, fix it, then press "Try again". The client only sees that you're on it.\n\n${env.baseUrl()}/crm/customers`);
        return "needs_you";
      }
    }
  } finally {
    await releaseSetup(s.id);
  }
}

/** Called by the every-minute job. */
export async function advanceOpenSetups(): Promise<number> {
  if (phoneRoute() !== "managed") return 0;
  let n = 0;
  for (const orgId of (await openSetups()).slice(0, 5)) {
    await advanceSetup(orgId).catch((e) => captureError(e, { kind: "cron", route: "onboarding:provision", orgId }));
    n++;
  }
  return n;
}

export async function emailOperators(subject: string, text: string) {
  for (const to of operatorEmails()) await sendEmail({ to, subject, text }).catch((e) => captureError(e, { kind: "job", route: "onboarding:email" }));
}

async function tellEveryone(org: Organization, s: SetupState) {
  await sendEmail({
    to: s.form.email,
    subject: `Texting is on for ${org.name}`,
    text: `Hi ${s.form.firstName},\n\nUS phone carriers approved ${org.name}. From now on, when a call from a mobile is missed, the caller gets a text from your business within seconds.\n\nThe texts come from ${formatUsPhone(s.made.number ?? "")}. Customers keep calling your usual number.\n\nTo see it work, call your business number from another mobile and let it ring.\n\nQuestions? Just reply to this email.\n\nENQOR`,
    replyTo: noticesTo() || null,
  }).catch((e) => captureError(e, { kind: "job", route: "onboarding:email", orgId: org.id }));
  await emailOperators(`Texting is live: ${org.name}`, `Carriers approved ${org.name} and texting is switched on. Their first ${OFFER.guaranteeDays} days of texting start today.\n\nMake a test call with them, then check in after a week.`);
}
