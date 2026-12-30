/** Phone alerts: who gets them, what they say, and that trouble with them never holds up texts and emails. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
let signedIn = "u-owner";
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn(async () => ({ statusCode: 201 })) } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "Mozilla/5.0 (Linux; Android 15) Mobile" }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ requireMember: async () => ({ user: { id: signedIn }, org: { id: "org-1", name: "Rivera Heating & Air" } }) }));
vi.mock("@/lib/integrations/sms", async (original) => {
  const actual = await original<typeof import("@/lib/integrations/sms")>();
  return { ...actual, sendSms: vi.fn(actual.sendSms) };
});

import webpush from "web-push";
import { sendSms, ProviderError } from "@/lib/integrations/sms";
import { recordMissedCall } from "@/lib/workflows/engine";
import { loadOrg } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { deviceLabel, isPushEndpoint, pushBody } from "@/lib/integrations/push-rules";
import { removePushDevice, savePushDevice, sendTestPush } from "@/app/(app)/settings/push-actions";

const send = vi.mocked(webpush.sendNotification);
const EP = "https://fcm.googleapis.com/fcm/send/";
const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
const device = (user_id: string, name: string) => db.rows("push_devices").push(db.insertRow("push_devices", { user_id, endpoint: EP + name, ...keys }));
const sentTo = () => send.mock.calls.map(([sub]) => sub.endpoint.replace(EP, ""));
const note = (i = 0) => JSON.parse(send.mock.calls[i][1] as string);

async function missedCall() {
  await recordMissedCall(await loadOrg("org-1"), { from: "+15125550142", callSid: "CA1" } as Parameters<typeof recordMissedCall>[1]);
  for (let i = 0; i < 5 && (await runDueJobs(50)).processed; i++);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T16:00:00Z"));
  vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  signedIn = "u-owner";
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", sms_number: "+15125550199", settings: { texting: { live: true } } }));
  db.rows("memberships").push(
    db.insertRow("memberships", { org_id: "org-1", user_id: "u-owner", role: "owner", phone: "+15125550001", email: "o@x.test" }),
    db.insertRow("memberships", { org_id: "org-1", user_id: "u-quiet", role: "staff", phone: null, email: null, notify_sms: false, notify_email: false }),
  );
  send.mockReset().mockResolvedValue({ statusCode: 201 } as never);
  vi.mocked(sendSms).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("alerts reach phones", () => {
  it("sends a missed call to every device of the people being told, and nobody else's", async () => {
    device("u-owner", "phone");
    device("u-owner", "laptop");
    device("u-quiet", "tech");
    device("u-stranger", "other");
    await missedCall();
    expect(sentTo().sort()).toEqual(["laptop", "phone", "tech"]);
    const lead = db.rows("leads")[0];
    expect(note()).toMatchObject({ title: "Rivera Heating & Air", url: `/leads/${lead.id}` });
    expect(note().body).toMatch(/missed call/i);
    expect(note().body).not.toMatch(/https?:/);
    expect(db.rows("lead_events").find((e) => e.type === "staff_notified")?.data).toMatchObject({ devices: 3 });
  });

  it("forgets a device whose app was removed, and keeps one that only had trouble", async () => {
    device("u-owner", "gone");
    device("u-owner", "flaky");
    send.mockImplementation(async (s) => {
      throw Object.assign(new Error("no"), { statusCode: s.endpoint.endsWith("gone") ? 410 : 500 });
    });
    await missedCall();
    expect(db.rows("push_devices").map((d) => d.endpoint)).toEqual([EP + "flaky"]);
    // The text and email still went, once.
    const staff = db.rows("messages").filter((m) => m.audience === "staff");
    expect(staff.map((m) => m.channel).sort()).toEqual(["email", "sms"]);
  });

  it("doesn't resend to phones when the texts fail", async () => {
    db.rows("memberships").forEach((m) => (m.notify_email = false));
    device("u-owner", "phone");
    vi.mocked(sendSms).mockImplementation(async (o) => {
      if (o.to === "+15125550001") throw new ProviderError("down", true);
      return { providerId: "x", status: "sent" };
    });
    await missedCall();
    vi.setSystemTime(new Date("2026-12-02T16:02:00Z"));
    await runDueJobs(50);
    expect(sentTo()).toEqual(["phone"]);
    expect(db.rows("alerts").some((a) => a.kind === "partial_notify")).toBe(true);
  });

  it("does nothing until the server has its keys", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    device("u-owner", "phone");
    await missedCall();
    expect(send).not.toHaveBeenCalled();
    expect((await savePushDevice({ endpoint: EP + "a", keys })).ok).toBe(false);
  });
});

describe("turning alerts on and off", () => {
  it("saves the device once, and gives it to whoever signs in on it next", async () => {
    expect(await savePushDevice({ endpoint: EP + "a", keys })).toEqual({ ok: true });
    await savePushDevice({ endpoint: EP + "a", keys });
    expect(db.rows("push_devices")).toHaveLength(1);
    expect(db.rows("push_devices")[0]).toMatchObject({ user_id: "u-owner", label: "Android phone" });
    signedIn = "u-quiet";
    await savePushDevice({ endpoint: EP + "a", keys });
    expect(db.rows("push_devices").map((d) => d.user_id)).toEqual(["u-quiet"]);
  });

  it("refuses addresses that aren't a browser's push service", async () => {
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://169.254.169.254/", "https://evil.test/fcm.googleapis.com", "https://fcm.googleapis.com.evil.test/", "https://fcm.googleapis.com:8080/x", "nope"]) {
      expect(isPushEndpoint(endpoint), endpoint).toBe(false);
      expect((await savePushDevice({ endpoint, keys })).ok).toBe(false);
    }
    for (const endpoint of ["https://web.push.apple.com/Q", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-by3p.notify.windows.com/w/?token=x"]) expect(isPushEndpoint(endpoint), endpoint).toBe(true);
    expect(db.rows("push_devices")).toHaveLength(0);
  });

  it("only removes your own devices, and stops at 10", async () => {
    device("u-quiet", "theirs");
    await removePushDevice({ id: db.rows("push_devices")[0].id });
    await removePushDevice({ endpoint: EP + "theirs" });
    expect(db.rows("push_devices")).toHaveLength(1);
    for (let i = 0; i < 10; i++) expect((await savePushDevice({ endpoint: EP + i, keys })).ok).toBe(true);
    expect((await savePushDevice({ endpoint: EP + "11", keys })).ok).toBe(false);
    expect((await removePushDevice({ endpoint: EP + "0" })).ok).toBe(true);
    expect((await savePushDevice({ endpoint: EP + "11", keys })).ok).toBe(true);
  });

  it("sends a test only to you, and says so when nothing got through", async () => {
    device("u-quiet", "theirs");
    expect((await sendTestPush()).ok).toBe(false);
    device("u-owner", "mine");
    expect((await sendTestPush()).ok).toBe(true);
    expect(sentTo()).toEqual(["mine"]);
  });
});

it("names devices and trims alerts for a lock screen", () => {
  expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("iPhone");
  expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows computer");
  expect(deviceLabel(null)).toBe("Device");
  expect(pushBody("Missed call from Dana.\nCall them back: https://enqor.site/leads/1")).toBe("Missed call from Dana. Call them back.");
  expect(pushBody("x".repeat(400))).toHaveLength(220);
});
