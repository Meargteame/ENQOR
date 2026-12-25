import type { Day, OrgSettings, Window } from "@/lib/settings";
import { isTextableNumber, normalizeEmail, normalizePhone } from "@/lib/workflows/rules";
import { isCarrier, type CarrierId } from "./forwarding";

/**
 * The one form a client fills in after paying. It holds everything the phone account, the number and
 * the US texting registration need, so nobody has to open another site. Pure checks, no database.
 */

/** The values Twilio accepts for a private company (a2p-10dlc "Gather business information"). */
export const BUSINESS_TYPES = [
  { value: "Limited Liability Corporation", label: "LLC" },
  { value: "Corporation", label: "Corporation (Inc.)" },
  { value: "Partnership", label: "Partnership" },
  { value: "Co-operative", label: "Co-operative" },
] as const;
export const JOB_POSITIONS = [
  { value: "CEO", label: "Owner or CEO" },
  { value: "GM", label: "General manager" },
  { value: "Director", label: "Director" },
  { value: "VP", label: "Vice president" },
  { value: "CFO", label: "Finance head" },
  { value: "Other", label: "Something else" },
] as const;
export const US_STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");

export type SetupForm = {
  legalName: string;
  /** Nine digits. Encrypted, and deleted once carriers approve the registration. */
  ein: string;
  businessType: string;
  website: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  firstName: string;
  lastName: string;
  position: string;
  email: string;
  /** Their mobile: carriers may use it to check the registration, and urgent alerts go here. */
  mobile: string;
  /** The number customers already call. */
  businessPhone: string;
  carrier: CarrierId;
  timezone: string;
  hours: OrgSettings["businessHours"];
  authorizedAt: string;
};

export type FieldErrors = Partial<Record<keyof SetupForm | "authorized", string>>;
const DAYS: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** The exact sentence the client ticks. Saved with the time, so it's clear what they agreed to. */
export const AUTHORIZATION =
  "I'm allowed to act for this business. The details above are correct, and ENQOR may use them to register the business for text messaging with US phone carriers.";

export function readHours(input: string): Window[] | null {
  const out: Window[] = [];
  for (const part of input.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/);
    if (!m || `${m[3]}${m[4]}` <= `${m[1]}${m[2]}`) return null;
    out.push([`${m[1]}:${m[2]}`, `${m[3]}:${m[4]}`]);
  }
  return out;
}

export function readWebsite(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) && !u.username ? u.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

/** Checks the posted form. Every problem is named next to its own field, in plain words. */
export function readSetupForm(get: (key: string) => string, now = new Date()): { ok: true; form: SetupForm } | { ok: false; errors: FieldErrors } {
  const t = (k: string, max = 120) => get(k).replace(/\s+/g, " ").trim().slice(0, max);
  const errors: FieldErrors = {};
  const need = (k: keyof SetupForm, message: string, max?: number) => {
    const v = t(k, max);
    if (!v) errors[k] = message;
    return v;
  };
  const oneOf = (k: keyof SetupForm, options: readonly { value: string }[] | string[], message: string) => {
    const v = t(k);
    if (!options.some((o) => (typeof o === "string" ? o : o.value) === v)) errors[k] = message;
    return v;
  };

  const legalName = need("legalName", "Enter the name on your IRS letter.");
  const ein = get("ein").replace(/\D/g, "");
  if (ein.length !== 9) errors.ein = "An EIN has 9 digits, like 12-3456789.";
  const businessType = oneOf("businessType", BUSINESS_TYPES, "Pick what kind of company it is.");
  const website = readWebsite(get("website"));
  if (!website) errors.website = "Enter your website, like riverahvac.com. Carriers look at it.";
  const street = need("street", "Enter the street address on your business papers.");
  if (street && /\bp\.?\s*o\.?\s*box\b/i.test(street)) errors.street = "Carriers don't take a PO box. Enter a street address.";
  const city = need("city", "Enter the city.");
  const state = oneOf("state", US_STATES, "Pick the state.");
  const zip = t("zip");
  if (!/^\d{5}(-\d{4})?$/.test(zip)) errors.zip = "Enter a ZIP code with 5 digits.";
  const firstName = need("firstName", "Enter a first name.", 60);
  const lastName = need("lastName", "Enter a last name.", 60);
  const position = oneOf("position", JOB_POSITIONS, "Pick their role.");
  const email = normalizeEmail(t("email", 200)) ?? "";
  if (!email) errors.email = "Enter an email address.";
  const mobile = normalizePhone(get("mobile")) ?? "";
  if (!isTextableNumber(mobile)) errors.mobile = "Enter a US mobile number with its area code.";
  const businessPhone = normalizePhone(get("businessPhone")) ?? "";
  if (!isTextableNumber(businessPhone)) errors.businessPhone = "Enter the number your customers call, with its area code.";
  const carrier = t("carrier");
  if (!isCarrier(carrier)) errors.carrier = "Pick your phone company. “I'm not sure” is fine.";
  const timezone = t("timezone");
  try {
    if (!timezone) throw new Error();
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    errors.timezone = "Pick your time zone.";
  }
  const hours = {} as SetupForm["hours"];
  for (const d of DAYS) {
    const w = readHours(get(`hours_${d}`));
    if (!w) errors.hours = "One of your hours closes before it opens. Check the times.";
    hours[d] = w ?? [];
  }
  if (!errors.hours && DAYS.every((d) => !hours[d].length)) errors.hours = "Open at least one day, so we know when you can call people back.";
  if (get("authorized") !== "1") errors.authorized = "Tick this to go on. We can't register the business without it.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    form: {
      legalName, ein, businessType, website: website!, street, city, state, zip, firstName, lastName, position, email, mobile, businessPhone,
      carrier: carrier as CarrierId, timezone, hours, authorizedAt: now.toISOString(),
    },
  };
}
