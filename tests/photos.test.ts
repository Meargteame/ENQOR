/** Photos by text: where they end up, who can open them, and that they never get in the way of the text itself. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
let failPhotos = 0;
let allowed = true;
const SID = "AC" + "a".repeat(32);
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () =>
    new Proxy(db, {
      get(t, k) {
        if (k !== "from") return Reflect.get(t, k).bind?.(t) ?? Reflect.get(t, k);
        return (table: string) => {
          const q = t.from(table) as unknown as { insert: (r: { type?: string }) => unknown };
          const insert = q.insert.bind(q);
          q.insert = (r) => (table === "lead_events" && r.type === "photos" && failPhotos-- > 0 ? Promise.resolve({ data: null, error: { message: "down" } }) : insert(r));
          return q;
        };
      },
    }),
}));
vi.mock("@/lib/auth", () => ({
  requireLead: async (id: string) => {
    const lead = db.rows("leads").find((l) => l.id === id);
    if (!allowed || !lead) throw new Error("Lead not found");
    return { lead, org: { id: "org-1" } };
  },
}));
vi.mock("@/lib/integrations/twilio-account", async (o) => ({ ...(await o<object>()), twilioAccountFor: async () => ({ sid: SID, token: "secret", own: true }) }));

import { handleInboundSms, loadOrg } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { mediaFrom, mediaHeaders, mediaKind, mediaPlaceholder, safeMediaUrl, type Media } from "@/lib/workflows/photos";
import { GET } from "@/app/(app)/leads/[id]/media/[sid]/[n]/route";

const hex = (c: string) => c.repeat(32);
const url = (acc = SID, me = "1") => `https://api.twilio.com/2010-04-01/Accounts/${acc}/Messages/MM${hex("b")}/Media/ME${hex(me)}`;
const jpg = (me = "1"): Media => ({ url: url(SID, me), type: "image/jpeg" });
const ME = "+16145550142";
let n = 0;
const text = async (body: string, media: Media[] = [], over: { from?: string; sid?: string } = {}) =>
  handleInboundSms(await loadOrg("org-1"), { from: over.from ?? ME, to: "+16145550199", body, sid: over.sid ?? `MM${++n}`, media });
const photos = () => db.rows("lead_events").filter((e) => e.type === "photos");
const open = (lead: string, sid: string, i = "0") => GET(new Request("https://x.test"), { params: Promise.resolve({ id: lead, sid, n: i }) });

beforeEach(() => {
  failPhotos = 0;
  allowed = true;
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera", sms_number: "+16145550199", settings: { texting: { live: true } } }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: "org-1", user_id: "u-tech", role: "owner", full_name: "Jordan", phone: "+16145550002", email: "j@x.test" }));
});
afterEach(() => vi.unstubAllGlobals());

describe("a customer texts a photo", () => {
  it("makes a lead from a photo with no words, and tells the team", async () => {
    await text("", [jpg()], { sid: "MMx" });
    const [lead] = db.rows("leads");
    expect(lead).toMatchObject({ phone: ME, message: "(sent a photo)" });
    expect(photos()).toEqual([expect.objectContaining({ lead_id: lead.id, actor: "customer", data: { sid: "MMx", media: [jpg()] } })]);
    for (let i = 0; i < 4 && (await runDueJobs(50)).processed; i++);
    expect(db.rows("messages").some((m) => m.audience === "staff")).toBe(true);
  });

  it("adds photos to the open lead, keeps the words as written, and ignores Twilio's retry", async () => {
    await text("AC is leaking");
    await text("this is the label", [jpg("1"), jpg("2")], { sid: "MMx" });
    await text("this is the label", [jpg("1"), jpg("2")], { sid: "MMx" });
    expect(db.rows("leads")).toHaveLength(1);
    expect(photos()).toHaveLength(1);
    expect(photos()[0].data.media).toHaveLength(2);
    expect(db.rows("messages").find((m) => m.provider_id === "MMx")?.body).toBe("this is the label");
  });

  it("still honours STOP, and a photo changes nothing about a normal text", async () => {
    await text("AC is leaking");
    await text("STOP", [jpg()]);
    expect(db.rows("opt_outs")).toHaveLength(1);
    expect(db.rows("leads")[0].automation).toBe("stopped");
  });

  it("tries saving twice, and a failure never costs the customer their answer", async () => {
    failPhotos = 1;
    await text("AC is leaking", [jpg()]);
    expect(photos()).toHaveLength(1);
    failPhotos = 2;
    const { reply } = await text("I smell gas", [jpg()], { from: "+16145550177" });
    expect(reply).toMatch(/leave the home now/);
    expect(photos()).toHaveLength(1);
  });

  it("keeps the address question open when a photo arrives instead", async () => {
    db.rows("organizations")[0].settings = { texting: { live: true }, intake: { enabled: true } };
    const first = await text("AC is leaking");
    expect(first.reply).toMatch(/What address/);
    expect((await text("", [jpg()])).reply).toBeNull();
    expect((await text("12 Oak Street")).reply).toMatch(/What name/);
    expect(db.rows("leads")[0].address).toMatch(/12 Oak Street/);
  });
});

it("puts a teammate's photo on the lead they were alerted about, as theirs", async () => {
  await text("AC is leaking");
  for (let i = 0; i < 4 && (await runDueJobs(50)).processed; i++);
  await text("", [jpg()], { from: "+16145550002" });
  expect(db.rows("leads")).toHaveLength(1);
  expect(photos()[0]).toMatchObject({ actor: "user", actor_user_id: "u-tech", lead_id: db.rows("leads")[0].id });
});

describe("opening a photo", () => {
  const lead = () => db.rows("leads")[0].id as string;
  it("fetches it with the business's Twilio account for someone who may see the lead", async () => {
    await text("hi", [jpg()], { sid: "MMx" });
    const fetched = vi.fn(async () => new Response("bytes"));
    vi.stubGlobal("fetch", fetched);
    const res = await open(lead(), "MMx");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(fetched.mock.calls[0]).toEqual([url(), expect.objectContaining({ headers: { authorization: expect.stringMatching(/^Basic /) } })]);
  });

  it("says not found to anyone else, and for files that aren't there or aren't this business's", async () => {
    await text("hi", [jpg(), { url: url("AC" + hex("c")), type: "image/jpeg" }, { url: "demo", type: "image/jpeg" }], { sid: "MMx" });
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    vi.stubEnv("SMS_PROVIDER", "twilio");
    for (const i of ["1", "2", "3", "-1", "0x0"]) expect((await open(lead(), "MMx", i)).status, i).toBe(404);
    expect((await open(lead(), "other")).status).toBe(404);
    allowed = false;
    expect((await open(lead(), "MMx")).status).toBe(404);
    expect(fetched).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("explains when Twilio can't give it", async () => {
    await text("hi", [jpg()], { sid: "MMx" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect((await open(lead(), "MMx")).status).toBe(502);
  });

  it("never lets a file run as a page", () => {
    for (const t of ["text/html", "image/svg+xml", "application/pdf", ""]) {
      expect(mediaHeaders(t)).toMatchObject({ "content-type": "application/octet-stream", "content-disposition": expect.stringMatching(/^attachment/) });
      expect(mediaKind(t)).toBe("file");
    }
    expect([mediaKind("image/png"), mediaKind("video/mp4")]).toEqual(["image", "video"]);
  });
});

it("reads the files off Twilio's webhook and accepts only Twilio addresses", () => {
  expect(mediaFrom({ Body: "hi" })).toEqual([]);
  expect(mediaFrom({ NumMedia: "2", MediaUrl0: url(), MediaContentType0: "image/JPEG; x=1", MediaUrl1: "https://evil.test/a.jpg", MediaContentType1: "image/jpeg" })).toEqual([jpg()]);
  for (const bad of ["http://api.twilio.com/x", url().replace("api.twilio.com", "api.twilio.com.evil.test"), url() + "/../../x", "demo", undefined]) expect(safeMediaUrl(bad), String(bad)).toBeNull();
  expect([mediaPlaceholder([jpg()]), mediaPlaceholder([jpg(), jpg()]), mediaPlaceholder([{ url: "", type: "video/mp4" }])]).toEqual(["(sent a photo)", "(sent photos)", "(sent a video)"]);
});
