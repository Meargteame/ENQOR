/**
 * Fixes 8 to 14 of the code review: the ones that matter once a first client is live.
 *   8. a yes to texts, given on the phone, can be recorded, and only then do follow-ups go out
 *   9. ENQOR's operators hear about a business whose calls stop arriving
 *  10. a phone system that shows the business's own line doesn't merge every caller into one lead
 *  11. invitations are limited, so ENQOR's email can't be used to send spam
 *  12. signed-in accounts can't read tables directly (the database side is in supabase/tests)
 *  13. a database hiccup means "try again", never "skip it" or "they haven't opted out"
 *  14. deleting a lead removes the customer's details, but never their opt-out
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
/** Tables whose reads fail right now, as they would in a database outage. */
const down = new Set<string>();
/** Tables whose upserts fail: always, or just the next time. */
const readOnly = new Set<string>();
const failOnce = new Set<string>();
const failing = () => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "in", "is", "not", "gte", "lte", "lt", "order", "limit", "single", "maybeSingle"]) b[m] = () => b;
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "connection reset" } }).then(ok);
  return b;
};
vi.mock("@/lib/supabase/admin", () => ({
  adminDb: () => ({
    from: (t: string) => {
      const real = db.from(t);
      const broken = (k: string | symbol) => (k === "select" && down.has(t)) || (k === "upsert" && (readOnly.has(t) || failOnce.delete(t)));
      return new Proxy(real, {
        get: (q, k) => {
          if (broken(k)) return failing;
          const v = Reflect.get(q, k, q);
          return typeof v === "function" ? v.bind(q) : v;
        },
      });
    },
    rpc: (name: string, args: Row) => db.rpc(name, args),
    auth: { admin: { createUser: async ({ email }: { email: string }) => ({ data: { user: { id: `new-${email}` } }, error: null }) } },
  }),
}));

const ORG_ID = "11111111-1111-4111-8111-111111111111";
let user: { id: string; email: string };
vi.mock("@/lib/auth", () => ({
  ORG_COOKIE: "enqor_org",
  requireUser: async () => user,
  requireMember: async () => ({ user, org: { ...db.rows("organizations")[0] }, membership: { org_id: ORG_ID, user_id: user.id, role: "owner", full_name: "Dana" }, orgs: [], perms: {} }),
  requireLead: async (id: string) => ({
    user,
    lead: { ...db.rows("leads").find((l) => l.id === id) },
    org: { ...db.rows("organizations")[0] },
    membership: { org_id: ORG_ID, user_id: user.id, role: "owner", full_name: "Dana" },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {}, notFound: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
const emails: Array<{ to: string; subject: string; text: string }> = [];
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => (emails.push(m), { providerId: `E${emails.length}`, status: "simulated" }),
}));

import { deleteLeadAction, inviteMember, recordConsentAction, saveBusinessSettings, undoConsentAction, updateLeadDetails } from "@/app/(app)/actions";
import { POST as voice } from "@/app/api/twilio/voice/route";
import { POST as dialStatus } from "@/app/api/twilio/voice/dial-status/route";
import { POST as sms } from "@/app/api/twilio/sms/route";
import { captureEnquiry, isOptedOut, loadLead, loadOrg, recordMissedCall, sweepUnfinishedCalls } from "@/lib/workflows/engine";
import { checkQuietBusinesses, workingDaysBetween } from "@/lib/workflows/quiet-calls";
import { runDueJobs } from "@/lib/workflows/runner";
import { DEFAULT_SETTINGS } from "@/lib/settings";

const BASE = "http://localhost:3000";
const ENQOR_NUMBER = "+15125550199";
const OFFICE = "+15125550100";
const SECOND_LINE = "+15125550101";
const OWNER_MOBILE = "+15125550001";
const CALLER = "+15125550142";
const OTHER_CALLER = "+15125550143";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 America/Chicago

const req = (path: string, params: Record<string, string>) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() });
const callEnds = async (sid: string, From = CALLER, DialCallStatus = "no-answer") =>
  (await dialStatus(req("/api/twilio/voice/dial-status", { CallSid: sid, From, To: ENQOR_NUMBER, DialCallStatus }))).text();
