/**
 * Pay first, one form, and a phone line that sets itself up. Twilio is simulated here: nothing in this
 * file opens an account, buys a number or registers anything.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
const emails: Array<{ to: string; subject: string; text: string }> = [];
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    emails.push(m);
    return { providerId: "E", status: "sent" };
  },
}));

import { getCredentials } from "@/lib/integrations/credentials";
import { readHours, readSetupForm, readWebsite, type SetupForm } from "@/lib/onboarding/form";
import { CARRIERS, forwardingFor } from "@/lib/onboarding/forwarding";
import { checkGuarantee, guaranteeVerdict } from "@/lib/onboarding/guarantee";
import { openClientSetup } from "@/lib/onboarding/open-client";
import { firstPaymentConfirmed, paymentLink } from "@/lib/onboarding/payment";
import { advanceOpenSetups, advanceSetup, phoneRoute } from "@/lib/onboarding/provision";
import { claimSetup, loadSetup, releaseSetup, reopenForm, retrySetup, submitSetup } from "@/lib/onboarding/store";
import { campaignText, profileParts } from "@/lib/onboarding/twilio-setup";
import { setupView, type SetupFacts } from "@/lib/onboarding/view";

const MAIN = "AC" + "0".repeat(32);
const SUB = "AC" + "1".repeat(32);
const TOKEN = "a".repeat(32);
const PRIMARY = "BU" + "9".repeat(32);
const ORG = "00000000-0000-4000-8000-000000000001";
const CO = "00000000-0000-4000-8000-0000000000c1";
const NOW = new Date("2027-01-05T15:00:00Z");

const good: Record<string, string> = {
  legalName: "Rivera Heating LLC", ein: "12-3456789", businessType: "Limited Liability Corporation", website: "riverahvac.com",
  street: "10 Main St", city: "Austin", state: "TX", zip: "78701", firstName: "Ana", lastName: "Rivera", position: "CEO",
  email: "ana@riverahvac.com", mobile: "(512) 555-0177", businessPhone: "512-555-0100", carrier: "verizon", timezone: "America/Chicago",
  hours_mon: "08:00-17:00", hours_tue: "08:00-17:00", authorized: "1",
};
const read = (over: Record<string, string> = {}) => readSetupForm((k) => ({ ...good, ...over })[k] ?? "", NOW);
const form = (): SetupForm => {
  const r = read();
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};

// ---------------------------------------------------------------------------
// A pretend Twilio that remembers what it was asked to make
// ---------------------------------------------------------------------------
type Call = { method: string; url: string; body: URLSearchParams; as: string };
let calls: Call[];
let tw: { accounts: Array<Record<string, string>>; numbers: Array<Record<string, string>>; brands: Array<Record<string, unknown>>; services: Array<Record<string, string>>; campaigns: Array<Record<string, unknown>>; compliant: boolean; fail: null | ((c: Call) => number | null) };
let seq: number;
const id = (p: string) => p + String(++seq).padStart(32, "0");

function fakeTwilio(c: Call): Record<string, unknown> {
  const u = new URL(c.url);
  const p = u.pathname;
  const post = c.method === "POST";
  if (p === "/2010-04-01/Accounts.json") {
    if (!post) return { accounts: tw.accounts.filter((a) => a.friendly_name === u.searchParams.get("FriendlyName")) };
    const a = { sid: SUB, auth_token: TOKEN, friendly_name: c.body.get("FriendlyName")! };
    tw.accounts.push(a);
    return a;
  }
  if (p.includes("/AvailablePhoneNumbers/")) return { available_phone_numbers: u.searchParams.get("AreaCode") === "512" ? [{ phone_number: "+15125550199" }] : [] };
  if (p.endsWith("/IncomingPhoneNumbers.json")) {
    if (!post) return { incoming_phone_numbers: tw.numbers };
    const n = { sid: id("PN"), phone_number: c.body.get("PhoneNumber")! };
    tw.numbers.push(n);
    return n;
  }
  if (p.endsWith("/Evaluations")) return tw.compliant ? { status: "compliant" } : { status: "noncompliant", results: [{ passed: false, failure_reason: "Business name is missing" }] };
  if (p.endsWith("/BrandRegistrations")) {
    if (!post) return { data: tw.brands };
    const b = { sid: id("BN"), status: "PENDING", customer_profile_bundle_sid: c.body.get("CustomerProfileBundleSid") };
    tw.brands.push(b);
    return b;
  }
  if (p.includes("/BrandRegistrations/")) return tw.brands.find((b) => p.endsWith(String(b.sid)))!;
  if (p === "/v1/Services") {
    if (!post) return { services: tw.services };
    const s = { sid: id("MG"), friendly_name: c.body.get("FriendlyName")! };
    tw.services.push(s);
    return s;
  }
  if (p.endsWith("/Compliance/Usa2p")) {
    if (!post) return { compliance: tw.campaigns };
    const k = { sid: id("QE"), campaign_status: "IN_PROGRESS" };
    tw.campaigns.push(k);
    return k;
  }
  if (p.endsWith("/CustomerProfiles") || p.endsWith("/TrustProducts")) return { sid: id("BU") };
  return { sid: id("XX") };
}
const posts = (part: string) => calls.filter((c) => c.method === "POST" && c.url.includes(part));

beforeEach(() => {
  db = new FakeDb();
  calls = [];
  emails.length = 0;
  seq = 0;
  tw = { accounts: [], numbers: [], brands: [], services: [], campaigns: [], compliant: true, fail: null };
  process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("PUBLIC_BASE_URL", "https://www.enqor.site");
  vi.stubEnv("SMS_PROVIDER", "twilio");
  vi.stubEnv("PHONE_ACCOUNTS", "managed");
  vi.stubEnv("TWILIO_ACCOUNT_SID", MAIN);
  vi.stubEnv("TWILIO_AUTH_TOKEN", "f".repeat(32));
  vi.stubEnv("TWILIO_PRIMARY_PROFILE_SID", PRIMARY);
  vi.stubEnv("OPS_ADMIN_EMAILS", "owner@enqor.site");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const as = Buffer.from(String((init.headers as Record<string, string>).authorization).slice(6), "base64").toString().split(":")[0];
    const c: Call = { method: init.method ?? "GET", url, body: new URLSearchParams(String(init.body ?? "")), as };
    calls.push(c);
    const status = tw.fail?.(c);
    if (status) return new Response(JSON.stringify({ message: "Something about this request" }), { status });
    return new Response(JSON.stringify(fakeTwilio(c)), { status: 200 });
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  db.rows("organizations").push(db.insertRow("organizations", { id: ORG, name: "Rivera Heating", sms_number: null, public_key: "pk1", settings: { calls: { mode: "forwarded" } } }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const company = (over: Record<string, unknown> = {}) => {
  const row = db.insertRow("sales_companies", { id: CO, name: "Rivera Heating", owner_name: "Ana Rivera", email: "ana@riverahvac.com", stage: "pilot", org_id: ORG, paid_since: "2027-01-05", price: null, pilot_start: null, setup: {}, ...over });
  db.rows("sales_companies").push(row);
  return row;
};
const org = () => db.rows("organizations")[0];
const later = (h: number) => new Date(NOW.getTime() + h * 3_600_000);

describe("the one form", () => {
  it("reads a complete form, however the numbers are typed", () => {
    expect(form()).toMatchObject({ ein: "123456789", mobile: "+15125550177", businessPhone: "+15125550100", website: "https://riverahvac.com", state: "TX", authorizedAt: NOW.toISOString() });
    expect(form().hours).toMatchObject({ mon: [["08:00", "17:00"]], wed: [] });
  });
  it("names every problem next to its own field", () => {
    const r = read({ ein: "123", website: "none", street: "PO Box 9", zip: "7", mobile: "555", carrier: "", hours_mon: "17:00-08:00", authorized: "" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["authorized", "carrier", "ein", "hours", "mobile", "street", "website", "zip"]);
  });
  it("never goes on without the tick", () => {
    expect(read({ authorized: "on" }).ok).toBe(false);
  });
  it("reads hours and websites safely", () => {
    expect(readHours("08:00-12:00, 13:00-17:00")).toHaveLength(2);
    expect(readHours("")).toEqual([]);
    expect(readHours("8-5")).toBeNull();
    expect(readWebsite("https://user:pw@x.com")).toBeNull();
    expect(readWebsite("javascript:alert(1)")).toBeNull();
  });
});

describe("forwarding", () => {
  it("shows the codes from each carrier's own page, with the number filled in", () => {
    expect(forwardingFor("verizon", "+15125550199").dial).toEqual(["*715125550199"]);
    expect(forwardingFor("tmobile", "+15125550199").dial).toEqual(["**61*15125550199#", "**67*15125550199#", "**62*15125550199#"]);
  });
  it("gives words, not a guessed code, where no official code was found", () => {
    for (const c of CARRIERS.filter((x) => !["verizon", "tmobile"].includes(x.value))) {
      const g = forwardingFor(c.value, "+15125550199");
      expect(g.dial).toEqual([]);
      expect(g.steps.join(" ")).toContain("(512) 555-0199");
    }
  });
});

describe("pay first", () => {
  it("counts a payment only on a company an operator linked, and not after they leave", async () => {
    expect(await firstPaymentConfirmed(ORG)).toBe(false);
    const c = company({ paid_since: null });
    expect(await firstPaymentConfirmed(ORG)).toBe(false);
    c.paid_since = "2027-01-05";
    expect(await firstPaymentConfirmed(ORG)).toBe(true);
    c.stage = "lost";
    expect(await firstPaymentConfirmed(ORG)).toBe(false);
  });
  it("makes no Twilio request at all before the payment", async () => {
    company({ paid_since: null });
    await submitSetup(ORG, form(), null);
    expect(await advanceSetup(ORG, NOW)).toBe("not_ready");
    await advanceOpenSetups();
    expect(calls).toHaveLength(0);
  });
  it("makes none while the owner hasn't switched phone accounts on, or outside the live site", async () => {
    company();
    await submitSetup(ORG, form(), null);
    for (const [k, v] of [["PHONE_ACCOUNTS", ""], ["TWILIO_PRIMARY_PROFILE_SID", ""], ["VERCEL_ENV", "preview"], ["SMS_PROVIDER", "simulated"]]) {
      const before = process.env[k]!;
      vi.stubEnv(k, v);
      expect(phoneRoute(), k).toBe("client_account");
      expect(await advanceSetup(ORG, NOW), k).toBe("not_ready");
      vi.stubEnv(k, before);
    }
    expect(calls).toHaveLength(0);
  });
  it("only offers a payment link that is https", () => {
    vi.stubEnv("PAYMENT_LINK_URL", "http://pay.example.com");
    expect(paymentLink()).toBeNull();
    vi.stubEnv("PAYMENT_LINK_URL", "https://pay.example.com/x");
    expect(paymentLink()).toBe("https://pay.example.com/x");
  });
});

describe("setting up the phone line", () => {
  beforeEach(async () => {
    company();
    await submitSetup(ORG, form(), null);
  });

  it("goes from the form to live texting, buying each thing once", async () => {
    expect(await advanceSetup(ORG, NOW)).toBe("waiting");
    expect(org().sms_number).toBe("+15125550199");
    expect(org().settings.texting).toEqual({ live: false });
    expect((await loadSetup(ORG))!.step).toBe("brand_wait");
    // The client's things are made with the client's own account, not ENQOR's.
    expect(posts("BrandRegistrations")[0].as).toBe(SUB);
    expect(posts("/Accounts.json")[0].as).toBe(MAIN);
    // Before its time, nothing is asked again.
    const n = calls.length;
    expect(await advanceSetup(ORG, NOW)).toBe("busy");
    expect(calls).toHaveLength(n);

    expect(await advanceSetup(ORG, later(2))).toBe("waiting"); // still pending
    tw.brands[0].status = "APPROVED";
    expect(await advanceSetup(ORG, later(4))).toBe("waiting");
    expect((await loadSetup(ORG))!.step).toBe("campaign_wait");
    tw.campaigns[0].campaign_status = "VERIFIED";
    expect(await advanceSetup(ORG, later(100))).toBe("done");

    expect(org().settings.texting).toEqual({ live: true });
    expect(org().settings.calls).toEqual({ mode: "forwarded" });
    expect((await getCredentials(ORG, "twilio"))!.messaging_service_sid).toBe(tw.services[0].sid);
    expect(db.rows("sales_companies")[0].pilot_start).toBeTruthy();
    for (const once of ["/Accounts.json", "/IncomingPhoneNumbers.json", "/v1/CustomerProfiles", "/a2p/BrandRegistrations", "/Compliance/Usa2p"]) {
      expect(posts(once).filter((c) => new URL(c.url).pathname.endsWith(once.split("/").pop()!)), once).toHaveLength(1);
    }
    expect(emails.map((e) => e.to).sort()).toEqual(["ana@riverahvac.com", "owner@enqor.site"]);
  });

  it("keeps the EIN encrypted, and deletes it once texting is approved", async () => {
    const row = () => db.rows("integration_credentials").find((r) => r.provider === "setup")!;
    expect(JSON.stringify(row())).not.toContain("123456789");
    await advanceSetup(ORG, NOW);
    tw.brands[0].status = "APPROVED";
    await advanceSetup(ORG, later(4));
    tw.campaigns[0].campaign_status = "VERIFIED";
    await advanceSetup(ORG, later(100));
    expect((await loadSetup(ORG))!.form.ein).toBe("");
    expect(emails.map((e) => e.text).join()).not.toContain("123456789");
  });

  it("two runs at the same moment can't both work on it", async () => {
    const first = await claimSetup(ORG, NOW);
    expect(first).not.toBeNull();
    expect(await claimSetup(ORG, NOW)).toBeNull();
    expect(await advanceSetup(ORG, NOW)).toBe("busy");
    await releaseSetup(first!.id);
    expect(await claimSetup(ORG, NOW)).not.toBeNull();
  });

  it("a run that dies after buying the number finds it again instead of buying another", async () => {
    let cut = false;
    tw.fail = (c) => (c.url.includes("/IncomingPhoneNumbers/PN") && !cut ? ((cut = true), 503) : null);
    await advanceSetup(ORG, NOW);
    // As if the save after buying was lost too.
    const s = (await loadSetup(ORG))!;
    delete s.made.number_sid;
    delete s.made.number;
    const { saveSetup } = await import("@/lib/onboarding/store");
    await saveSetup(s);
    await advanceSetup(ORG, later(1));
    expect(posts("/IncomingPhoneNumbers.json")).toHaveLength(1);
    expect(org().sms_number).toBe("+15125550199");
  });

  it("tries again by itself when Twilio is down, and stops for a person when the details are refused", async () => {
    tw.fail = () => 503;
    expect(await advanceSetup(ORG, NOW)).toBe("waiting");
    expect((await loadSetup(ORG))!.status).toBe("running");
    expect(emails).toHaveLength(0);
    tw.fail = null;
    tw.compliant = false;
    expect(await advanceSetup(ORG, later(1))).toBe("needs_you");
    expect((await loadSetup(ORG))!.problem).toContain("Business name is missing");
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe("owner@enqor.site");
    // No brand is paid for with details that don't pass.
    expect(posts("BrandRegistrations")).toHaveLength(0);
  });

  it("after a refusal the client corrects the form, and only the registration is sent again", async () => {
    await advanceSetup(ORG, NOW);
    tw.brands[0].status = "FAILED";
    tw.brands[0].failure_reason = "EIN doesn't match";
    expect(await advanceSetup(ORG, later(2))).toBe("needs_you");
    expect((await loadSetup(ORG))!.problem).toContain("EIN doesn't match");
    await reopenForm(ORG);
    expect((await loadSetup(ORG))!.formOpen).toBe(true);
    await submitSetup(ORG, { ...form(), ein: "987654321" }, null);
    expect(await advanceSetup(ORG, later(3))).toBe("waiting");
    expect(posts("/IncomingPhoneNumbers.json")).toHaveLength(1);
    expect(posts("BrandRegistrations")).toHaveLength(2);
    expect(posts("EndUsers").some((c) => c.body.get("Attributes")!.includes("987654321"))).toBe(true);
  });

  it("'Try again' carries on from the step that stopped", async () => {
    tw.fail = (c) => (c.url.endsWith("/EndUsers") ? 400 : null);
    expect(await advanceSetup(ORG, NOW)).toBe("needs_you");
    tw.fail = null;
    await retrySetup(ORG);
    expect(await advanceSetup(ORG, later(1))).toBe("waiting");
    expect(posts("/IncomingPhoneNumbers.json")).toHaveLength(1);
  });

  it("buys nothing for a business that already connected a number", async () => {
    org().sms_number = "+15125550123";
    expect(await advanceSetup(ORG, NOW)).toBe("needs_you");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });
});

describe("what carriers are told", () => {
  it("registers the client's business, never ENQOR's", () => {
    const p = profileParts(form());
    expect(p.business).toMatchObject({ business_name: "Rivera Heating LLC", business_registration_number: "123456789", business_identity: "direct_customer" });
    expect(p.person).toMatchObject({ first_name: "Ana", phone_number: "+15125550177" });
  });
  it("stays inside Twilio's length limits, even with a long name", () => {
    const t = campaignText("A".repeat(80), "https://www.enqor.site/f/" + "k".repeat(32), { privacy: "https://www.enqor.site/privacy", terms: "https://www.enqor.site/sms-terms" });
    expect(t.Description.length).toBeLessThanOrEqual(4096);
    expect(t.MessageFlow.length).toBeLessThanOrEqual(2048);
    expect(t.MessageSamples.length).toBeLessThanOrEqual(5);
    for (const s of t.MessageSamples) expect(s.length).toBeGreaterThan(20);
    expect(t.MessageSamples.every((s) => s.includes("STOP") && s.length < 1024)).toBe(true);
  });
});

describe("what the client sees", () => {
  const f = (over: Partial<SetupFacts> = {}): SetupFacts => ({ paid: true, payLink: null, form: { carrier: "verizon" }, formOpen: false, step: "brand_wait", number: "+15125550199", call: false, callSeen: false, textingLive: false, ...over });
  it("pays, then gets the form, then sees progress", () => {
    expect(setupView(f({ paid: false })).screen).toBe("pay");
    expect(setupView(f({ form: null }))).toEqual({ screen: "form", correcting: false });
    expect(setupView(f({ formOpen: true }))).toEqual({ screen: "form", correcting: true });
    expect(setupView(f()).screen).toBe("progress");
  });
  it("shows forwarding only once there is a number, and until a call arrives", () => {
    const show = (o: Partial<SetupFacts>) => (setupView(f(o)) as { showForwarding: boolean }).showForwarding;
    expect(show({ number: null })).toBe(false);
    expect(show({})).toBe(true);
    expect(show({ callSeen: true })).toBe(false);
  });
  it("says there is a call to come when the phone account is in the client's name", () => {
    const second = (o: Partial<SetupFacts>) => (setupView(f(o)) as { lines: Array<{ detail: string }> }).lines[1].detail;
    expect(second({ number: null, call: true })).toMatch(/video call with us/);
    expect(second({ number: null })).toMatch(/don't need to do anything/);
  });
  it("says everything is on only when it is", () => {
    const done = (o: Partial<SetupFacts>) => (setupView(f(o)) as { allDone: boolean }).allDone;
    expect(done({ callSeen: true })).toBe(false);
    expect(done({ callSeen: true, textingLive: true, step: "done" })).toBe(true);
  });
});

describe("opening a client after the first payment", () => {
  const op = { id: "op-1", email: "owner@enqor.site" };
  beforeEach(() => {
    let n = 0;
    (db as unknown as { auth: unknown }).auth = { admin: { createUser: async ({ email }: { email: string }) => { const u = { id: `u-${++n}`, email }; db.rows("auth_users").push(u); return { data: { user: u }, error: null }; } } };
  });
  it("opens the account, adds the client, records the payment and emails the form, once", async () => {
    const c = company({ org_id: null, paid_since: null, stage: "call_booked" });
    let made = 0;
    const create = async () => { made++; return ORG; };
    await openClientSetup(CO, "2027-01-05", op, create);
    expect(c).toMatchObject({ org_id: ORG, paid_since: "2027-01-05", price: 299, stage: "pilot" });
    expect(db.rows("memberships")).toMatchObject([{ org_id: ORG, role: "admin", email: "ana@riverahvac.com" }]);
    expect(emails[0].text).toContain("/login?mode=link&email=ana%40riverahvac.com");
    await openClientSetup(CO, "2027-01-09", op, create);
    expect(made).toBe(1);
    expect(c.paid_since).toBe("2027-01-05");
    expect(db.rows("memberships")).toHaveLength(1);
  });
  it("needs the client's email first", async () => {
    company({ org_id: null, paid_since: null, email: null });
    await expect(openClientSetup(CO, "2027-01-05", op, async () => ORG)).rejects.toThrow(/email/);
  });
});

describe("the refund promise", () => {
  it("applies only after the month, with 10 calls and no reply", () => {
    expect(guaranteeVerdict(10, 0, true)).toBe("refund");
    expect(guaranteeVerdict(9, 0, true)).toBe("too_few");
    expect(guaranteeVerdict(10, 1, true)).toBe("no_refund");
    expect(guaranteeVerdict(10, 0, false)).toBe("running");
  });
  it("counts mobiles only, and STOP isn't a reply", async () => {
    const at = "2027-01-10T12:00:00Z";
    const call = (lead: string) => db.rows("calls").push(db.insertRow("calls", { org_id: ORG, lead_id: lead, missed: true, created_at: at }));
    const msg = (lead: string, o: Record<string, unknown>) => db.rows("messages").push(db.insertRow("messages", { org_id: ORG, lead_id: lead, channel: "sms", direction: "outbound", automated: true, status: "delivered", body: "Sorry we missed your call", created_at: at, ...o }));
    call("l1"); call("l1"); msg("l1", {});
    call("l2"); msg("l2", { status: "undelivered" });
    msg("l1", { direction: "inbound", automated: false, status: "received", body: "STOP" });
    expect(await checkGuarantee(ORG, "2027-01-05", "2027-03-01")).toMatchObject({ texted: 2, replied: 0, verdict: "too_few" });
    msg("l1", { direction: "inbound", automated: false, status: "received", body: "No heat, please call" });
    expect(await checkGuarantee(ORG, "2027-01-05", "2027-03-01")).toMatchObject({ replied: 1, verdict: "no_refund" });
  });
});
