/**
 * Leads from other sites, read from their emails. The sites publish no samples, so these layouts are
 * made up to cover the shapes such emails take: tables, label over value, a bare contact block, plain text.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));

import { POST } from "@/app/api/email/inbound/route";
import { htmlToText, readLeadMail, replyLink, siteOf } from "@/lib/lead-mail-rules";
import { dismissMail, mailboxAddress, mailboxFor, mailboxOf, makeLead, recentMails, setTextBack } from "@/lib/workflows/lead-mail";
import { loadOrg } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";

const ANGI = "Angi Leads <newlead@angi.com>";
const angiHtml = `<html><head><style>.x{color:red}</style><title>t</title></head><body><h2>You have a new lead!</h2>
<table><tr><td>Customer Information</td></tr><tr><td>Dana Whitfield</td></tr><tr><td><a href="tel:6145550172">(614) 555-0172</a></td></tr><tr><td>dana@example.com</td></tr><tr><td>418 Oak St, Columbus, OH 43215</td></tr></table>
<p>Service: Furnace repair</p><p>Comments:</p><p>Furnace won&#39;t start &amp; we have <b>no heat</b>.</p>
<a href="https://pro.angi.com/leads/123?x=1&amp;y=2">View lead</a>
<p>Questions? Call 1-877-800-3177</p><p>You are receiving this because you use Angi. <a href="https://angi.com/u">Unsubscribe</a></p><p>130 E Washington St, Indianapolis, IN 46204</p></body></html>`;

describe("telling the site", () => {
  it("goes by the sender's real domain", () => {
    expect(siteOf(ANGI, "")).toBe("angi");
    expect(siteOf("HomeAdvisor <x@mail.homeadvisor.com>", "")).toBe("angi");
    expect(siteOf("Yelp <r+abc@messaging.yelp.com>", "")).toBe("yelp");
    expect(siteOf("Yelp <x@yelp.com.evil.example>", "")).toBeNull();
    expect(siteOf("Yelp <x@notyelp.com>", "")).toBeNull();
    expect(siteOf("Google <a@google.com>", "New lead from Local Services Ads")).toBe("google_lsa");
    expect(siteOf("Google <a@google.com>", "Security alert")).toBeNull();
  });
});

describe("reading", () => {
  it("a contact block in a table", () => {
    const r = readLeadMail({ from: ANGI, subject: "You have a new lead!", text: "View this email in your browser", html: angiHtml });
    expect(r).toMatchObject({ site: "angi", kind: "lead", name: "Dana Whitfield", phone: "+16145550172", email: "dana@example.com", address: "418 Oak St, Columbus, OH 43215", link: "https://pro.angi.com/leads/123?x=1&y=2" });
    expect(r.message).toBe("Service: Furnace repair\nFurnace won't start & we have no heat.");
  });
  it("labels beside or above the answers", () => {
    const beside = readLeadMail({ from: "Thumbtack <a@thumbtack.com>", subject: "New lead: Marcus wants a quote", text: "Name: Marcus Bell\nPhone number: 614.555.0171\nZip code: 43215\nProject details: AC tune-up\nand a filter change\n\nReply now" });
    expect(beside).toMatchObject({ kind: "lead", name: "Marcus Bell", phone: "+16145550171", address: "43215", message: "AC tune-up\nand a filter change" });
    const above = readLeadMail({ from: "x@google.com", subject: "New message lead from Local Services", text: "Customer name\nPriya Shah\nPhone\n+1 614-555-0174\nJob type\nHeat pump install\nLocation\nDublin, OH\nMessage\nHow soon can you come?" });
    expect(above).toMatchObject({ site: "google_lsa", kind: "lead", name: "Priya Shah", phone: "+16145550174", address: "Dublin, OH", message: "Service: Heat pump install\nHow soon can you come?" });
  });
  it("an email with no contact details is still a lead, with a link to answer", () => {
    const r = readLeadMail({ from: "Yelp <x@messaging.yelp.com>", subject: "New quote request from Lena O.", html: '<p>Lena O. needs help with AC repair near 43201.</p><a href="https://biz.yelp.com/m/1">Reply now</a><a href="https://evil.example/reply">Reply</a>' });
    expect(r).toMatchObject({ kind: "lead", name: "Lena O.", phone: null, email: null, link: "https://biz.yelp.com/m/1" });
    expect(r.message).toContain("AC repair near 43201");
  });
  it("never takes the site's or the business's own number, or the site's email, for the customer's", () => {
    const r = readLeadMail({ from: ANGI, subject: "New lead", text: "Name: Dana\nPhone: (614) 555-0100\nEmail: x@mail.angi.com\nCall us\n(877) 800-3177" }, (p) => p === "+16145550100");
    expect(r).toMatchObject({ phone: null, email: null });
    expect(readLeadMail({ from: ANGI, subject: "New lead", text: "(614) 555-0171\n(614) 555-0172" }).phone).toBeNull();
  });
  it("sets aside what isn't a lead", () => {
    for (const subject of ["Your weekly summary", "Payment receipt", "You have a new review", "Tips to get more jobs", "Your invoice for new leads"])
      expect(readLeadMail({ from: ANGI, subject, text: "Hello\nPhone\nsee below" }).kind, subject).toBe("aside");
    expect(readLeadMail({ from: "Bob <bob@example.com>", subject: "Lunch?", text: "Call me\n(614) 555-0171" }).kind).toBe("aside");
  });
  it("another sender counts only with a labelled contact", () => {
    expect(readLeadMail({ from: "form@rivera.test", subject: "Website form", text: "Name: Dana Whitfield\nPhone: 614-555-0172\nMessage: No heat" })).toMatchObject({ site: null, kind: "lead", phone: "+16145550172" });
  });
  it("opens an email someone forwarded by hand", () => {
    const text = `FYI\n\n---------- Forwarded message ---------\nFrom: Angi Leads <newlead@angi.com>\nDate: Mon, Dec 28, 2026\nSubject: You have a new lead\nTo: <sam@rivera.test>\n\nName: Dana Whitfield\nPhone: (614) 555-0172`;
    expect(readLeadMail({ from: "Sam <sam@rivera.test>", subject: "Fwd: You have a new lead", text })).toMatchObject({ site: "angi", kind: "lead", name: "Dana Whitfield", phone: "+16145550172", subject: "You have a new lead" });
  });
  it("finds Gmail's forwarding code", () => {
    const m = { from: "Gmail Team <forwarding-noreply@google.com>", subject: "(#123456789) Gmail Forwarding Confirmation - Receive Mail from sam@gmail.com", text: "sam@gmail.com has requested to forward mail.\nConfirmation code: 123456789" };
    expect(readLeadMail(m)).toMatchObject({ kind: "confirm", code: "123456789" });
    expect(readLeadMail({ ...m, from: "x <forwarding-noreply@google.com.evil.example>" }).kind).toBe("aside");
  });
  it("survives junk without hanging", () => {
    const t = Date.now();
    for (const s of ["", "<", "<a href='".repeat(20_000), "&#99999999;".repeat(1000), "Name".repeat(20_000), "1 ".repeat(40_000), "From: ".repeat(10_000), "(614) ".repeat(20_000), "<!--".repeat(20_000), "<style>".repeat(20_000)]) {
      readLeadMail({ from: ANGI, subject: "New lead", html: s, text: s });
      htmlToText(s);
    }
    expect(Date.now() - t).toBeLessThan(5000);
    expect(replyLink("yelp", '<a href="http://yelp.com/x">Reply</a><a href="https://yelp.com@evil.example/">Reply</a>', "")).toBeNull();
  });
});

describe("from the email to the lead", () => {
  let to = "";
  const send = async (body: Record<string, unknown>, q = "") => {
    const res = await POST(new Request(`https://x.test/api/email/inbound?token=s3cret${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: res.status === 200 ? await res.json() : null };
  };
  const angi = (id = "m1") => ({ from: ANGI, to: "sam@gmail.com", received_for: [to], subject: "You have a new lead!", text: "", html: angiHtml, message_id: id });
  const drain = async () => { for (let i = 0; i < 10 && (await runDueJobs(50)).processed; i++); };
  const customerTexts = () => db.rows("messages").filter((m) => m.audience === "customer" && m.direction === "outbound" && m.channel === "sms");

  beforeEach(async () => {
    vi.stubEnv("INBOUND_EMAIL_SECRET", "s3cret");
    vi.stubEnv("INBOUND_EMAIL_DOMAIN", "in.enqor.test");
    db = new FakeDb();
    db.rows("organizations").push(
      db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", timezone: "America/New_York", sms_number: "+16145550199", office_phone: "+16145550100", public_key: "pk_test_123", settings: { texting: { live: true } } }),
      db.insertRow("organizations", { id: "org-2", name: "Other", public_key: "pk_other_123" }),
    );
    db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam Rivera", phone: "+16145550001", email: "owner@rivera.test" }));
    to = mailboxAddress((await mailboxOf("org-1"))!)!;
  });

  it("makes one lead, alerts the team, and texts nobody without permission", async () => {
    expect(to).toMatch(/^leads-[a-z0-9]{12}@in\.enqor\.test$/);
    const r = await send(angi());
    expect(r.body).toMatchObject({ ok: true, outcome: "lead", duplicate: false });
    expect(db.rows("leads")).toMatchObject([{ org_id: "org-1", source: "angi", name: "Dana Whitfield", phone: "+16145550172", urgency: "emergency", sms_consent: false }]);
    expect((await send(angi())).body).toMatchObject({ duplicate: true });
    expect(db.rows("leads")).toHaveLength(1);
    await drain();
    expect(customerTexts()).toHaveLength(0);
    expect(db.rows("messages").some((m) => m.audience === "staff")).toBe(true);
  });

  it("texts the customer once the business has turned it on", async () => {
    await setTextBack("org-1", true);
    await send(angi());
    expect(db.rows("leads")[0]).toMatchObject({ sms_consent: true, consent_source: "lead_site:angi" });
    await drain();
    expect(customerTexts()[0]).toMatchObject({ to_addr: "+16145550172" });
  });

  it("adds a later message to the same customer's lead, but not when two share the name", async () => {
    const yelp = (id: string, subject: string, text: string) => ({ from: "Yelp <x@messaging.yelp.com>", received_for: to, subject, text, message_id: id });
    await send(yelp("a", "New quote request from Lena O.", "Lena O. needs AC repair"));
    expect((await send(yelp("b", "New message from Lena O.", "Message:\nCan you come Tuesday?"))).body.outcome).toBe("reply");
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("messages").find((m) => m.direction === "inbound")).toMatchObject({ body: "Can you come Tuesday?", from_addr: "Yelp" });
    await send(yelp("c", "New quote request from Lena O.", "Lena O. needs a furnace"));
    expect(db.rows("leads")).toHaveLength(2);
    expect((await send(yelp("d", "New message from Lena O.", "Message:\nHello?"))).body.outcome).toBe("lead");
  });

  it("keeps an unclear email for a person, who can add it or remove it", async () => {
    await send({ from: ANGI, received_for: to, subject: "Something about a home", text: "Dana Whitfield\nno heat", message_id: "u1" });
    await send({ from: ANGI, received_for: to, subject: "Your weekly summary", text: "3 leads", message_id: "u2" });
    expect(db.rows("leads")).toHaveLength(0);
    const mails = await recentMails("org-1");
    expect(mails.map((m) => m.outcome)).toEqual(["aside", "aside"]);
    const id = mails.find((m) => m.provider_id === "u1")!.id;
    await expect(makeLead(await loadOrg("org-2"), id)).rejects.toThrow();
    const lead = await makeLead(await loadOrg("org-1"), id);
    expect(lead).toMatchObject({ org_id: "org-1", source: "angi" });
    expect(lead.message).toContain("no heat");
    expect((await makeLead(await loadOrg("org-1"), id)).id).toBe(lead.id);
    await dismissMail("org-1", id); // already a lead: stays
    await dismissMail("org-1", mails.find((m) => m.provider_id === "u2")!.id);
    expect(db.rows("lead_mails").map((m) => m.provider_id)).toEqual(["u1"]);
  });

  it("finishes an email whose first try broke half way", async () => {
    db.rows("lead_mails").push(db.insertRow("lead_mails", { org_id: "org-1", provider_id: "m1", sender: ANGI, subject: "x", body: "" }));
    expect((await send(angi())).body).toMatchObject({ outcome: "lead", duplicate: false });
  });

  it("fetches the email from Resend, and asks for a resend when that fails", async () => {
    vi.stubEnv("RESEND_INBOUND_API_KEY", "re_test");
    const hook = { type: "email.received", data: { email_id: "e1", from: ANGI, to: ["sam@gmail.com"], subject: "You have a new lead!" } };
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("no", { status: 500 }));
    await expect(send(hook)).rejects.toThrow(/Resend answered 500/);
    fetched.mockResolvedValueOnce(Response.json({ ...angi(), id: "e1" }));
    expect((await send(hook)).body.outcome).toBe("lead");
    expect(String(fetched.mock.calls[1]![0])).toBe("https://api.resend.com/emails/receiving/e1?html_format=cid");
    fetched.mockRestore();
    expect((await send({ type: "email.delivered", data: { email_id: "e1" } })).status).toBe(400);
  });

  it("refuses a wrong token, ignores unknown addresses, and still takes customers' replies by key", async () => {
    expect((await POST(new Request("https://x.test/api/email/inbound?token=nope", { method: "POST", body: "{}" }))).status).toBe(403);
    expect((await send({ ...angi(), received_for: "leads-aaaaaaaaaaaa@in.enqor.test" })).body).toEqual({ ok: true, ignored: "unknown address" });
    expect(await mailboxFor(["leads-'; drop--@x"])).toBeNull();
    expect((await send({ from: "Dana <dana@example.com>", to: "x@y.test", subject: "Hi", text: "No heat here", message_id: "r1" }, "&key=pk_test_123")).body.ok).toBe(true);
    expect(db.rows("leads")).toMatchObject([{ source: "email", email: "dana@example.com" }]);
  });
});
