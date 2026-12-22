import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPLATES, addDays, cleanInput, csvToCompanies, daysBetween, digestText, dueState, fillTemplate, firstName, fromHtmlBackup,
  gmailUrl, localDate, localHour, parseCsv, quickLogPatch, sameCompany, stagePatch,
} from "@/lib/sales/model";
import { mapPlace } from "@/lib/sales/places";
import { DEFAULT_TASKS, TASK_SECTIONS } from "@/lib/sales/tasks";

const none = { pilot_start: null, paid_since: null };

describe("sales CRM dates", () => {
  it("uses the operator's timezone for today and the hour", () => {
    const at = new Date("2026-12-19T22:30:00Z"); // 01:30 next day in Addis Ababa (UTC+3)
    expect(localDate(at, "Africa/Addis_Ababa")).toBe("2026-12-20");
    expect(localHour(at, "Africa/Addis_Ababa")).toBe(1);
    expect(localDate(at, "Not/AZone")).toBe("2026-12-19");
  });
  it("adds days across months and counts days between", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetween("2026-12-19", "2027-01-18")).toBe(30);
  });
  it("only open companies are due", () => {
    expect(dueState({ stage: "emailed", next_date: "2026-12-18" }, "2026-12-19")).toBe("late");
    expect(dueState({ stage: "emailed", next_date: "2026-12-19" }, "2026-12-19")).toBe("today");
    expect(dueState({ stage: "emailed", next_date: "2026-12-25" }, "2026-12-19")).toBe("later");
    expect(dueState({ stage: "lost", next_date: "2026-12-18" }, "2026-12-19")).toBeNull();
    expect(dueState({ stage: "paying", next_date: "2026-12-18" }, "2026-12-19")).toBeNull();
  });
});

describe("stage changes", () => {
  it("moving to the first month sets no dates: they count from the day texting goes live", () => {
    expect(stagePatch({ stage: "call_booked", ...none }, "pilot", "2026-12-19")).toEqual({ stage: "pilot" });
  });
  it("the emails quote the one offer, and none still promises a free month or an old price", () => {
    const all = DEFAULT_TEMPLATES.map((t) => `${t.subject} ${t.body}`).join(" ");
    expect(all).toContain("$299 a month");
    expect(all).toContain("at least 10 calls");
    expect(all).not.toMatch(/free 30|30 days free|\$99|\$149|pilot|Twilio|setup call/i);
  });
  it("paying sets paid_since and clears the next step; lost clears it too", () => {
    expect(stagePatch({ stage: "pilot", ...none }, "paying", "2026-12-19")).toMatchObject({ paid_since: "2026-12-19", next_date: null });
    expect(stagePatch({ stage: "emailed", ...none }, "lost", "2026-12-19")).toMatchObject({ stage: "lost", next_date: null });
  });
  it("quick logs move forward and set the follow-up date", () => {
    expect(quickLogPatch({ stage: "prospect", ...none }, "email", "2026-12-19", 4)).toEqual({ stage: "emailed", next_date: "2026-12-23" });
    expect(quickLogPatch({ stage: "emailed", ...none }, "followup", "2026-12-19", 4)).toEqual({ stage: "followed_up", next_date: "2026-12-26" });
    expect(quickLogPatch({ stage: "followed_up", ...none }, "reply", "2026-12-19", 4)).toEqual({ stage: "replied", next_date: "2026-12-19" });
    expect(quickLogPatch({ stage: "replied", ...none }, "meeting", "2026-12-19", 4)).toEqual({ stage: "call_booked" });
  });
  it("quick logs never move a company backwards or out of lost", () => {
    expect(quickLogPatch({ stage: "paying", ...none }, "email", "2026-12-19", 4)).not.toHaveProperty("stage");
    expect(quickLogPatch({ stage: "lost", ...none }, "reply", "2026-12-19", 4)).not.toHaveProperty("stage");
    expect(quickLogPatch({ stage: "pilot", ...none }, "call", "2026-12-19", 4)).toEqual({});
  });
});

