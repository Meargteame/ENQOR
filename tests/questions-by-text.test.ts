/**
 * Questions by text: a missed caller writes back and ENQOR asks for the problem, the address and the name.
 * Driven through the real Twilio webhook, engine and job runner on the in-memory database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, type Row } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { POST as sms } from "@/app/api/twilio/sms/route";
import { captureEnquiry, claimLead, loadLead, loadOrg, recordMissedCall, sendManualSms } from "@/lib/workflows/engine";
import { runDueJobs } from "@/lib/workflows/runner";
import { askText, closingText, findAddress, findProblem, notAJob, parseName, wantsPerson } from "@/lib/workflows/intake-rules";
import { DEFAULT_SETTINGS, resolveSettings } from "@/lib/settings";

const BASE = "http://localhost:3000";
const ORG_ID = "org-1";
const NUMBER = "+15125550199";
const OWNER = "+15125550001";
const CALLER = "+15125550142";
const WED_10AM = new Date("2026-12-02T16:00:00Z"); // Wed 10:00 in Chicago
const WED_9PM = new Date("2026-12-03T03:00:00Z");

let n = 0;
const later = (minutes: number) => vi.setSystemTime(new Date(Date.now() + minutes * 60_000));
const reply = (xml: string) => (/<Message>([\s\S]*?)<\/Message>/.exec(xml)?.[1] ?? "").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const post = async (Body: string, From: string, MessageSid: string) => {
  const res = await sms(new Request(`${BASE}/api/twilio/sms`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ From, To: NUMBER, Body, MessageSid }).toString() }));
  return reply(await res.text());
};
async function text(Body: string, From = CALLER, MessageSid = `SM${++n}`) {
  vi.setSystemTime(new Date(Date.now() + 5000));
  return post(Body, From, MessageSid);
}
async function drain() {
  for (let i = 0; i < 10; i++) if (!(await runDueJobs(50)).processed) break;
}
const org = () => loadOrg(ORG_ID);
const lead = (phone = CALLER) => db.rows("leads").find((l) => l.phone === phone)!;
const events = (type: string) => db.rows("lead_events").filter((e) => e.type === type);
const textsTo = (to: string) => db.rows("messages").filter((m) => m.direction === "outbound" && m.channel === "sms" && m.to_addr === to).map((m) => m.body as string);
const answered = () => textsTo(OWNER).filter((t) => t.includes("answered by text"));
const replied = () => textsTo(OWNER).filter((t) => t.includes(" replied: "));
const set = (patch: Row) => Object.assign(db.rows("organizations")[0].settings, patch);
const missedCall = async (from = CALLER) => {
  await recordMissedCall(await org(), { callSid: `CA${++n}`, from, to: NUMBER, dialStatus: "no-answer" });
  await drain();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WED_10AM);
  vi.stubEnv("SMS_PROVIDER", "simulated");
  vi.stubEnv("EMAIL_PROVIDER", "simulated");
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("PUBLIC_BASE_URL", BASE);
  db = new FakeDb();
  db.rows("organizations").push(db.insertRow("organizations", { id: ORG_ID, name: "Rivera Heating", timezone: "America/Chicago", sms_number: NUMBER, public_key: "pk_test", settings: { intake: { enabled: true } } }));
  db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG_ID, user_id: "owner", role: "owner", full_name: "Dana", phone: OWNER, email: "owner@rivera.test" }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("reading what they wrote", () => {
  it.each([
    ["AC is leaking at 12 Oak St", "12 Oak St"],
    ["Need a tune-up, 4210 N 5th Street apt 4", "4210 N 5th Street apt 4"],
    ["123 Harmony Way", "123 Harmony Way"],
    ["3 vents on Pine St are cold", null],
    ["my 2 year old unit is noisy", null],
    ["need 20 ft of duct", null],
    ["came 3 times last week", null],
  ])("address in %s", (t, want) => expect(findAddress(t)).toBe(want));

  it.each([
    ["AC is leaking at 12 Oak St", "AC is leaking"],
    ["My furnace is making a loud noise.", "My furnace is making a loud noise"],
    ["tune-up", "tune-up"],
    ["Hi", null],
    ["yes please", null],
    ["Hi, I called about my unit", null],
    ["I need someone to come out", null],
    ["12 Oak St", null],
    ["👍", null],
  ])("problem in %s", (t, want) => expect(findProblem(t)).toBe(want));

  it.each([["Sam Lee", "Sam Lee"], ["it's Sam", "Sam"], ["My name is José O'Neil, thanks", "José O'Neil"], ["Yes, this is Dana.", "Dana"], ["Mary-Ann", "Mary-Ann"]])("name in %s", (t, want) => expect(parseName(t)).toBe(want));
  it.each(["why?", "ok", "call me", "yes", "no thanks", "512 555 0100", "the unit is upstairs by the attic door", "same as before", "bit.ly/x"])("no name in %s", (t) => expect(parseName(t)).toBeNull());

  it("knows when to leave it to a person", () => {
    for (const t of ["just call me", "can I talk to someone there", "is this a bot", "I'd like to speak with a human"]) expect(wantsPerson(t)).toBe(true);
    for (const t of ["my AC is loud", "the heat pump calls for heat all day"]) expect(wantsPerson(t)).toBe(false);
    for (const t of ["wrong number", "Who is this", "never mind, it's fixed", "found someone else", "we do SEO for contractors"]) expect(notAJob(t)).toBe(true);
    for (const t of ["the last guy fixed it wrong", "I need a new system"]) expect(notAJob(t)).toBe(false);
  });

  it("every text is plain characters, says who it's from and how to stop, and the usual ones fit in one text", () => {
    const co = "Rivera Heating";
    const all = [
      askText({ company: co, ask: "problem" }),
      askText({ company: co, ask: "address" }),
      askText({ company: co, ask: "address", again: true }),
      askText({ company: co, ask: "name" }),
      closingText({ company: co, firstName: "Sam", when: "shortly", urgent: false, complete: true }),
      closingText({ company: co, firstName: null, when: "tomorrow at 8:00 AM", urgent: false, complete: false }),
      closingText({ company: co, firstName: "Sam", when: "", urgent: true, complete: true }),
      askText({ company: co, ask: "address", urgent: true }),
    ];
    for (const t of all) {
      expect(t).not.toMatch(/[^\x20-\x7e]/);
      expect(t.startsWith("Rivera Heating: ")).toBe(true);
      expect(t.endsWith("Reply STOP to opt out.")).toBe(true);
    }
    for (const t of all.slice(0, 7)) expect(t.length).toBeLessThanOrEqual(160);
  });
});

describe("a missed caller writes back", () => {
  it("is off until the business turns it on: nothing changes", async () => {
    expect(resolveSettings({}).intake.enabled).toBe(false);
    set({ intake: undefined });
    await missedCall();
    expect(await text("My AC is leaking")).toBe("");
    await drain();
    expect(replied()).toHaveLength(1);
    expect(events("intake_asked")).toHaveLength(0);
  });

  it("asks for the address and the name, and the team gets one alert with all of it", async () => {
    await missedCall();
    const before = textsTo(OWNER).length;
    expect(await text("My AC is leaking")).toBe("Rivera Heating: thanks, we've got that. What address is this for? Reply STOP to opt out.");
    await drain();
    expect(textsTo(OWNER)).toHaveLength(before); // waiting for the answers
    expect(await text("12 Oak St, Austin")).toBe("Rivera Heating: thank you. What name should we ask for? Reply STOP to opt out.");
    expect(await text("Sam Lee")).toBe("Rivera Heating: thanks, Sam. That's all we need. We'll call you shortly. Reply STOP to opt out.");
    await drain();
    expect(textsTo(OWNER).slice(before)).toEqual([
      `Sam Lee answered by text. Needs: "My AC is leaking". Address: 12 Oak St, Austin. Call them back: (512) 555-0142 ${BASE}/leads/${lead().id}`,
    ]);
    later(10);
    await drain();
    expect(answered()).toHaveLength(1);
    expect(lead()).toMatchObject({ name: "Sam Lee", address: "12 Oak St, Austin", status: "new", sms_consent: false, first_human_contact_at: null, automation: "paused" });
    expect(db.rows("customers")[0]).toMatchObject({ name: "Sam Lee", address: "12 Oak St, Austin" });
    // Both sides of the conversation are on the lead, and the caller counts as recovered.
    expect(textsTo(CALLER)).toHaveLength(4);
    expect(db.rows("calls")[0].recovered_at).toBeTruthy();
    expect(await text("thanks!")).toBe("");
  });

  it("keeps the callback clock running: nobody called, so the team is still reminded", async () => {
    await missedCall();
    await text("My AC is leaking");
    later(16);
    await drain();
    expect(textsTo(OWNER).some((t) => t.startsWith("Not contacted yet"))).toBe(true);
  });

  it("asks what's wrong when they only say hi, and skips what one message already said", async () => {
    await missedCall();
    expect(await text("Hi")).toBe(`Rivera Heating: thanks for getting back to us. What do you need help with? For example, "AC is leaking" or "yearly tune-up". Reply STOP to opt out.`);
    expect(await text("Yearly tune-up at 12 Oak St")).toContain("What name should we ask for?");
    expect(lead()).toMatchObject({ service_type: "maintenance", address: "12 Oak St" });
  });

  it("takes the name and address together", async () => {
    await missedCall();
    await text("thermostat is broken");
    expect(await text("Sam Lee, 12 Oak St, Austin 78701")).toContain("thanks, Sam. That's all we need.");
    expect(lead()).toMatchObject({ name: "Sam Lee", address: "12 Oak St, Austin 78701", service_type: "repair" });
    await drain();
    expect(answered()).toHaveLength(1); // straight away, not after the 5 minutes
  });

  it("doesn't ask a returning customer for what's on their record, or repeat it to whoever holds the phone", async () => {
    db.rows("customers").push(db.insertRow("customers", { org_id: ORG_ID, phone: CALLER, name: "Sam Lee", address: "12 Oak St" }));
    await missedCall();
    const r = await text("The furnace is noisy");
    expect(r).toBe("Rivera Heating: thank you. That's all we need. We'll call you shortly. Reply STOP to opt out.");
    await drain();
    expect(answered()[0]).toContain('Sam Lee answered by text. Needs: "The furnace is noisy". Address: 12 Oak St.');
  });

  it("goes quiet: after 5 minutes the team hears what there is, and a late answer still counts", async () => {
    await missedCall();
    await text("My AC is leaking");
    later(4);
    await drain();
    expect(answered()).toHaveLength(0);
    later(2);
    await drain();
    expect(answered()).toEqual([expect.stringContaining('(512) 555-0142 answered by text. Needs: "My AC is leaking". No address yet.')]);
    later(60);
    expect(await text("12 Oak St")).toContain("What name should we ask for?");
    later(6);
    await drain();
    expect(answered()[1]).toContain("Address: 12 Oak St.");
    later(25 * 60);
    expect(await text("Sam")).toBe(""); // a day later it's an ordinary message for the team
  });

  it("asks once more for an address it can't read, then leaves it to the team", async () => {
    await missedCall();
    await text("my AC");
    expect(await text("is leaking")).toBe("Rivera Heating: thanks. What's the street address, with the house number? Reply STOP to opt out.");
    expect(await text("the blue house")).toBe("Rivera Heating: thank you. Our team has your message. We'll call you shortly. Reply STOP to opt out.");
    await drain();
    expect(answered()).toEqual([expect.stringContaining('Needs: "my AC. is leaking". Last text: "the blue house". No address yet.')]);
    expect(await text("12 Oak St")).toBe("");
  });

  it("a question or 'call me' goes to a person at once, with everything so far", async () => {
    await missedCall();
    await text("My AC is leaking");
    expect(await text("12 Oak St, how much is a visit?")).toContain("Our team has your message");
    await drain();
    expect(answered()).toEqual([expect.stringMatching(/Needs: "My AC is leaking"\. Last text: "12 Oak St, how much is a visit\?"\. Address: 12 Oak St/)]);
  });

  it.each(["How much do you charge?", "just call me", "wrong number", "Never mind, it's fixed"])("%s as the first reply gets no questions", async (t) => {
    await missedCall();
    expect(await text(t)).toBe("");
    await drain();
    expect(replied()).toHaveLength(1);
    expect(events("intake_asked")).toHaveLength(0);
  });

  it("after hours it says when they'll hear back", async () => {
    vi.setSystemTime(WED_9PM);
    await missedCall();
    await text("tune-up please");
    await text("12 Oak St");
    expect(await text("Sam")).toBe("Rivera Heating: thanks, Sam. That's all we need. We'll call you tomorrow at 8:00 AM. Reply STOP to opt out.");
  });
});

describe("urgent messages", () => {
  it("no heat alerts the team at once and only asks for the address", async () => {
    await missedCall();
    expect(await text("we have no heat, please call me")).toBe(
      "Rivera Heating: we've marked this as urgent and alerted our team. What address is this for? If you smell gas, leave the home and call 911 or your gas utility. Reply STOP to opt out.",
    );
    await drain();
    expect(replied()).toEqual([expect.stringContaining("URGENT")]);
    expect(lead().urgency).toBe("emergency");
    expect(db.rows("jobs").some((j) => j.kind === "sla_check" && j.status === "pending" && j.payload.run === "urgent")).toBe(true);
    expect(await text("12 Oak St")).toBe("Rivera Heating: thank you. Our team has your message and will call you as soon as they can. Reply STOP to opt out.");
    await drain();
    expect(answered()).toEqual([expect.stringMatching(/^URGENT .*Address: 12 Oak St\./)]);
  });

  it("everything in the first urgent message means one alert, not two", async () => {
    await missedCall();
    expect(await text("no heat at 12 Oak St")).toContain("will call you as soon as they can");
    later(6);
    await drain();
    expect(replied().length + answered().length).toBe(1);
  });

  it("turning urgent half way alerts the team at once", async () => {
    await missedCall();
    await text("my system is making a noise");
    expect(await text("actually now the furnace died")).toContain("we've marked this as urgent");
    await drain();
    expect(replied()).toHaveLength(1);
    expect(lead().urgency).toBe("emergency");
  });

  it("gas gets the safety line at any point, and no more questions", async () => {
    await missedCall();
    await text("my furnace is making a noise");
    expect(await text("and it smells like gas in here")).toBe("Rivera Heating: if you smell gas or a carbon monoxide alarm is going off, leave the home now and call 911 or your gas utility. We've alerted our team. Reply STOP to opt out.");
    await drain();
    expect(replied()).toEqual([expect.stringContaining("URGENT")]);
    expect(await text("12 Oak St")).toBe("");
    expect(lead().urgency).toBe("emergency");
  });
});

describe("staying out of the way", () => {
  it("stops when someone on the team takes the lead or texts them", async () => {
    await missedCall();
    await text("My AC is leaking");
    await claimLead((await loadLead(lead().id))!, "owner");
    expect(await text("12 Oak St")).toBe("");
    await drain();
    expect(replied()).toHaveLength(1);

    const other = "+15125550143";
    await missedCall(other);
    await text("My AC is leaking", other);
    await sendManualSms(await org(), (await loadLead(lead(other).id))!, "owner", "Hi, this is Dana");
    expect(await text("12 Oak St", other)).toBe("");
  });

  it("STOP always wins", async () => {
    await missedCall();
    await text("My AC is leaking");
    await text("STOP");
    expect(await text("12 Oak St")).toBe("");
  });

  it("stays quiet when texting isn't approved or the emergency stop is on", async () => {
    await missedCall();
    set({ texting: { live: false } });
    expect(await text("My AC is leaking")).toBe("");
    set({ texting: { live: true } });
    db.rows("organizations")[0].automation_paused = true;
    expect(await text("My AC is leaking")).toBe("");
  });

  it("the same message delivered twice gets the same answer and one alert", async () => {
    await missedCall();
    const a = await text("My AC is leaking", CALLER, "SMdup");
    db.rows("messages").find((m) => m.provider_id === "SMdup")!.lead_id = null; // the first try died before finishing
    expect(await text("My AC is leaking", CALLER, "SMdup")).toBe(a);
    expect(events("intake_asked")).toHaveLength(1);
    later(6);
    await drain();
    expect(answered()).toHaveLength(1);
    expect(replied()).toHaveLength(0);
  });

  it("two texts at the same moment are taken one after the other", async () => {
    await missedCall();
    const [a, b] = await Promise.all([post("My AC is leaking", CALLER, "SMa"), post("12 Oak St", CALLER, "SMb")]);
    expect([a, b].filter(Boolean)).toHaveLength(2);
    later(6);
    await drain();
    expect(answered()).toHaveLength(1);
  });

  it("someone who texts first gets the question instead of the usual reply; a web form isn't asked again", async () => {
    expect(await text("I need a tune-up")).toContain("What address is this for?");
    await drain();
    expect(textsTo(CALLER)).toHaveLength(1);
    expect(lead().first_response_at).toBeTruthy();

    const web = "+15125550177";
    await captureEnquiry(await org(), { name: "Kim", phone: web, message: "tune-up", source: "web_form", smsConsent: true });
    expect(await text("tomorrow is best", web)).toBe("");
  });
});

describe("with booking by text also on", () => {
  beforeEach(() => set({ booking: { ...DEFAULT_SETTINGS.booking, enabled: true } }));

  it("a clear job is offered times first, as before", async () => {
    await missedCall();
    expect(await text("My thermostat is broken")).toContain("Want to pick a visit time now?");
    expect(events("intake_asked")).toHaveLength(0);
  });

  it("an answer isn't mistaken for a new job, and the last text invites them to book", async () => {
    await missedCall();
    await text("hello");
    expect(await text("AC leak upstairs")).toContain("What address is this for?");
    await text("12 Oak St");
    expect(await text("Sam")).toBe("Rivera Heating: thanks, Sam. That's all we need. We'll call you shortly. Reply BOOK to pick a visit time. Reply STOP to opt out.");
    expect(await text("BOOK")).toContain("pick a visit time.");
    expect(await text("1")).toContain("you're booked for");
    expect(await text("BOOK", "+15125550143")).toContain("pick a visit time.");
  });

  it("BOOK half way switches to booking", async () => {
    await missedCall();
    await text("hello");
    expect(await text("BOOK")).toContain("pick a visit time.");
    expect(await text("1")).toContain("What name and address should we come to?");
    expect(await text("Sam Lee, 12 Oak St")).toContain("See you");
  });
});
