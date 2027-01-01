/**
 * What the public pages promise, and what "Get started" does. The pages are rendered for real, so an old
 * price or a claim the product can't keep fails here before anyone reads it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
const emails: Array<{ to: string; replyTo?: string; subject: string; text: string }> = [];
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    emails.push(m);
    return { providerId: "E", status: "sent" };
  },
}));
let allowed = true;
vi.mock("@/lib/http/rate-limit", () => ({ withinRateLimit: async () => allowed }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "203.0.113.9" }) }));

import { requestCallAction } from "@/app/(marketing)/start-action";
import HomePage from "@/app/(marketing)/page";
import FeaturesPage from "@/app/(marketing)/features/page";
import PricingPage from "@/app/(marketing)/pricing/page";
import TrustPage from "@/app/(marketing)/trust/page";
import { CLIENT_HOLDS_PHONE_ACCOUNT, EVERY_PLAN, NOT_INCLUDED, OFFER, PLANS, STEPS, firstInvoice, planTag, yearlyPerMonth, yearlyTotal } from "@/lib/offer";
import { followUpEmail } from "@/lib/sales/daily";
import { DEFAULT_TEMPLATES } from "@/lib/sales/model";

const text = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const pages = {
  home: text(renderToStaticMarkup(createElement(HomePage))),
  pricing: text(renderToStaticMarkup(createElement(PricingPage))),
  features: text(renderToStaticMarkup(createElement(FeaturesPage))),
  trust: text(renderToStaticMarkup(createElement(TrustPage))),
};
const emailsText = DEFAULT_TEMPLATES.map((t) => `${t.subject}\n${t.body}`).join("\n");

describe("three plans, the same everywhere", () => {
  it("shows the agreed price and terms", () => {
    expect(OFFER).toMatchObject({ monthly: 299, extraLocation: 149, guaranteeDays: 30, guaranteeMinCalls: 10, replyWithinHours: 1 });
    for (const t of [pages.home, pages.pricing]) {
      expect(t).toContain("at least 10 calls from mobiles");
      expect(t).toContain("replies within one hour");
    }
    expect(PLANS.map((p) => [p.name, p.monthly, yearlyTotal(p), yearlyPerMonth(p), p.calls])).toEqual([["Starter", 199, 1990, 166, 75], ["Growth", 299, 2990, 249, 200], ["Pro", 499, 4990, 416, 400]]);
    for (const p of PLANS) expect(pages.pricing).toContain(`${p.name} $${p.monthly} a month`);
    for (const t of [pages.home, pages.features]) expect(t).toContain("From $199 a month");
    expect(pages.pricing).toContain("each extra location is $149 a month");
    expect(pages.pricing).toContain("no setup fee");
  });
  it("has no old price, free month, self-setup or Canada left", () => {
    for (const [name, t] of Object.entries({ ...pages, emails: emailsText })) {
      expect(t, name).not.toMatch(/\$(79|99|119|249)\b/);
      expect(t, name).not.toMatch(/free (month|pilot|trial)|30 (free )?days free|demo mode|connect your (own )?twilio|canad/i);
    }
  });
  it("lists every feature and limit of each plan, and what no plan does on the pricing page", () => {
    for (const p of PLANS) {
      expect(pages.pricing).toContain(`Up to ${p.calls} a month`);
      for (const [t, detail] of p.features) expect(pages.pricing).toContain(`${t} ${detail}`);
    }
    for (const [t] of EVERY_PLAN) expect(pages.pricing).toContain(t);
    for (const n of NOT_INCLUDED) expect(pages.pricing).toContain(n);
  });
  it("says so while the client has to join a call", () => {
    expect(STEPS.some((s) => /call with us/i.test(s.title))).toBe(CLIENT_HOLDS_PHONE_ACCOUNT);
    if (CLIENT_HOLDS_PHONE_ACCOUNT) for (const t of [pages.home, pages.pricing, emailsText]) expect(t).toMatch(/video call/);
  });
  it("never claims it answers calls or writes into other calendars", () => {
    for (const t of [pages.home, pages.features]) expect(t).not.toMatch(/AI (receptionist|answers)|we answer (every|your) calls?/i);
  });
});

describe("the approved first email", () => {
  it("reads exactly as approved, with the sender, the address gap and the opt-out", () => {
    const t = DEFAULT_TEMPLATES.find((x) => x.name === "First email")!;
    expect(t.subject).toBe("Daytime calls at {Company}");
    expect(t.body).toBe(`Hi {First name},

When your team is out on jobs during the day, who answers the phone at {Company}? If nobody can, the caller may try the next company.

I run ENQOR. When you miss a call from a mobile, it texts the caller within seconds in your company's name, and reminds your team until someone calls back. I set it up with you, you keep your number, and it's $299 a month with no setup fee.

Roughly how many calls do you miss in a busy week? If it's more than a few, I can show you ENQOR on a 15-minute video call. You can also see how it works here: https://www.enqor.site/#how

{Your name}
ENQOR
{Your mailing address}
This is a sales email. If you'd rather not hear from me, reply "no thanks" and I won't email again.`);
  });
});

describe("the approved follow-up", () => {
  it("reads the same on the Templates page and in the daily emails", () => {
    const t = DEFAULT_TEMPLATES.find((x) => x.name === "Follow-up")!;
    const daily = followUpEmail({ name: "{Company}", owner_name: null, city: null }, null, { your_name: "{Your name}", address: "{Your mailing address}", timezone: "America/New_York" });
    expect(t.subject).toBe(daily.subject);
    expect(t.body.replace("Hi {First name},", "Hi there,")).toBe(daily.body);
    expect(t.body).toContain("If at least 10 calls from mobiles are missed in your first 30 days of texting and none of those callers replies, I refund your first month.");
  });
});

describe("Get started", () => {
  const send = (over: Record<string, string> = {}) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: "Ana Rivera", company: "Rivera Heating", email: "Ana@riverahvac.com", phone: "(512) 555-0177", note: "10 missed a week", ...over })) fd.set(k, v);
    return requestCallAction({}, fd);
  };
  const companies = () => db.tables.sales_companies ?? [];
  beforeEach(() => {
    db = new FakeDb();
    emails.length = 0;
    allowed = true;
    process.env.OPS_ADMIN_EMAILS = "owner@enqor.test";
  });

  it("puts the company in the CRM and tells the owner, and opens no account", async () => {
    expect(await send()).toMatchObject({ ok: true });
    expect(companies()).toHaveLength(1);
    expect(companies()[0]).toMatchObject({ name: "Rivera Heating", email: "ana@riverahvac.com", source: "Website", stage: "replied" });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: "owner@enqor.test", replyTo: "ana@riverahvac.com" });
    expect(db.tables.organizations ?? []).toHaveLength(0);
  });
  it("keeps the plan they picked, so the first invoice is right", async () => {
    await send({ plan: "starter" });
    expect(companies()[0]).toMatchObject({ price: 199, tags: planTag(PLANS[0], false) });
    expect(firstInvoice(companies()[0] as never)).toEqual({ amount: 199, covers: "the first month" });
    expect(emails[0].text).toContain("Plan: Starter, $199 a month");
  });
  it("asks for the whole year when they pay yearly, unless their price was changed by hand", async () => {
    await send({ plan: "pro", billing: "yearly" });
    expect(companies()[0]).toMatchObject({ price: 416 });
    expect(firstInvoice(companies()[0] as never)).toEqual({ amount: 4990, covers: "the first year" });
    expect(firstInvoice({ ...(companies()[0] as { tags: string }), price: 350 })).toEqual({ amount: 350, covers: "the first month" });
    expect(emails[0].text).toContain("$4,990 a year");
  });
  it("ignores a plan that isn't sold", async () => {
    await send({ plan: "gold" });
    expect(companies()[0].tags ?? null).toBeNull();
    expect(firstInvoice({ price: null, tags: null })).toEqual({ amount: 299, covers: "the first month" });
  });
  it("adds a second request to the same company", async () => {
    await send();
    await send({ note: "again" });
    expect(companies()).toHaveLength(1);
  });
  it("says what to fix, and saves nothing", async () => {
    expect((await send({ email: "nope" })).problem).toMatch(/email/);
    expect((await send({ phone: "+251 91 123 4567" })).problem).toMatch(/US phone/);
    expect((await send({ company: "" })).problem).toMatch(/company/);
    expect(companies()).toHaveLength(0);
  });
  it("ignores robots and floods", async () => {
    expect(await send({ website_url: "http://spam.example" })).toMatchObject({ ok: true });
    allowed = false;
    expect((await send()).problem).toMatch(/try again in an hour/);
    expect(companies()).toHaveLength(0);
    expect(emails).toHaveLength(0);
  });
});