describe("templates", () => {
  const s = { your_name: "Sam", address: "PO Box 1, Austin TX", youtube: "https://youtu.be/x" };
  it("fills every variable", () => {
    const out = fillTemplate("Hi {First name} at {Company} in {City}. {YouTube link} — {Your name}, {Your mailing address}", { name: "Cool Air", owner_name: "Mike Ross", city: "Austin" }, s);
    expect(out).toBe("Hi Mike at Cool Air in Austin. https://youtu.be/x — Sam, PO Box 1, Austin TX");
  });
  it("greets 'there' with no owner and leaves unset settings visible", () => {
    expect(firstName(null)).toBe("there");
    expect(fillTemplate("{Your mailing address}", { name: "A", owner_name: null, city: null }, { your_name: null, address: null, youtube: null })).toBe("{Your mailing address}");
  });
  it("builds an encoded Gmail compose link", () => {
    const u = new URL(gmailUrl("a@b.com", "hi & bye", "line1\nline2"));
    expect(u.searchParams.get("to")).toBe("a@b.com");
    expect(u.searchParams.get("su")).toBe("hi & bye");
    expect(u.searchParams.get("body")).toBe("line1\nline2");
  });
});

describe("imports", () => {
  it("parses quoted CSV with commas, quotes and CRLF", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
  });
  it("maps Google Sheets headers and skips rows without a name", () => {
    const { rows, error } = csvToCompanies("Company Name,Owner,Email,City,ST,Google Reviews\nCool Air,Mike,MIKE@COOL.COM,Austin,TX,42\n,Nobody,x@y.com,,,\n");
    expect(error).toBeUndefined();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Cool Air", owner_name: "Mike", email: "mike@cool.com", city: "Austin", state: "TX", reviews: 42, source: "Google Maps" });
  });
  it("rejects a CSV with no company column", () => {
    expect(csvToCompanies("Email\na@b.com").error).toMatch(/Company/);
  });
  it("cleans input: never trusts an unknown stage, ignores negative numbers", () => {
    const c = cleanInput({ name: "  X  ", stage: "hacked", price: "-5", reviews: "12.6", next_date: "tomorrow" });
    expect(c).toMatchObject({ name: "X", price: null, reviews: 13, next_date: null });
    expect(c).not.toHaveProperty("stage");
  });
  it("matches duplicates by email or name, case-insensitively", () => {
    expect(sameCompany({ name: "Cool Air", email: null }, { name: " cool air ", email: null })).toBe(true);
    expect(sameCompany({ name: "A", email: "x@y.com" }, { name: "B", email: "X@Y.com" })).toBe(true);
    expect(sameCompany({ name: "A", email: null }, { name: "B", email: null })).toBe(false);
  });
  it("maps an ENQOR-CRM.html backup", () => {
    const r = fromHtmlBackup({
      companies: [{ id: "c1", name: "Cool Air", owner: "Mike", stage: "pilot", nextDate: "2026-12-20", pilot: { start: "2026-12-01", end: "2026-12-31", jobValue: 400 }, setup: { signup: true, twilio: false } }, { id: "c2" }],
      activities: [{ companyId: "c1", type: "email", text: "sent", at: "2026-12-01T10:00:00Z" }, { companyId: "c1", type: "bogus", at: "x" }],
      templates: [{ name: "T", subject: "S", body: "B" }],
      settings: { yourName: "Sam", dailyGoal: 15, followupDays: 999 },
    });
    expect(r.error).toBeUndefined();
    expect(r.companies).toHaveLength(1);
    expect(r.companies[0].input).toMatchObject({ name: "Cool Air", owner_name: "Mike", next_date: "2026-12-20" });
    expect(r.companies[0].extra).toMatchObject({ stage: "pilot", pilot_start: "2026-12-01", job_value: 400, setup: { signup: true } });
    expect(r.activities).toHaveLength(1);
    expect(r.templates[0]).toMatchObject({ name: "T", position: 0 });
    expect(r.settings).toEqual({ your_name: "Sam", daily_goal: 15 });
    expect(fromHtmlBackup({ nope: 1 }).error).toBeTruthy();
  });
});

describe("morning email", () => {
  const base = { today: "2026-12-19", late: [], dueToday: [], pilotsEnding: [], toContact: 7, dailyGoal: 10, sentYesterday: 1, link: "https://x/crm/today" };
  it("leads with follow-ups and counts overdue", () => {
    const m = digestText({ ...base, late: [{ name: "A", next_date: "2026-12-17", stage: "emailed" }], dueToday: [{ name: "B", stage: "replied" }] })!;
    expect(m.subject).toBe("ENQOR CRM: 2 follow-ups today (1 overdue)");
    expect(m.text).toContain("Overdue (1)");
    expect(m.text).toContain("https://x/crm/today");
  });
  it("nudges outreach when nothing is due", () => {
    expect(digestText(base)!.subject).toMatch(/nothing due today/);
    expect(digestText(base)!.text).toContain("1 email sent yesterday");
  });
});

