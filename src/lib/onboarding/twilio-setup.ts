import "server-only";
import type { SetupForm } from "./form";

/**
 * The Twilio calls a client's setup needs, as plain requests. Addresses, field names and the two policy
 * ids are from Twilio's "ISV standard onboarding" API guide, read on 2026-12-22.
 */
export type Keys = { sid: string; token: string };

/** Worth trying again by itself: the network, Twilio being down or too busy. */
export class TryLater extends Error {}
/** Trying again won't help: a person has to look at it. */
export class NeedsPerson extends Error {}

const CORE = "https://api.twilio.com/2010-04-01";
const TRUST = "https://trusthub.twilio.com/v1";
const MSG = "https://messaging.twilio.com/v1";
const PROFILE_POLICY = "RNdfbf3fae0e1107f8aded0e7cead80bf5";
const TRUST_POLICY = "RNb0d4771c2c98518d916a3d4cd70a8f8b";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Form = Record<string, string | string[]>;

export async function call(k: Keys, url: string, form?: Form): Promise<Json> {
  const body = form ? new URLSearchParams(Object.entries(form).flatMap(([n, v]) => (Array.isArray(v) ? v.map((x) => [n, x]) : [[n, v]]))).toString() : undefined;
  let res: Response;
  try {
    res = await fetch(url, {
      method: form ? "POST" : "GET",
      headers: {
        authorization: "Basic " + Buffer.from(`${k.sid}:${k.token}`).toString("base64"),
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new TryLater("Twilio didn't answer.");
  }
  const json = (await res.json().catch(() => ({}))) as Json;
  if (res.ok) return json;
  const why = `Twilio answered HTTP ${res.status}${json.message ? `: ${String(json.message).slice(0, 300)}` : ""}.`;
  if (res.status === 429 || res.status >= 500) throw new TryLater(why);
  throw new NeedsPerson(why);
}

/** Attaching something that's already attached is fine. Any other refusal isn't. */
async function attach(k: Keys, url: string, form: Form) {
  try {
    await call(k, url, form);
  } catch (e) {
    if (!(e instanceof NeedsPerson && /already|exists|duplicate/i.test(e.message))) throw e;
  }
}

// --- 1. The client's own phone account, under ENQOR's -----------------------
export async function findOrCreateAccount(main: Keys, name: string): Promise<{ account_sid: string; auth_token: string }> {
  const found = await call(main, `${CORE}/Accounts.json?FriendlyName=${encodeURIComponent(name)}&Status=active`);
  const a = ((found.accounts ?? []) as Json[]).find((x) => x.friendly_name === name) ?? (await call(main, `${CORE}/Accounts.json`, { FriendlyName: name }));
  if (!a.sid || !a.auth_token) throw new NeedsPerson("Twilio didn't return the new account's details.");
  return { account_sid: a.sid, auth_token: a.auth_token };
}

// --- 2. A local number ------------------------------------------------------
export async function findOrBuyNumber(k: Keys, nearPhone: string, state: string): Promise<{ number_sid: string; number: string }> {
  const base = `${CORE}/Accounts/${k.sid}`;
  const have = await call(k, `${base}/IncomingPhoneNumbers.json?PageSize=20`);
  const mine = (have.incoming_phone_numbers ?? []) as Json[];
  if (mine.length) return { number_sid: mine[0].sid, number: mine[0].phone_number };
  const wants = "SmsEnabled=true&VoiceEnabled=true&PageSize=5";
  const area = /^\+1(\d{3})/.exec(nearPhone)?.[1];
  // The business's own area code first, then anywhere in its state.
  for (const where of [area ? `AreaCode=${area}` : null, `InRegion=${state}`]) {
    if (!where) continue;
    const free = await call(k, `${base}/AvailablePhoneNumbers/US/Local.json?${where}&${wants}`);
    const pick = (free.available_phone_numbers as Json[] | undefined)?.[0];
    if (!pick) continue;
    const got = await call(k, `${base}/IncomingPhoneNumbers.json`, { PhoneNumber: pick.phone_number });
    return { number_sid: got.sid, number: got.phone_number };
  }
  throw new NeedsPerson("Twilio has no local number free in that area code or state. Pick one in Twilio.");
}

// --- 3. Who the client is (a "secondary customer profile") ------------------
export const profileParts = (f: SetupForm) => ({
  business: {
    business_name: f.legalName,
    website_url: f.website,
    business_regions_of_operation: "USA_AND_CANADA",
    business_type: f.businessType,
    business_registration_identifier: "EIN",
    business_identity: "direct_customer",
    business_industry: "CONSTRUCTION",
    business_registration_number: f.ein,
  },
  person: { first_name: f.firstName, last_name: f.lastName, email: f.email, phone_number: f.mobile, business_title: f.position, job_position: f.position },
  address: { CustomerName: f.legalName, Street: f.street, City: f.city, Region: f.state, PostalCode: f.zip, IsoCountry: "US" },
});

export const createProfile = (k: Keys, name: string, noticesTo: string) =>
  call(k, `${TRUST}/CustomerProfiles`, { FriendlyName: name, Email: noticesTo, PolicySid: PROFILE_POLICY }).then((r) => String(r.sid));
export const createPart = (k: Keys, type: string, attributes: Json, name: string) =>
  call(k, `${TRUST}/EndUsers`, { FriendlyName: name, Type: type, Attributes: JSON.stringify(attributes) }).then((r) => String(r.sid));
export const createAddress = (k: Keys, a: Record<string, string>) => call(k, `${CORE}/Accounts/${k.sid}/Addresses.json`, a).then((r) => String(r.sid));
export const createDocument = (k: Keys, addressSid: string, name: string) =>
  call(k, `${TRUST}/SupportingDocuments`, { FriendlyName: name, Type: "customer_profile_address", Attributes: JSON.stringify({ address_sids: addressSid }) }).then((r) => String(r.sid));

/** Attaches the parts, checks them against Twilio's rules, and sends the bundle for review. */
export async function sendBundle(k: Keys, kind: "CustomerProfiles" | "TrustProducts", sid: string, parts: string[], notices?: string) {
  const at = `${TRUST}/${kind}/${sid}`;
  for (const p of parts) await attach(k, `${at}/EntityAssignments`, { ObjectSid: p });
  const seen = await call(k, `${at}/Evaluations`, { PolicySid: kind === "CustomerProfiles" ? PROFILE_POLICY : TRUST_POLICY });
  if (seen.status === "noncompliant") {
    const bad = ((seen.results ?? []) as Json[]).filter((r) => r.passed === false).map((r) => r.failure_reason || r.friendly_name).filter(Boolean);
    throw new NeedsPerson(`Twilio says the details aren't complete${bad.length ? `: ${bad.join("; ")}` : ""}.`);
  }
  await call(k, at, { Status: "pending-review", ...(notices ? { Email: notices } : {}) });
}

export const createTrustProduct = (k: Keys, name: string, noticesTo: string) =>
  call(k, `${TRUST}/TrustProducts`, { FriendlyName: name, Email: noticesTo, PolicySid: TRUST_POLICY }).then((r) => String(r.sid));

// --- 4. The brand (costs money, once) ---------------------------------------
export async function findOrRegisterBrand(k: Keys, profileSid: string, trustSid: string): Promise<string> {
  const have = await call(k, `${MSG}/a2p/BrandRegistrations?PageSize=20`);
  const mine = ((have.data ?? []) as Json[]).find((b) => b.customer_profile_bundle_sid === profileSid && b.status !== "FAILED");
  if (mine) return mine.sid;
  const b = await call(k, `${MSG}/a2p/BrandRegistrations`, { CustomerProfileBundleSid: profileSid, A2PProfileBundleSid: trustSid, SkipAutomaticSecVet: "true" });
  return String(b.sid);
}

export async function brandStatus(k: Keys, sid: string): Promise<{ state: "waiting" | "approved" | "refused"; why?: string }> {
  const b = await call(k, `${MSG}/a2p/BrandRegistrations/${sid}`);
  if (b.status === "APPROVED") return { state: "approved" };
  if (b.status === "FAILED" || b.status === "SUSPENDED") {
    const errors = ((b.errors ?? []) as Json[]).map((e) => e.description ?? e.message).filter(Boolean).join("; ");
    return { state: "refused", why: String(b.failure_reason || errors || b.status) };
  }
  return { state: "waiting" };
}

// --- 5. The messaging service and the campaign (costs money, monthly) --------
export async function findOrCreateService(k: Keys, name: string, smsUrl: string, numberSid: string): Promise<string> {
  const have = await call(k, `${MSG}/Services?PageSize=50`);
  const mine = ((have.services ?? []) as Json[]).find((s) => s.friendly_name === name);
  const sid = String(mine?.sid ?? (await call(k, `${MSG}/Services`, { FriendlyName: name, InboundRequestUrl: smsUrl, UseInboundWebhookOnNumber: "true" })).sid);
  await attach(k, `${MSG}/Services/${sid}/PhoneNumbers`, { PhoneNumberSid: numberSid });
  return sid;
}

/** What carriers are told ENQOR sends for this business. The samples are the product's real messages. */
export function campaignText(company: string, requestForm: string, urls: { privacy: string; terms: string }) {
  return {
    Description: `${company} is a heating and air-conditioning (HVAC) company. We text customers who contact us first: when someone calls our business line and we can't answer, we text them once to ask how we can help and when we'll call back. When someone texts us, we reply. When someone sends a service request on our online form and ticks the text-message box, we confirm it, follow up about it and send reminders for visits they book. Customers can reply to pick a visit time from a short list. After a finished visit we may send one message asking how it went, with a link to our own review page. All messages are about the customer's own request. We never send marketing texts and never buy or share phone numbers. We also send alerts about new requests to our own team, with a link to the request in ENQOR, our lead follow-up software.`,
    MessageFlow: `Customers always contact ${company} first. (1) Phone: when a customer calls our business number and we can't answer, a recorded message says that ${company} will text them right away and call them back. We then send one text to the number that called. (2) Text: when a customer texts our business number, we reply. (3) Online request form at ${requestForm}: it has an optional, unticked box to agree to texts about the request, with links to the privacy policy (${urls.privacy}) and SMS terms (${urls.terms}). (4) Booking by text: when a customer replies BOOK, the list of times says "We'll text you about the visit". Replying with a number books it, and we then text about that visit only. Every text says "Reply STOP to opt out", and STOP ends all texts.`,
    MessageSamples: [
      `Hi, this is ${company}. Sorry we missed your call! How can we help? Reply here or we'll call you back shortly. Reply STOP to opt out.`,
      `Hi Maria, thanks for contacting ${company}. We've got your request and someone will call you shortly. Reply STOP to opt out.`,
      `Hi Maria, ${company} here following up on your request. Still need help? Reply here and we'll get you booked in. Reply STOP to opt out.`,
      `${company}: pick a visit time. 1) Tue, Dec 22, 8-10 AM 2) Tue, Dec 22, 10 AM-12 PM 3) Wed, Dec 23, 8-10 AM. Reply 1, 2 or 3 to book, or MORE for other times. We'll text you about the visit. Reply STOP to opt out.`,
      `Hi Maria, you're booked with ${company}: repair visit, Tue Dec 22, 10 AM to 12 PM. Reply here if anything changes. Reply STOP to opt out.`,
    ],
  };
}

export async function findOrCreateCampaign(k: Keys, serviceSid: string, brandSid: string, text: ReturnType<typeof campaignText>, urls: { privacy: string; terms: string }): Promise<string> {
  const at = `${MSG}/Services/${serviceSid}/Compliance/Usa2p`;
  const have = await call(k, at);
  const mine = ((have.compliance ?? []) as Json[]).find((c) => c.campaign_status !== "FAILED");
  if (mine) return mine.sid;
  const c = await call(k, at, {
    BrandRegistrationSid: brandSid,
    ...text,
    UsAppToPersonUsecase: "LOW_VOLUME",
    HasEmbeddedLinks: "true",
    HasEmbeddedPhone: "false",
    PrivacyPolicyUrl: urls.privacy,
    TermsAndConditionsUrl: urls.terms,
  });
  return String(c.sid);
}

export async function campaignStatus(k: Keys, serviceSid: string): Promise<{ state: "waiting" | "approved" | "refused"; why?: string }> {
  const have = await call(k, `${MSG}/Services/${serviceSid}/Compliance/Usa2p`);
  const c = ((have.compliance ?? []) as Json[])[0];
  if (c?.campaign_status === "VERIFIED") return { state: "approved" };
  if (c?.campaign_status === "FAILED") return { state: "refused", why: ((c.errors ?? []) as Json[]).map((e) => e.description ?? e.message).filter(Boolean).join("; ") || "Carriers refused the campaign." };
  return { state: "waiting" };
}