let n = 0;
const text = async (Body: string, From = CALLER) => (await sms(req("/api/twilio/sms", { From, To: ENQOR_NUMBER, Body, MessageSid: `SM${++n}` }))).text();
async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const later = (hours: number) => vi.setSystemTime(new Date(Date.now() + hours * 3_600_000));
/** Runs the queue a few hours at a time, as the every-minute job would. */
async function daysPass(days: number) {
  for (let h = 0; h < days * 24; h += 3) {
    later(3);
    await drain();
  }
}
const org = () => db.rows("organizations")[0];
const leads = (phone: string | null = CALLER) => db.rows("leads").filter((l) => l.phone === phone);
const events = (type: string) => db.rows("lead_events").filter((e) => e.type === type);
const textsTo = (to: string) => db.rows("messages").filter((m) => m.direction === "outbound" && m.channel === "sms" && m.to_addr === to);
const followups = () => db.rows("jobs").filter((j) => j.payload?.purpose === "followup");
const NO_CONSENT = "no SMS consent on record";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WED_10AM);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  vi.stubEnv("OPS_ADMIN_EMAILS", "ops@example.com");
  for (const s of [down, readOnly, failOnce]) s.clear();
  emails.length = 0;
  user = { id: "owner", email: "owner@rivera.test" };
  db = new FakeDb();
  db.rows("organizations").push(
    db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: ENQOR_NUMBER, office_phone: OFFICE, public_key: "pk_test", settings: {} }),
  );
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", full_name: "Dana", phone: OWNER_MOBILE, email: "owner@rivera.test" }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("8. a yes to texts, given on the phone", () => {
  async function missedCall() {
    await callEnds("CA-1");
    await drain();
    expect(leads()).toHaveLength(1);
    expect(textsTo(CALLER)).toHaveLength(1); // the text-back: a reply to their own call
    return leads()[0];
  }

  it("without a recorded yes, no follow-up is ever sent to a missed caller", async () => {
    await missedCall();
    await daysPass(8);
    expect(textsTo(CALLER)).toHaveLength(1);
    expect(followups().length).toBeGreaterThan(0);
    expect(followups().every((j) => j.status !== "pending" && j.result === NO_CONSENT)).toBe(true);
  });

  it("records who took the yes and when, and the follow-ups then go out", async () => {
    const lead = await missedCall();
    await recordConsentAction(lead.id);
    expect(leads()[0]).toMatchObject({ sms_consent: true, consent_source: "staff:owner", sms_consent_at: new Date().toISOString() });
    expect(leads()[0].consent_text).toMatch(/told a team member/);
    expect(events("consent_recorded")[0]).toMatchObject({ actor: "user", actor_user_id: "owner" });
    expect(textsTo(CALLER)).toHaveLength(1); // pressing the button sends nothing by itself
    await daysPass(8);
    expect(textsTo(CALLER).length).toBeGreaterThan(1);
  });

  it("Undo stops them again", async () => {
    const lead = await missedCall();
    await recordConsentAction(lead.id);
    await undoConsentAction(lead.id);
    expect(leads()[0]).toMatchObject({ sms_consent: false, sms_consent_at: null, consent_text: null, consent_source: null });
    expect(events("consent_cleared")).toHaveLength(1);
    await daysPass(8);
    expect(textsTo(CALLER)).toHaveLength(1);
  });

  it("never overrides an opt-out, even one on the list from before this lead", async () => {
    const lead = await missedCall();
    db.rows("opt_outs").push(db.insertRow("opt_outs", { org_id: ORG_ID, phone: CALLER, source: "STOP" }));
    await expect(recordConsentAction(lead.id)).rejects.toThrow(/opted out.*START/);
    expect(leads()[0].sms_consent).toBe(false);
  });

  it("a STOP after the yes still wins", async () => {
    const lead = await missedCall();
    await recordConsentAction(lead.id);
    await text("STOP");
    const sent = textsTo(CALLER).length;
    await daysPass(8);
    expect(textsTo(CALLER)).toHaveLength(sent);
    await expect(recordConsentAction(lead.id)).rejects.toThrow(/opted out/);
  });

  it("can't be recorded while the opt-out list can't be read, or without a phone number", async () => {
    const lead = await missedCall();
    down.add("opt_outs");
    await expect(recordConsentAction(lead.id)).rejects.toThrow(/opt-out list/);
    down.clear();
    expect(leads()[0].sms_consent).toBe(false);
    leads()[0].phone = null;
    await expect(recordConsentAction(lead.id)).rejects.toThrow(/phone number first/);
  });

  it("belongs to the number it was given for: a new number needs a new yes", async () => {
    const lead = await missedCall();
    await recordConsentAction(lead.id);
    const edit = (phone: string) => {
      const fd = new FormData();
      fd.set("phone", phone);
      return updateLeadDetails(lead.id, fd);
    };
    await edit("(512) 555-0142"); // the same number, typed differently
    expect(leads()[0].sms_consent).toBe(true);
    await edit("(512) 555-0143");
    expect(leads(OTHER_CALLER)[0]).toMatchObject({ sms_consent: false, consent_source: null });
    expect(events("consent_cleared")[0].data).toEqual({ reason: "number_changed" });
  });

  it("a yes the customer gave on a form isn't the team's to undo", async () => {
    const lead = await missedCall();
    Object.assign(leads()[0], { sms_consent: true, consent_source: "https://rivera.test/contact" });
    await expect(undoConsentAction(lead.id)).rejects.toThrow(/gave this consent themselves/);
    expect(leads()[0].sms_consent).toBe(true);
  });
});

