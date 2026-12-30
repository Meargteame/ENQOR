/** Ad tracking: a number or a link per ad, and which ones bring booked jobs. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
/** Before the owner runs the migration, both tables answer like this. */
let missing = false;
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () =>
    new Proxy(db, {
      get(t, k) {
        if (k !== "from") return Reflect.get(t, k, t);
        return (table: string) => {
          if (!missing || !["tracking_numbers", "lead_origins"].includes(table)) return t.from(table);
          const gone = { data: null, error: { code: "PGRST205", message: "no such table" } };
          const q: unknown = new Proxy({}, { get: (_, m) => (m === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve(gone).then(ok) : () => q) });
          return q;
        };
      },
    }),
}));

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));

import { POST as enquiry } from "@/app/api/enquiries/route";
import { adNumbers, originOf } from "@/lib/ad-sources";
import { adRows, campaignFrom, taggedLink, type AdNumber } from "@/lib/ad-source-rules";
import { addAdNumber, removeAdNumber, updateAdNumber } from "@/lib/integrations/ad-numbers";
import { captureEnquiry, handleInboundSms, loadOrg, loadOrgByNumber, recordMissedCall } from "@/lib/workflows/engine";
import { returnCallPhone } from "@/lib/workflows/call-screening";

const MAIN = "+15125550199", AD = "+15125550181", SIGN = "+15125550182", CALLER = "+15125550142";
const org = () => loadOrg("org-1");
const origins = () => db.rows("lead_origins");
const add = async (phone = AD, name = "Google Ads", cost: unknown = "$1,500") => addAdNumber(await org(), { numberSid: null, phone, name, cost }, { email: null, setWebhooks: false });
const missed = async (to: string, from = CALLER, callSid = `CA${to}${from}`) => recordMissedCall(await org(), { from, to, callSid, dialStatus: "no-answer" } as Parameters<typeof recordMissedCall>[1]);

beforeEach(() => {
  missing = false;
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: MAIN, office_phone: "+15125550100", public_key: "pk_test_123" }),
    db.insertRow("organizations", { id: "org-2", name: "Other", timezone: "America/Chicago", sms_number: "+15125550300", public_key: "pk_2" }),
  );
  db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "owner", role: "owner", full_name: "Sam Rivera", phone: "+15125550001", email: "owner@rivera.test", on_call: true }));
});

describe("reading a link", () => {
  const name = (q: string) => campaignFrom(`https://rivera.test/ac?${q}`)?.name ?? null;
  it("names the ad", () => {
    expect(name("utm_source=google&utm_medium=cpc&utm_campaign=spring-tune-up")).toBe("Google Ads: spring tune up");
    expect(name("gclid=abc")).toBe("Google Ads");
    expect(name("utm_source=facebook&utm_campaign=heat")).toBe("Facebook / Instagram: heat");
    expect(name("utm_source=qr-code")).toBe("Qr Code");
    expect(name("utm_campaign=postcard")).toBe("Website link: postcard");
  });
  it("finds nothing on an ordinary or broken link", () => {
    expect(name("page=2")).toBeNull();
    for (const u of [null, "", "not a link"]) expect(campaignFrom(u)).toBeNull();
  });
  it("reads back the links it builds", () => {
    const link = taggedLink("https://www.enqor.site/f/pk", "google", " Spring Tune-Up! ");
    expect(link).toBe("https://www.enqor.site/f/pk?utm_source=google&utm_medium=cpc&utm_campaign=spring-tune-up");
    expect(campaignFrom(link)?.name).toBe("Google Ads: spring tune up");
    expect(taggedLink("https://www.enqor.site/f/pk", "yelp", "")).toBe("https://www.enqor.site/f/pk?utm_source=yelp");
  });
});

describe("the report", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  const num = (o: Partial<AdNumber>): AdNumber => ({ id: "n1", phone: AD, name: "Google Ads", monthly_cost: 900, created_at: "2026-01-01T00:00:00Z", ...o });
  it("adds up calls, leads, jobs and what a job cost", () => {
    const rows = adRows(
      [num({}), num({ id: "n2", phone: SIGN, name: "Yard signs", monthly_cost: null })],
      [{ lead_id: "a", number_id: "n1", name: "x" }, { lead_id: "b", number_id: "n1", name: "x" }, { lead_id: "c", number_id: null, name: "Yelp" }],
      [{ id: "a", status: "booked", value: 600 }, { id: "b", status: "new", value: 400 }, { id: "c", status: "new", value: 1 }, { id: "d", status: "booked", value: 99 }],
      [{ to_number: AD, missed: true }, { to_number: AD, missed: false }, { to_number: MAIN, missed: true }], 30, now);
    expect(rows.map((r) => [r.name, r.calls, r.leads, r.booked, r.value, r.perJob])).toEqual([
      ["Google Ads", 2, 2, 1, 600, 900], ["Yelp", null, 1, 0, 0, null], ["Yard signs", 0, 0, 0, 0, null],
    ]);
  });
  it("charges a new ad only for the days it has run", () => {
    expect(adRows([num({ created_at: "2026-12-18T12:00:00Z" })], [], [], [], 90, now)[0]!.cost).toBe(300);
  });
});

