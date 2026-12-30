/** Setting up a company: the steps, who may do them, and what's left afterwards. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
let user: { id: string; email: string; user_metadata: Record<string, unknown> };
let created = 0;
const jar = new Map<string, string>();
const gone = (to: string) => Object.assign(new Error(`NEXT_REDIRECT ${to}`), { to });

vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("@/lib/supabase/server", () => ({
  userDb: async () => ({
    auth: { updateUser: async ({ data }: { data: Record<string, unknown> }) => ((user.user_metadata = { ...user.user_metadata, ...data }), { error: null }) },
    rpc: async (_: string, p: { p_name: string; p_timezone: string }) => {
      created++;
      const org = db.insertRow("organizations", { name: p.p_name, timezone: p.p_timezone });
      db.rows("organizations").push(org);
      db.rows("memberships").push(db.insertRow("memberships", { org_id: org.id, user_id: user.id, role: "owner", email: user.email, on_call: true }));
      return { data: org.id, error: null };
    },
  }),
}));
vi.mock("@/lib/auth", () => ({
  ORG_COOKIE: "enqor_org",
  requireUser: async () => user,
  myOrgs: async () =>
    db.rows("memberships").filter((m) => m.user_id === user.id).map((m) => ({ ...m, organizations: { ...db.rows("organizations").find((o) => o.id === m.org_id)! } })),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw gone(to); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => jar.set(k, v) }) }));
const invites: string[] = [];
vi.mock("@/lib/team-invites", () => ({ inviteTeammate: async (_: unknown, p: { email: string }) => (invites.push(p.email), { email: p.email, emailFailed: false }) }));

import { hideSetupList, leaveSetup, saveCompany, saveHours, savePhones, saveTeam, saveYou } from "@/app/onboarding/actions";
import { advance, cleanWebsite, companyInSetup, setupTodos } from "@/lib/setup";

const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
/** Where a step sends the person, or the problem it shows. */
const run = async (p: Promise<{ error?: string } | void>) => {
  try {
    return (await p)?.error ?? "nothing";
  } catch (e) {
    if ((e as { to?: string }).to) return (e as { to: string }).to;
    throw e;
  }
};
const org = () => db.rows("organizations")[0];
const me = () => db.rows("memberships")[0];
const company = () => run(saveCompany({}, form({ name: "Rivera Heating & Air", timezone: "America/Chicago", trade: "hvac", team_size: "2-5", website: "riverahvac.com" })));

beforeEach(() => {
  db = new FakeDb();
  user = { id: "u1", email: "dana@riverahvac.com", user_metadata: {} };
  created = 0;
  jar.clear();
  invites.length = 0;
});

describe("the setup steps", () => {
  it("takes a new customer from their name to a company that's ready", async () => {
    expect(await run(saveYou({}, form({ full_name: "Dana Rivera", phone: "(512) 555-0100", job: "owner" })))).toBe("/onboarding?step=company");
    expect(await company()).toBe("/onboarding?step=hours");
    expect(org()).toMatchObject({ name: "Rivera Heating & Air", timezone: "America/Chicago", settings: { setup: { step: "hours" }, profile: { trade: "hvac", website: "https://riverahvac.com" } } });
    expect(me()).toMatchObject({ full_name: "Dana Rivera", phone: "+15125550100", role: "owner" });
    expect(jar.get("enqor_org")).toBe(org().id);

    const id = String(org().id);
    expect(await run(saveHours({}, form({ org: id, hours_mon: "07:00-16:00", hours_sat: "" })))).toBe("/onboarding?step=phones");
    expect(org().settings.businessHours.mon).toEqual([["07:00", "16:00"]]);
    expect(org().settings.businessHours.tue).toEqual([]);
    expect(me().on_call).toBe(false);

    expect(await run(savePhones({}, form({ org: id, office_phone: "512 555 0199", call_mode: "forwarded" })))).toBe("/onboarding?step=team");
    expect(org()).toMatchObject({ office_phone: "+15125550199", settings: { calls: { mode: "forwarded" } } });

    expect(await run(saveTeam({}, form({ org: id, email: ["Luis@riverahvac.com", "", "luis@riverahvac.com"], role: ["staff", "staff", "staff"] })))).toBe("/onboarding?step=try");
    expect(invites).toEqual(["luis@riverahvac.com"]);

    expect(await run(leaveSetup(form({ org: id })))).toBe("/leads");
    expect(org().settings.setup.step).toBe("done");
    expect(org().settings.profile.trade).toBe("hvac");
  });

  it("only the name, company name and time zone are needed; the rest can be skipped or left", async () => {
    await run(saveYou({}, form({ full_name: "Dana" })));
    await run(saveCompany({}, form({ name: "Rivera" })));
    const id = String(org().id);
    expect(await run(saveHours({}, form({ org: id, skip: "1" })))).toBe("/onboarding?step=phones");
    expect(await run(savePhones({}, form({ org: id, skip: "1" })))).toBe("/onboarding?step=team");
    expect(org().office_phone ?? null).toBeNull();
    expect(await run(leaveSetup(form({ org: id, later: "1" })))).toBe("/leads");
    expect(org().settings.setup).toEqual({ step: "team", later: true });
  });

  it("says what to fix instead of guessing", async () => {
    expect(await run(saveYou({}, form({ full_name: "" })))).toContain("your name");
    expect(await run(saveYou({}, form({ full_name: "Dana", phone: "555" })))).toContain("isn't a phone number");
    expect(await run(saveCompany({}, form({ name: "" })))).toContain("company's name");
    expect(await run(saveCompany({}, form({ name: "Rivera", website: "not a site" })))).toContain("isn't a web address");
    expect(created).toBe(0);
    await company();
    const id = String(org().id);
    expect(await run(saveHours({}, form({ org: id, hours_mon: "17:00-08:00" })))).toContain("closes before it opens");
    expect(await run(saveHours({}, form({ org: id })))).toContain("Open at least one day");
    expect(await run(savePhones({}, form({ org: id, office_phone: "" })))).toContain("office number");
    expect(await run(saveTeam({}, form({ org: id, email: ["ok@x.com", "nope"], role: ["staff", "staff"] })))).toContain("isn't an email address");
    expect(invites).toEqual([]);
    expect(org().settings.setup.step).toBe("hours");
  });

  it("going back in the browser changes the company instead of making a second one", async () => {
    await company();
    await run(saveHours({}, form({ org: String(org().id), skip: "1" })));
    expect(await run(saveCompany({}, form({ name: "Rivera HVAC", timezone: "America/Denver" })))).toBe("/onboarding?step=hours");
    expect(created).toBe(1);
    expect(org()).toMatchObject({ name: "Rivera HVAC", settings: { setup: { step: "phones" } } });
  });

  it("someone who already has a company can start another", async () => {
    await company();
    await run(leaveSetup(form({ org: String(org().id) })));
    expect(await run(saveCompany({}, form({ name: "Second Air", new: "1" })))).toBe("/onboarding?step=hours");
    expect(db.rows("organizations").map((o) => o.name)).toEqual(["Rivera Heating & Air", "Second Air"]);
    expect(jar.get("enqor_org")).toBe(db.rows("organizations")[1].id);
  });
});