describe("9. a business whose calls stop arriving", () => {
  const lastCall = (at: string, extra: Row = {}) =>
    db.rows("calls").push(db.insertRow("calls", { org_id: ORG_ID, call_sid: `CA-${at}-${++n}`, from_number: CALLER, created_at: at, ...extra }));
  const notices = () => db.rows("alerts").filter((a) => a.kind === "calls_quiet");

  it("tells the operators once per quiet spell, not every hour", async () => {
    lastCall("2026-11-25T16:00:00Z"); // a week ago
    expect(await checkQuietBusinesses()).toEqual({ checked: 1, quiet: 1 });
    later(1);
    await checkQuietBusinesses();
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({ org_id: ORG_ID, severity: "warning" });
    expect(emails.map((e) => e.to)).toEqual(["ops@example.com"]);
    expect(emails[0].subject).toContain("Rivera Heating & Air");
    // Calls come back, then stop again: that's a new spell.
    lastCall(new Date().toISOString());
    expect((await checkQuietBusinesses()).quiet).toBe(0);
    later(24 * 8);
    await checkQuietBusinesses();
    expect(notices()).toHaveLength(2);
    expect(emails).toHaveLength(2);
  });

  it("names the forwarding when the business keeps its own number", async () => {
    org().settings = { calls: { mode: "forwarded" } };
    lastCall("2026-11-25T16:00:00Z");
    await checkQuietBusinesses();
    expect(notices()[0].message).toMatch(/call forwarding/);
  });

  it("counts working days, so a weekend isn't a quiet spell", async () => {
    lastCall("2026-11-27T22:00:00Z"); // Friday afternoon
    vi.setSystemTime(new Date("2026-11-30T16:00:00Z")); // Monday morning
    expect(await checkQuietBusinesses()).toEqual({ checked: 1, quiet: 0 });
    const weekdaysOnly: typeof DEFAULT_SETTINGS.businessHours = { ...DEFAULT_SETTINGS.businessHours, sat: [] };
    const days = (a: string, b: string, hours = weekdaysOnly) => workingDaysBetween(new Date(a), new Date(b), "America/Chicago", hours);
    expect(days("2026-11-27T22:00:00Z", "2026-11-30T16:00:00Z")).toBe(0);
    expect(days("2026-11-27T22:00:00Z", "2026-12-03T16:00:00Z")).toBe(3); // Mon, Tue, Wed
    expect(days("2026-11-27T22:00:00Z", "2026-12-03T16:00:00Z", DEFAULT_SETTINGS.businessHours)).toBe(4); // open on Saturdays
    expect(days("2026-03-06T16:00:00Z", "2026-03-10T16:00:00Z")).toBe(1); // clocks change on the Sunday
    const closed = Object.fromEntries(Object.keys(DEFAULT_SETTINGS.businessHours).map((d) => [d, []])) as unknown as typeof DEFAULT_SETTINGS.businessHours;
    expect(days("2026-11-27T22:00:00Z", "2026-12-03T16:00:00Z", closed)).toBe(3);
  });

  it("ignores practice calls, businesses that never had a call, and those that switched it off", async () => {
    lastCall("2026-11-20T16:00:00Z", { simulated: true });
    expect(await checkQuietBusinesses()).toEqual({ checked: 0, quiet: 0 });
    lastCall("2026-11-20T16:00:00Z");
    org().settings = { calls: { quietDays: 0 } };
    expect(await checkQuietBusinesses()).toEqual({ checked: 0, quiet: 0 });
    expect(notices()).toHaveLength(0);
  });

  it("raises no false alarm when the calls can't be read", async () => {
    lastCall("2026-11-20T16:00:00Z");
    down.add("calls");
    expect((await checkQuietBusinesses()).quiet).toBe(0);
    expect(notices()).toHaveLength(0);
  });
});

