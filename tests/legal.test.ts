import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { LEGAL_DOCS, PLACEHOLDERS, PRIVACY, REFUNDS, SMS_TERMS, TERMS, type LegalDoc } from "@/app/(marketing)/legal/content";
import { middleware } from "@/middleware";

const text = (doc: LegalDoc) =>
  [doc.intro, ...doc.sections.flatMap((s) => [s.h, ...s.blocks.flatMap((b) => ("p" in b ? [b.p] : b.ul))])].join("\n");

describe("legal pages: wording carriers and customers rely on", () => {
  it("privacy policy says mobile numbers and opt-in data are never shared or sold for marketing", () => {
    const t = text(PRIVACY);
    expect(t).toMatch(/Mobile numbers and text-message opt-in data and consent are not shared with, sold to, or rented to third parties or affiliates for their marketing/);
  });

  it("privacy policy says calls are not recorded and names the providers", () => {
    const t = text(PRIVACY);
    expect(t).toMatch(/We do not record calls/);
    for (const provider of ["Supabase", "Vercel", "Twilio"]) expect(t).toContain(provider);
  });

  it("SMS terms carry every item carriers check for", () => {
    const t = text(SMS_TERMS);
    expect(t).toMatch(/ENQOR, on behalf of the HVAC business/);
    expect(t).toMatch(/missed-call follow-up/i);
    expect(t).toMatch(/Replies to your enquiry/);
    expect(t).toMatch(/Message frequency varies/);
    expect(t).toMatch(/Msg & data rates may apply/);
    expect(t).toMatch(/Reply STOP at any time to opt out/);
    expect(t).toMatch(/Reply HELP for help/);
    expect(t).toContain(PLACEHOLDERS.supportEmail);
    expect(t).toMatch(/not shared with or sold to third parties or affiliates for marketing/);
  });

  it("SMS terms say there is no marketing and that agreeing is not a condition of purchase", () => {
    const t = text(SMS_TERMS);
    expect(t).toMatch(/only if you agreed to marketing texts from it\. Reply STOP to end them/);
    expect(t).toMatch(/Otherwise we do not send marketing or promotional texts/);
    expect(t).toMatch(/not a condition of buying anything/);
  });

  it("terms put texting-law responsibility on the business and keep the emergency warning", () => {
    const t = text(TERMS);
    expect(t).toMatch(/honour opt-outs/);
    expect(t).toMatch(/not use ENQOR for marketing blasts/);
    expect(t).toMatch(/own customers who agreed to them in writing/);
    expect(t).toMatch(/only way to take emergency calls/);
  });

  it("the refund policy states the owner's terms and nothing they haven't decided", () => {
    const t = text(REFUNDS);
    expect(t).toMatch(/At least 10 calls from mobile phones were missed in your first 30 days of texting/);
    expect(t).toMatch(/None of those missed callers replied/);
    expect(t).toMatch(/close your account at any time/);
    expect(t).toMatch(/keep ENQOR until the end of the month you have paid for/);
    expect(t).not.toMatch(/notice period|business days|pro.?rat|carriers? refuse/i);
  });

  it("the terms give the current price and link the refund policy", () => {
    const t = text(TERMS);
    expect(t).toMatch(/Starter is \$199, Growth is \$299 and Pro is \$499\. On Growth and Pro, each extra location is \$149 a month/);
    expect(TERMS.sections.flatMap((s) => s.blocks).some((b) => "link" in b && b.link?.href === "/refunds")).toBe(true);
  });

  it("every page has unique section ids, an intro, and the shared placeholders only", () => {
    const known = new Set(Object.values(PLACEHOLDERS));
    for (const doc of LEGAL_DOCS) {
      const ids = doc.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(doc.intro.length).toBeGreaterThan(40);
      const found = text(doc).match(/\[[A-Z ]+\]/g) ?? [];
      for (const ph of found) expect(known.has(ph as never)).toBe(true);
    }
  });
});

describe("legal pages are public, even before the app is connected to Supabase", () => {
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });
  afterEach(() => {
    if (saved.url) process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url;
    if (saved.key) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = saved.key;
  });

  it.each(["/privacy", "/terms", "/sms-terms", "/refunds"])("%s is served, not redirected to the home page (landing-only mode)", async (path) => {
    const res = await middleware(new NextRequest(`https://enqor.test${path}`));
    expect(res.headers.get("location")).toBeNull();
  });

  it("still redirects private app routes to the home page in landing-only mode", async () => {
    const res = await middleware(new NextRequest("https://enqor.test/leads"));
    expect(res.headers.get("location")).toBe("https://enqor.test/");
  });
});