describe("Google Places mapping", () => {
  it("maps a place and pulls city and state from address parts", () => {
    expect(mapPlace({
      id: "p1", displayName: { text: "Cool Air" }, formattedAddress: "1 Main St, Austin, TX", userRatingCount: 42, rating: 4.8,
      addressComponents: [{ longText: "Austin", types: ["locality"] }, { shortText: "TX", longText: "Texas", types: ["administrative_area_level_1"] }],
    })).toMatchObject({ place_id: "p1", name: "Cool Air", city: "Austin", state: "TX", reviews: 42, phone: null, website: null });
    expect(mapPlace({ displayName: { text: "x" } })).toBeNull();
  });
});

describe("task list", () => {
  it("has unique keys in known sections", () => {
    const keys = DEFAULT_TASKS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    const sections = new Set(TASK_SECTIONS.map((s) => s.id));
    for (const t of DEFAULT_TASKS) expect(sections.has(t.section)).toBe(true);
  });
});

describe("TomTom search mapping", () => {
  it("maps a POI and adds https to bare websites", async () => {
    const { mapTomTom } = await import("@/lib/sales/places");
    expect(mapTomTom({
      id: "abc", poi: { name: "Desert Air HVAC", phone: "+1 602-555-0100", url: "desertair.com" },
      address: { freeformAddress: "1 Main St, Phoenix, AZ 85001", municipality: "Phoenix", countrySubdivision: "AZ" },
    })).toMatchObject({ place_id: "tt:abc", name: "Desert Air HVAC", phone: "+1 602-555-0100", website: "https://desertair.com", city: "Phoenix", state: "AZ", reviews: null });
    expect(mapTomTom({ id: "x" })).toBeNull();
  });
  it("splits 'what in where'", async () => {
    const { splitQuery } = await import("@/lib/sales/places");
    expect(splitQuery("HVAC in Phoenix, AZ")).toEqual({ what: "HVAC", where: "Phoenix, AZ" });
    expect(splitQuery("air conditioning repair near Austin TX")).toEqual({ what: "air conditioning repair", where: "Austin TX" });
    expect(splitQuery("HVAC")).toEqual({ what: "HVAC", where: null });
  });
});

describe("email finder", () => {
  it("pulls real addresses and drops junk", async () => {
    const { extractEmails } = await import("@/lib/sales/emails");
    const html = `<a href="mailto:Info@DesertAir.com">Email</a> office&#64;desertair.com logo@2x.png
      noreply@desertair.com 8f2a9c0b1d3e4f5a6b7c@sentry.io user@example.com mike [at] desertair.com`;
    expect(extractEmails(html).sort()).toEqual(["info@desertair.com", "mike@desertair.com", "office@desertair.com"]);
  });
  it("prefers the website's own domain and role addresses", async () => {
    const { pickEmail } = await import("@/lib/sales/emails");
    expect(pickEmail(["bob@other.com", "mike@desertair.com", "info@desertair.com"], "https://www.desertair.com/")).toBe("info@desertair.com");
    expect(pickEmail(["desertairhvac@gmail.com"], "desertair.com")).toBe("desertairhvac@gmail.com");
    expect(pickEmail([], "x.com")).toBeNull();
  });
});

describe("WhatsApp links", () => {
  it("normalises US numbers", async () => {
    const { whatsappUrl } = await import("@/lib/sales/model");
    expect(whatsappUrl("+1 520-200-2016")).toBe("https://wa.me/15202002016");
    expect(whatsappUrl("(520) 200-2016")).toBe("https://wa.me/15202002016");
    expect(whatsappUrl("123")).toBeNull();
  });
});

describe("Find search terms", () => {
  it("fans HVAC searches out to common HVAC business names", async () => {
    const { searchTerms } = await import("@/lib/sales/places");
    expect(searchTerms("HVAC")).toContain("heating and cooling");
    expect(searchTerms("hvac contractors")).toContain("air conditioning");
    expect(searchTerms("Air Conditioning")).toHaveLength(6);
    expect(searchTerms("plumber")).toEqual(["plumber"]);
  });
});