describe("10. the business's own lines as caller ID", () => {
  beforeEach(() => {
    org().settings = { calls: { mode: "forwarded", ownNumbers: [SECOND_LINE] } };
  });

  it("each such call is its own lead, and the business is never texted", async () => {
    for (const [sid, From] of [["CA-1", SECOND_LINE], ["CA-2", SECOND_LINE], ["CA-3", OFFICE]]) {
      const xml = await (await voice(req("/api/twilio/voice", { CallSid: sid, From, To: ENQOR_NUMBER, ForwardedFrom: OFFICE }))).text();
      expect(xml).not.toContain("text you");
    }
    await drain();
    expect(db.rows("leads")).toHaveLength(3);
    expect(leads(null)).toHaveLength(3);
    expect(textsTo(SECOND_LINE)).toHaveLength(0);
    expect(textsTo(OFFICE)).toHaveLength(0);
    expect(textsTo(OWNER_MOBILE).length).toBeGreaterThanOrEqual(3); // the team still hears about each
    expect(events("missed_call").every((e) => e.data.own_line === true)).toBe(true);
  });

  it("the same when the office rang first, and when the end of the call never reached us", async () => {
    expect(await callEnds("CA-1", SECOND_LINE)).not.toContain("text you");
    db.rows("calls").push(
      db.insertRow("calls", { org_id: ORG_ID, call_sid: "CA-stuck", from_number: SECOND_LINE, to_number: ENQOR_NUMBER, dial_status: "ringing", created_at: new Date(Date.now() - 20 * 60_000).toISOString() }),
    );
    expect(await sweepUnfinishedCalls()).toBe(1);
    await drain();
    expect(leads(null)).toHaveLength(2);
    expect(textsTo(SECOND_LINE)).toHaveLength(0);
  });

  it("a real caller, or a line that isn't listed, is handled as before", async () => {
    await callEnds("CA-1");
    await drain();
    expect(textsTo(CALLER)).toHaveLength(1);
    expect(events("missed_call")[0].data).not.toHaveProperty("own_line");
  });

  it("Settings takes a list, and says which entry isn't a phone number", async () => {
    const save = (own: string) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries({ name: "Rivera", timezone: "America/Chicago", office_phone: OFFICE, own_numbers: own, quiet_days: "5" })) fd.set(k, v);
      return saveBusinessSettings(fd);
    };
    await save("(512) 555-0101, 512-555-0102; 5125550101");
    expect(org().settings.calls).toMatchObject({ ownNumbers: [SECOND_LINE, "+15125550102"], quietDays: 5 });
    await expect(save("(512) 555-0101, front desk")).rejects.toThrow(/"front desk" isn't a phone number/);
    await save("");
    expect(org().settings.calls.ownNumbers).toEqual([]);
  });
});

