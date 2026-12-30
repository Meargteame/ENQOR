/** The inbox list. Who counts as waiting is decided in SQL and tested in supabase/tests/rls_test.sql. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => ({ from: (t: string) => db.from(t), rpc }) }));

import { inboxThreads, inboxWaiting } from "@/lib/inbox";
import { previewOf, shortAge, type InboxItem } from "@/lib/inbox-rules";
import { permsFor } from "@/lib/permissions";
import { buildTimeline, openingMessage } from "@/app/(app)/leads/_lib/timeline";

const owner = permsFor("owner", {});
const limited = { ...owner, allLeads: false };
const msg = (at: string, text: string, inbound = true, automated = false): InboxItem => ({ at, kind: "message", inbound, automated, text });
const ev = (at: string, type: string, text: string | null = null): InboxItem => ({ at, kind: "event", type, text });

beforeEach(() => {
  db = new FakeDb();
  rpc.mockReset();
});

describe("the line under a name", () => {
  it("shows what the customer said while they wait, not our automatic reply", () => {
    const items = [msg("1", "AC is out"), msg("2", "Thanks for contacting us", false, true)];
    expect(previewOf(items, true)).toBe("AC is out");
    expect(previewOf(items, false)).toBe("Automatic: Thanks for contacting us");
    expect(previewOf([...items, msg("3", "On our way\n today", false)], false)).toBe("You: On our way today");
  });
  it("names calls, voicemails and forms", () => {
    expect(previewOf([ev("1", "created"), ev("2", "missed_call"), msg("3", "Sorry we missed you", false, true)], true)).toBe("Missed call");
    expect(previewOf([ev("1", "missed_call"), ev("2", "voicemail", "No heat")], true)).toBe("Voicemail: No heat");
    expect(previewOf([ev("1", "voicemail")], true)).toBe("Left a voicemail");
    expect(previewOf([ev("1", "created", "Need a quote")], true)).toBe("Need a quote");
    expect(previewOf([], true)).toBe("New enquiry");
  });
  it("keeps ages short", () => {
    expect([10_000, 12 * 60_000, 3 * 3_600_000, 47 * 3_600_000, 72 * 3_600_000].map(shortAge)).toEqual(["now", "12m", "3h", "47h", "3d"]);
  });
});

describe("loading", () => {
  it("keeps the database's order, and leaves out a lead that isn't this business's", async () => {
    db.rows("leads").push(db.insertRow("leads", { id: "a", org_id: "o", name: "Ann" }), db.insertRow("leads", { id: "b", org_id: "o", name: "Bo" }), db.insertRow("leads", { id: "x", org_id: "other" }));
    db.rows("messages").push(db.insertRow("messages", { org_id: "o", lead_id: "b", direction: "inbound", body: "hello?" }));
    rpc.mockResolvedValue({ data: ["b", "x", "a"].map((lead_id) => ({ lead_id, last_at: "t", waiting_since: "t" })), error: null });
    const list = await inboxThreads("o", owner, "me", true);
    expect(list.map((t) => [t.lead.id, t.preview])).toEqual([["b", "hello?"], ["a", "New enquiry"]]);
  });
  it("asks only for their own and unassigned leads when that's all they may see", async () => {
    rpc.mockResolvedValue({ data: 3, error: null });
    expect(await inboxWaiting("o", limited, "me")).toBe(3);
    await inboxWaiting("o", owner, "me");
    expect(rpc.mock.calls.map((c) => c[1].p_user)).toEqual(["me", null]);
  });
  it("hides the menu item until the migration has run", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    expect(await inboxWaiting("o", owner, "me")).toBeNull();
  });
});

it("puts a customer's photo inside their text and a teammate's on its own", () => {
  const m = (over: object) => ({ created_at: "2", audience: "customer", direction: "inbound", channel: "sms", body: "(sent a photo)", status: "received", automated: false, subject: null, to_addr: "+1", provider_id: "S1", ...over });
  const photo = (sid: string, at: string) => ({ type: "photos", created_at: at, actor_user_id: "u", data: { sid, media: [{ url: "secret", type: "image/png" }] } });
  const items = buildTimeline([photo("S1", "3"), photo("S2", "4"), { type: "staff_notified", created_at: "1", actor_user_id: null, data: null }], [m({}), m({ audience: "staff", provider_id: "S2", created_at: "3" })], [{ user_id: "u", full_name: "Jordan", email: null, phone: "+1" }]);
  expect(items).toEqual([
    expect.objectContaining({ kind: "message", body: "", photos: { sid: "S1", kinds: ["image"] } }),
    expect.objectContaining({ kind: "staff", who: "Jordan" }),
    expect.objectContaining({ kind: "event", type: "photos", who: "Jordan", photos: { sid: "S2", kinds: ["image"] } }),
  ]);
});

it("shows a first text once, and keeps a form message that isn't in the thread", () => {
  const text = (body: string, direction = "inbound") => ({ at: "1", kind: "message" as const, direction, channel: "sms", body, photos: undefined, status: "received", automated: false, subject: null });
  expect(openingMessage("No heat ", [text("No heat")])).toBeNull();
  expect(openingMessage("No heat", [text("No heat", "outbound")])).toBe("No heat");
  expect(openingMessage("No heat", [])).toBe("No heat");
  expect(openingMessage(null, [])).toBeNull();
});