describe("whose company it is", () => {
  it("nobody can change a company that isn't theirs, one they only work for, or one that's finished", async () => {
    await company();
    const id = String(org().id);
    const change = () => run(savePhones({}, form({ org: id, office_phone: "5125550123" })));
    user = { id: "stranger", email: "x@x.com", user_metadata: {} };
    expect(await change()).toBe("/onboarding");
    db.rows("memberships").push(db.insertRow("memberships", { org_id: id, user_id: "stranger", role: "staff" }));
    expect(await change()).toBe("/onboarding");
    await hideSetupList(id);
    expect(org().settings.setup.hideList).toBeUndefined();
    user = { id: "u1", email: "dana@riverahvac.com", user_metadata: {} };
    await run(leaveSetup(form({ org: id })));
    expect(await change()).toBe("/onboarding");
    expect(org().office_phone ?? null).toBeNull();
  });

  it("goes on with the open company first, and never one the person only works for", () => {
    const m = (id: string, role: "owner" | "admin" | "staff", step: "hours" | "done") => ({ org_id: id, role, organizations: { settings: { setup: { step } } } }) as never as Parameters<typeof companyInSetup>[0][number];
    expect(companyInSetup([m("a", "staff", "hours")], "a")).toBeUndefined();
    expect(companyInSetup([m("a", "owner", "done"), m("b", "owner", "hours")], "a")?.org_id).toBe("b");
    expect(companyInSetup([m("a", "owner", "hours"), m("b", "owner", "hours")], "b")?.org_id).toBe("b");
  });
});

describe("what's left", () => {
  const base = { office_phone: null, sms_number: null, settings: { setup: { step: "done" as const } } };
  const left = (o: Parameters<typeof setupTodos>[0], f = { calls: 0, team: 1, imported: false }) => setupTodos(o, f).filter((t) => !t.done).map((t) => t.key);

  it("lists what still has to happen before calls are caught", () => {
    expect(left(base)).toEqual(["office", "number", "texting", "call", "team", "customers", "reviews"]);
    expect(left({ office_phone: "+15125550199", sms_number: "+15125550100", settings: { setup: { step: "done" }, texting: { live: true }, profile: { teamSize: "1" }, reviews: { enabled: true, url: "https://g.page/r/x", delayHours: 3 } } }, { calls: 1, team: 1, imported: true })).toEqual([]);
  });

  it("texting isn't called approved before there's a number, and older companies have no steps to finish", () => {
    expect(left({ ...base, settings: { setup: { step: "done" }, texting: { live: true } } })).toContain("texting");
    expect(setupTodos({ ...base, settings: {} }, { calls: 0, team: 1, imported: false }).map((t) => t.key)).not.toContain("steps");
  });
});

it("steps only go forward, and web addresses are tidied", () => {
  expect(advance({ step: "try" }, "phones").step).toBe("try");
  expect(advance(undefined, "phones").step).toBe("phones");
  expect(cleanWebsite("RiveraHVAC.com/")).toBe("https://riverahvac.com");
  for (const bad of ["javascript:alert(1)", "rivera", "http://a:b@x.com", "ftp://x.com"]) expect(cleanWebsite(bad)).toBeNull();
});