describe("11. invitations are limited", () => {
  const invite = (email: string) => {
    const fd = new FormData();
    fd.set("email", email);
    return inviteMember(fd);
  };

  it("20 a day for a business, then no more emails go out until tomorrow", async () => {
    for (let i = 0; i < 20; i++) await invite(`person${i}@example.com`);
    await expect(invite("one-more@example.com")).rejects.toThrow(/lot of invitations/);
    expect(emails).toHaveLength(20);
    expect(db.rows("memberships").some((m) => m.email === "one-more@example.com")).toBe(false);
    later(25);
    await invite("one-more@example.com");
    expect(emails).toHaveLength(21);
  });

  it("30 a day for a person, however many businesses they create", async () => {
    for (let i = 0; i < 30; i++) {
      org().id = `org-${Math.floor(i / 10)}`;
      await invite(`person${i}@example.com`);
    }
    org().id = "org-fresh";
    await expect(invite("one-more@example.com")).rejects.toThrow(/lot of invitations/);
  });

  it("three a day to one address, whoever sends them", async () => {
    for (let i = 0; i < 3; i++) {
      org().id = `org-${i}`;
      user = { id: `u${i}`, email: `u${i}@example.com` };
      await invite("target@example.com");
    }
    org().id = "org-4";
    user = { id: "ops", email: "ops@example.com" };
    await expect(invite("target@example.com")).rejects.toThrow(/several invitations today/);
    expect(emails).toHaveLength(3);
  });

  it("the people running ENQOR can still set up a big team", async () => {
    user = { id: "ops", email: "ops@example.com" };
    for (let i = 0; i < 25; i++) await invite(`person${i}@example.com`);
    expect(emails).toHaveLength(25);
  });
});

describe("12. nothing in the app reads tables as the signed-in person", () => {
  it("userDb() is only used for signing in and creating a business", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    const offenders = files("src")
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => {
        const code = readFileSync(f, "utf8");
        const clients = [...code.matchAll(/(\w+)\s*=\s*(?:await\s+)?(?:userDb|createServerClient|createBrowserClient)\(/g)].map((m) => m[1]);
        return /userDb\(\)\)?\s*\.from\(/.test(code) || clients.some((c) => new RegExp(`\\b${c}\\s*\\.(from|channel|storage)\\b`).test(code));
      });
    expect(offenders).toEqual([]);
  });
});

