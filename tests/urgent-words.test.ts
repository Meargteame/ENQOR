/**
 * Task 6: urgent words match whole words/phrases only, and simple negations don't count.
 * Unit tests on the matcher, plus end-to-end enquiries through the real engine.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import { detectEmergency, guessServiceType, matchEmergency } from "@/lib/workflows/rules";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { captureEnquiry, loadOrg } from "@/lib/workflows/engine";

const WORDS = DEFAULT_SETTINGS.emergencyKeywords;

describe("whole words and phrases only", () => {
  it.each([
    ["No access to the attic, please call first", "no ac"],
    ["Our taco alarm went off (kidding), annual tune-up please", "co alarm"],
    ["Can you service the economizer?", "co"],
    ["Emergencyish? nah", "emergency"],
  ])("%j does not match %j", (text, word) => {
    expect(matchEmergency(text, [word])).toBeNull();
  });

  it("'no access' is not urgent with the default words", () => {
    expect(detectEmergency("No access to the side gate, code is 1234", WORDS)).toBe(false);
  });
});

describe("simple negations don't count", () => {
  it.each([
    "This is not an emergency, just want a quote",
    "It's NOT an emergency",
    "Non-emergency: thermostat replacement",
    "not a real emergency but the unit is noisy",
    "isn't an emergency",
  ])("%j is not urgent", (text) => {
    expect(detectEmergency(text, WORDS)).toBe(false);
  });

  it("'not urgent' doesn't match a business's own word 'urgent'", () => {
    expect(matchEmergency("Not urgent, whenever you have time", ["urgent"])).toBeNull();
    expect(matchEmergency("This isn't really urgent", ["urgent"])).toBeNull();
    expect(matchEmergency("URGENT please call", ["urgent"])).toBe("urgent");
  });

  it("a negated word elsewhere doesn't hide a real emergency", () => {
    expect(matchEmergency("Not an emergency earlier, but now it IS an emergency", WORDS)).toBe("emergency");
    expect(matchEmergency("Not an emergency, but we smell gas", WORDS)).toBe("smell gas");
  });

  it("errs towards urgent: 'no' and 'don't' never cancel a word", () => {
    expect(matchEmergency("we have no heat", ["heat"])).toBe("heat");
    expect(matchEmergency("I don't smell gas now but I did earlier", WORDS)).toBe("smell gas");
  });
});

describe("the urgent phrases still match", () => {
  it.each([
    ["No heat since last night", "no heat"],
    ["Strong gas smell in the basement", "gas smell"],
    ["We smell gas near the furnace", "smell gas"],
    ["We have NO AC and it's 100 degrees", "no ac"],
    ["no  heat  at all", "no heat"], // extra spaces
    ["EMERGENCY: water pouring from the unit", "emergency"],
  ])("%j → %j", (text, word) => {
    expect(matchEmergency(text, WORDS)).toBe(word);
  });

  it("'furnace out' is a no-heat job (and so urgent)", () => {
    expect(guessServiceType("Furnace out since 6am")).toBe("no_heat");
    expect(guessServiceType("our furnace is out")).toBe("no_heat");
    expect(guessServiceType("AC is out upstairs")).toBe("no_cool");
    expect(guessServiceType("need an outlet by the furnace outside")).not.toBe("no_heat");
  });
});

describe("end to end: how new enquiries are flagged", () => {
  beforeEach(() => {
    db = new FakeDb();
    db.rows("organizations").push(
      db.insertRow("organizations", { id: "org-1", name: "Rivera Heating & Air", timezone: "America/Chicago", sms_number: "+15125550199", public_key: "pk" }),
    );
  });
  const urgencyOf = async (message: string) => (await captureEnquiry((await loadOrg("org-1"))!, { phone: null, email: `${Math.random()}@x.test`, message, source: "web_form" })).lead.urgency;

  it.each(["no heat", "gas smell", "smell gas", "no AC", "furnace out", "Help, it's an emergency"])("%j → urgent", async (msg) => {
    expect(await urgencyOf(msg)).toBe("emergency");
  });

  it.each(["No access to the attic, please call ahead", "Not an emergency, annual tune-up", "not urgent, just a quote for a new thermostat"])("%j → normal", async (msg) => {
    expect(await urgencyOf(msg)).toBe("normal");
  });
});