describe("numbers", () => {
  it("adds, edits and removes one, keeping its name on past leads", async () => {
    await add();
    expect(await adNumbers("org-1")).toMatchObject([{ phone: AD, name: "Google Ads", monthly_cost: 1500 }]);
    const { lead } = await missed(AD);
    const id = (await adNumbers("org-1"))![0]!.id;
    await updateAdNumber("org-1", id, { name: "Google Local", cost: "" });
    expect(await originOf("org-1", lead!.id)).toBe("Google Local");
    await removeAdNumber("org-1", id);
    expect(await adNumbers("org-1")).toEqual([]);
    expect(origins()[0]!.name).toBe("Google Local");
  });
  it("refuses the main number, another business's number, a repeat, no name and a bad cost", async () => {
    await add();
    await expect(add(MAIN)).rejects.toThrow(/main ENQOR number/);
    await expect(add("+15125550300")).rejects.toThrow(/another business/);
    await expect(add(AD)).rejects.toThrow();
    await expect(add(SIGN, " ")).rejects.toThrow(/name/);
    await expect(add(SIGN, "Signs", "lots")).rejects.toThrow(/number/);
    expect(db.rows("tracking_numbers")).toHaveLength(1);
  });
  it("another business can't change or remove it", async () => {
    await add();
    const id = (await adNumbers("org-1"))![0]!.id;
    await updateAdNumber("org-2", id, { name: "Mine now", cost: "" });
    await removeAdNumber("org-2", id);
    expect(await adNumbers("org-1")).toMatchObject([{ name: "Google Ads" }]);
  });
  it("calls and texts to it reach the right business", async () => {
    await add();
    expect((await loadOrgByNumber(AD))?.id).toBe("org-1");
    expect((await loadOrgByNumber(MAIN))?.id).toBe("org-1");
    expect(await loadOrgByNumber("+15125550999")).toBeNull();
  });
});

describe("which ad a lead came from", () => {
  it("a missed call, a text, and the first ad wins", async () => {
    await add();
    await add(SIGN, "Yard signs");
    const { lead } = await missed(AD);
    expect(await originOf("org-1", lead!.id)).toBe("Google Ads");
    await missed(SIGN, CALLER, "CAsecond");
    await missed(MAIN, CALLER, "CAthird");
    expect(await originOf("org-1", lead!.id)).toBe("Google Ads");
    await handleInboundSms(await org(), { from: "+15125550143", to: SIGN, body: "Saw your sign, need a quote", sid: "SM1" });
    const texter = db.rows("leads").find((l) => l.phone === "+15125550143")!;
    expect(await originOf("org-1", texter.id)).toBe("Yard signs");
  });
  it("nothing for the main number", async () => {
    await add();
    const { lead } = await missed(MAIN);
    expect(await originOf("org-1", lead!.id)).toBeNull();
  });
  it("someone whose call was answered and who is added by hand counts for the ad they rang", async () => {
    await add();
    const call = (from: string, daysAgo: number) => db.rows("calls").push(db.insertRow("calls", { org_id: "org-1", from_number: from, to_number: AD, missed: false, provider_call_sid: `CA${from}`, created_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() }));
    call(CALLER, 2);
    call("+15125550144", 45);
    const by = async (phone: string) => (await captureEnquiry(await org(), { phone, message: "Furnace", source: "manual" })).lead.id;
    expect(await originOf("org-1", await by(CALLER))).toBe("Google Ads");
    expect(await originOf("org-1", await by("+15125550144"))).toBeNull();
  });
  it("the enquiry form passes on the ad, even with a very long link", async () => {
    const post = (page_url: string, phone: string) => enquiry(new Request("https://www.enqor.site/api/enquiries", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "203.0.113.9" }, body: JSON.stringify({ key: "pk_test_123", name: "Dana Whitfield", phone, message: "No heat", page_url }) }));
    expect((await post("https://rivera.test/?utm_source=facebook&utm_campaign=heat", "(512) 555-0151")).status).toBe(200);
    expect((await post(`https://rivera.test/?gclid=${"x".repeat(9000)}`, "(512) 555-0152")).status).toBe(200);
    expect(origins().map((o) => o.name)).toEqual(["Facebook / Instagram: heat", "Google Ads"]);
  });
});

describe("a business that forwards its own number", () => {
  it("rings the mobile for a new caller on an ad number, not on the main one", async () => {
    await add();
    db.rows("organizations")[0]!.settings = { calls: { mode: "forwarded", callbackRing: true } };
    const ring = async (To: string) => returnCallPhone(await org(), { From: CALLER, To, CallSid: `CA${To}` });
    expect(await ring(AD)).toBe("+15125550001");
    expect(await ring(MAIN)).toBeNull();
  });
});

describe("before the migration", () => {
  it("calls, texts and enquiries work as before", async () => {
    missing = true;
    expect(await adNumbers("org-1")).toBeNull();
    expect(await loadOrgByNumber("+15125550999")).toBeNull();
    const { lead } = await missed(MAIN);
    expect(lead).toBeTruthy();
    expect(await originOf("org-1", lead!.id)).toBeNull();
    await expect(add()).rejects.toThrow(/switched on/);
    expect(db.rows("alerts").concat(db.rows("error_events"))).toEqual([]);
  });
});