describe("13. a database hiccup means try again", () => {
  async function missedCall() {
    await callEnds("CA-1");
    await drain();
    return leads()[0];
  }

  it.each(["leads", "opt_outs", "messages"])("a follow-up waits for the %s table, then goes out once", async (table) => {
    const lead = await missedCall();
    await recordConsentAction(lead.id);
    const before = textsTo(CALLER).length;
    // The next follow-up falls due while the table can't be read.
    const next = followups().filter((j) => j.status === "pending").sort((a, b) => a.run_at.localeCompare(b.run_at))[0];
    vi.setSystemTime(new Date(Math.max(Date.parse(next.run_at), Date.now()) + 1000));
    down.add(table);
    await runDueJobs(50);
    expect(textsTo(CALLER)).toHaveLength(before);
    expect(db.rows("jobs").find((j) => j.id === next.id)).toMatchObject({ status: "pending" }); // queued again, not skipped
    down.clear();
    later(1);
    await drain();
    expect(db.rows("jobs").find((j) => j.id === next.id)?.status).toBe("done");
    expect(textsTo(CALLER)).toHaveLength(before + 1);
  });

  it("never answers 'not opted out' or 'no such lead' when it couldn't look", async () => {
    const lead = await missedCall();
    down.add("opt_outs");
    await expect(isOptedOut(ORG_ID, CALLER)).rejects.toThrow(/opt-out list/);
    down.add("leads");
    await expect(loadLead(lead.id)).rejects.toThrow(/the lead/);
    down.clear();
    expect(await loadLead("gone")).toBeNull();
  });

  it("a missed call while the opt-out list can't be read is still a lead, with no text promised or sent yet", async () => {
    db.rows("opt_outs").push(db.insertRow("opt_outs", { org_id: ORG_ID, phone: CALLER, source: "STOP" }));
    down.add("opt_outs");
    expect(await callEnds("CA-1")).not.toContain("text you");
    await drain();
    expect(leads()).toHaveLength(1);
    expect(textsTo(CALLER)).toHaveLength(0);
    down.clear();
    later(1);
    await drain();
    expect(textsTo(CALLER)).toHaveLength(0); // they had opted out
  });
});

describe("13b. an opt-out that can't be saved", () => {
  it("still stops the texts on their lead, and the team and the operators hear about it", async () => {
    await callEnds("CA-1");
    await drain();
    await recordConsentAction(leads()[0].id);
    readOnly.add("opt_outs");
    await text("Please don't text me");
    expect(db.rows("opt_outs")).toHaveLength(0);
    expect(leads()[0].automation).toBe("stopped");
    expect(db.rows("alerts").filter((a) => a.kind === "opt_out_not_saved")).toHaveLength(1);
    const sent = textsTo(CALLER).length;
    await daysPass(8);
    expect(textsTo(CALLER)).toHaveLength(sent);
  });

  it("tries again first, so a single hiccup changes nothing", async () => {
    await callEnds("CA-1");
    await drain();
    failOnce.add("opt_outs");
    await text("Please don't text me");
    expect(db.rows("opt_outs")).toHaveLength(1);
    expect(db.rows("alerts").filter((a) => a.kind === "opt_out_not_saved")).toHaveLength(0);
  });
});

describe("14. deleting a lead", () => {
  const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
  async function missedCall(sid = "CA-1") {
    await callEnds(sid);
    await drain();
    return leads()[0];
  }
  const secondLead = (customer_id: string | null) => {
    const row = db.insertRow("leads", { org_id: ORG_ID, phone: CALLER, customer_id, name: "Sam" });
    db.rows("leads").push(row);
    return row;
  };

  it("the last enquiry takes the customer's details with it", async () => {
    const lead = await missedCall();
    expect(db.rows("customers")).toHaveLength(1);
    db.rows("messages").push(db.insertRow("messages", { org_id: ORG_ID, lead_id: null, direction: "inbound", from_addr: CALLER, body: "wrong number, sorry" }));
    db.rows("webhook_deliveries").push(
      { id: "w1", org_id: ORG_ID, status: "pending", payload: { lead: { id: lead.id, phone: CALLER } } },
      { id: "w2", org_id: ORG_ID, status: "pending", payload: { lead: { id: "another" } } },
    );
    await deleteLeadAction(lead.id);
    expect(db.rows("leads")).toHaveLength(0);
    expect(db.rows("customers")).toHaveLength(0);
    expect(db.rows("webhook_deliveries").map((w) => w.id)).toEqual(["w2"]);
    // The number is nowhere left (no opt-out here, so there's nothing to keep).
    for (const t of ["calls", "messages", "jobs", "lead_events", "webhook_deliveries", "audit_log"]) expect(JSON.stringify(db.rows(t)), t).not.toContain(CALLER);
    expect(db.rows("calls")).toHaveLength(1); // still counted in the reports
  });

  it("keeps a customer who still has another enquiry, until the last one goes", async () => {
    const first = await missedCall();
    const second = secondLead(first.customer_id);
    await deleteLeadAction(first.id);
    expect(db.rows("customers")).toHaveLength(1);
    expect(db.rows("calls")[0].from_number).toBe(CALLER);
    expect(leads().map((l) => l.id)).toEqual([second.id]);
    await deleteLeadAction(second.id);
    expect(db.rows("customers")).toHaveLength(0);
    expect(JSON.stringify(db.rows("calls"))).not.toContain(CALLER);
  });

  it("an enquiry with the same number but no customer link counts too", async () => {
    const first = await missedCall();
    secondLead(null);
    await deleteLeadAction(first.id);
    expect(db.rows("customers")).toHaveLength(1);
  });

  it("the opt-out stays, so a deleted person who calls again isn't texted", async () => {
    const lead = await missedCall();
    await text("Don't text me again, this is Sam");
    expect(db.rows("opt_outs")).toHaveLength(1);
    await deleteLeadAction(lead.id);
    expect(db.rows("opt_outs")).toHaveLength(1);
    expect(db.rows("opt_outs")[0]).toMatchObject({ phone: CALLER, source: "opted out" });
    const sent = textsTo(CALLER).length;
    later(24 * 30);
    await callEnds("CA-again");
    await drain();
    expect(leads()).toHaveLength(1); // a new enquiry the team can call back
    expect(textsTo(CALLER)).toHaveLength(sent);
  });

  it("the stuck-call sweep doesn't bring a deleted lead back and text them again", async () => {
    const lead = await missedCall();
    await deleteLeadAction(lead.id);
    later(1);
    expect(await sweepUnfinishedCalls()).toBe(0);
    // Nor does Twilio repeating its notice about the same call.
    await recordMissedCall((await loadOrg(ORG_ID))!, { callSid: "CA-1", from: CALLER, to: ENQOR_NUMBER, dialStatus: "no-answer" });
    await drain();
    expect(db.rows("leads")).toHaveLength(0);
    expect(textsTo(CALLER)).toHaveLength(0);
  });

  it("leaves other businesses' records of the same person alone", async () => {
    const lead = await missedCall();
    for (const t of ["customers", "leads", "opt_outs"]) db.rows(t).push(db.insertRow(t, { org_id: OTHER_ORG, phone: CALLER, source: "STOP" }));
    db.rows("calls").push(db.insertRow("calls", { org_id: OTHER_ORG, call_sid: "CA-other", from_number: CALLER, missed: true }));
    await deleteLeadAction(lead.id);
    for (const t of ["customers", "leads", "opt_outs"]) expect(db.rows(t).filter((r) => r.org_id === OTHER_ORG && r.phone === CALLER), t).toHaveLength(1);
    expect(db.rows("opt_outs")[0].source).toBe("STOP");
    expect(db.rows("calls").find((c) => c.org_id === OTHER_ORG)?.from_number).toBe(CALLER);
  });

  it("stops before removing anything when it can't tell whether there are other enquiries", async () => {
    const lead = await missedCall();
    down.add("leads");
    await expect(deleteLeadAction(lead.id)).rejects.toThrow(/other enquiries/);
    down.clear();
    expect(db.rows("leads")).toHaveLength(1);
    expect(db.rows("customers")).toHaveLength(1);
  });

  it("an enquiry from the website form is erased the same way", async () => {
    const o = (await loadOrg(ORG_ID))!;
    await captureEnquiry(o, { source: "web_form", name: "Sam", phone: CALLER, email: "sam@example.com", message: "AC is out" } as Parameters<typeof captureEnquiry>[1]);
    await deleteLeadAction(leads()[0].id);
    expect(db.rows("customers")).toHaveLength(0);
    expect(JSON.stringify(db.rows("messages"))).not.toContain("sam@example.com");
  });
});
