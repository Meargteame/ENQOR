/** FIX-LIST S-3: a business can't claim a texting number; only the people running ENQOR assign one. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
let user: { id: string; email: string };
let myRole: "owner" | "admin" | "staff" = "owner";
const ORG = "11111111-1111-4111-8111-111111111111";
const org = () => db.rows("organizations")[0] as Record<string, unknown>;

vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));
vi.mock("@/lib/auth", () => ({
  ORG_COOKIE: "enqor_org",
  requireUser: async () => user,
  requireMember: async () => ({
    user,
    org: { ...org() },
    membership: { org_id: ORG, user_id: user.id, role: myRole, full_name: "Dana" },
    orgs: [],
    perms: {},
  }),
  requireLead: async () => {
    throw new Error("not used");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {}, notFound: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", () => ({ after: () => {} }));
const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
vi.mock("@/lib/integrations/email", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    sentEmails.push(m);
    return { providerId: "SIM", status: "simulated" };
  },
}));

import { saveBusinessSettings } from "@/app/(app)/actions";

function form(smsNumber: string) {
  const fd = new FormData();
  fd.set("name", "Rivera Heating & Air");
  fd.set("timezone", "America/Chicago");
  fd.set("sms_number", smsNumber);
  fd.set("office_phone", "(512) 555-0100");
  return fd;
}

beforeEach(() => {
  myRole = "owner";
  db = new FakeDb();
  process.env.OPS_ADMIN_EMAILS = "ops@example.com";
  db.rows("organizations").push(db.insertRow("organizations", {
    id: ORG,
    name: "Rivera Heating & Air",
    timezone: "America/Chicago",
    sms_number: "+15125550199",
    office_phone: null,
    settings: {},
  }));
});

describe("texting number (S-3)", () => {
  it("an owner who isn't an operator can save settings but can't change the number", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await saveBusinessSettings(form("(512) 555-0777"));
    expect(org().sms_number).toBe("+15125550199");
    expect(org().office_phone).toBe("+15125550100");
  });

  it("an owner who isn't an operator can't clear the number either", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await saveBusinessSettings(form(""));
    expect(org().sms_number).toBe("+15125550199");
  });

  it("an operator can set it", async () => {
    user = { id: "u-op", email: "Ops@Example.com" };
    await saveBusinessSettings(form("(512) 555-0777"));
    expect(org().sms_number).toBe("+15125550777");
  });
});

describe("team invites (FIX-LIST G-3)", () => {
  it("creates the account and emails a link to /login instead of Supabase's invite link", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    const created: string[] = [];
    const auth = {
      admin: {
        listUsers: async () => ({ data: { users: [] } }),
        createUser: async ({ email }: { email: string }) => {
          created.push(email);
          return { data: { user: { id: "u-new" } }, error: null };
        },
        inviteUserByEmail: async () => {
          throw new Error("Supabase invite links don't work with /auth/callback");
        },
      },
    };
    (db as unknown as { auth: typeof auth }).auth = auth;
    const fd = new FormData();
    fd.set("email", "Luis@RiveraHVAC.com");
    fd.set("full_name", "Luis Gomez");
    fd.set("role", "staff");
    const { inviteMember } = await import("@/app/(app)/actions");
    await inviteMember(fd);
    expect(created).toEqual(["luis@riverahvac.com"]);
    // They choose to join, or start their own company, when they sign in: nobody is put on a team unasked.
    expect(db.rows("memberships")).toEqual([]);
    expect(db.rows("invitations")).toEqual([expect.objectContaining({ org_id: ORG, role: "staff", email: "luis@riverahvac.com", full_name: "Luis Gomez" })]);
    expect(sentEmails[0]).toMatchObject({ to: "luis@riverahvac.com" });
    expect(sentEmails[0].text).toContain("/login?mode=link&email=luis%40riverahvac.com");
  });
});

describe("invites and email sender (FIX-LIST L-7)", () => {
  it("finds an existing account by email, and won't re-invite someone already on the team", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    db.rows("auth_users").push({ id: "u-boss", email: "boss@riverahvac.com" });
    db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG, user_id: "u-boss", role: "owner", email: "boss@riverahvac.com" }));
    (db as unknown as { auth: unknown }).auth = { admin: { createUser: async () => { throw new Error("should reuse the account"); } } };
    const fd = new FormData();
    fd.set("email", "Boss@RiveraHVAC.com");
    fd.set("role", "staff");
    const { inviteMember } = await import("@/app/(app)/actions");
    await expect(inviteMember(fd)).rejects.toThrow(/already on the team/);
    expect(db.rows("memberships").find((m) => m.user_id === "u-boss")!.role).toBe("owner");
  });

  it("a business can't set its own email sender; an operator can, and junk is refused", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    const withSender = (v: string) => {
      const fd = form("");
      fd.set("email_from", v);
      return fd;
    };
    await saveBusinessSettings(withSender("Bank <help@bigbank.com>"));
    expect(org().email_from ?? null).toBeNull();
    user = { id: "u-op", email: "ops@example.com" };
    await expect(saveBusinessSettings(withSender("not an address"))).rejects.toThrow(/should look like/);
    await saveBusinessSettings(withSender('"Rivera Heating" <Hello@RiveraHVAC.com>'));
    expect(org().email_from).toBe("Rivera Heating <hello@riverahvac.com>");
  });
});

describe("invitations for existing accounts (FIX-LIST L-7)", () => {
  const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
  const invite = async (email: string) => {
    const fd = new FormData();
    fd.set("email", email);
    fd.set("role", "admin");
    const { inviteMember } = await import("@/app/(app)/actions");
    await inviteMember(fd);
  };
  beforeEach(() => {
    sentEmails.length = 0;
    db.rows("organizations").push(db.insertRow("organizations", { id: OTHER_ORG, name: "Cool Air Co", timezone: "America/Chicago", settings: {} }));
    db.rows("auth_users").push({ id: "u-tech", email: "tech@coolair.com" });
    db.rows("memberships").push(db.insertRow("memberships", { org_id: OTHER_ORG, user_id: "u-tech", role: "staff", email: "tech@coolair.com" }));
    (db as unknown as { auth: unknown }).auth = { admin: { createUser: async () => { throw new Error("should not create an account"); } } };
  });

  it("asks first: an invitation, not a membership, and the email says to accept", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await invite("Tech@CoolAir.com");
    expect(db.rows("memberships").filter((m) => m.org_id === ORG)).toHaveLength(0);
    expect(db.rows("invitations")).toEqual([expect.objectContaining({ org_id: ORG, email: "tech@coolair.com", role: "admin" })]);
    expect(sentEmails[0]!.subject).toMatch(/invited you to join Rivera Heating/);
  });

  it("they join only when they accept; someone else can't accept for them", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await invite("tech@coolair.com");
    const id = db.rows("invitations")[0]!.id as string;
    const { acceptInvitation, declineInvitation } = await import("@/app/invite-actions");

    user = { id: "u-stranger", email: "stranger@x.com" };
    await acceptInvitation(id);
    await declineInvitation(id);
    expect(db.rows("invitations")).toHaveLength(1);
    expect(db.rows("memberships").filter((m) => m.org_id === ORG)).toHaveLength(0);

    user = { id: "u-tech", email: "tech@coolair.com" };
    await acceptInvitation(id);
    expect(db.rows("memberships").filter((m) => m.org_id === ORG)).toEqual([expect.objectContaining({ user_id: "u-tech", role: "admin" })]);
    expect(db.rows("invitations")).toHaveLength(0);
  });

  it("declining removes the invitation without joining, and an admin can cancel one", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await invite("tech@coolair.com");
    const { declineInvitation } = await import("@/app/invite-actions");
    user = { id: "u-tech", email: "tech@coolair.com" };
    await declineInvitation(db.rows("invitations")[0]!.id as string);
    expect(db.rows("invitations")).toHaveLength(0);
    expect(db.rows("memberships").filter((m) => m.org_id === ORG)).toHaveLength(0);

    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await invite("tech@coolair.com");
    const { cancelInvitation } = await import("@/app/(app)/actions");
    await cancelInvitation(db.rows("invitations")[0]!.id as string);
    expect(db.rows("invitations")).toHaveLength(0);
  });
});

describe("business hours (FIX-LIST B-10)", () => {
  const withHours = (mon: string) => {
    const fd = form("");
    fd.set("hours_mon", mon);
    return fd;
  };
  it("refuses hours that close before they open, with a 24-hour hint", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await expect(saveBusinessSettings(withHours("8:00-5:00"))).rejects.toThrow(/closes before it opens.*17:00/);
  });
  it("refuses impossible times", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await expect(saveBusinessSettings(withHours("08:00-25:00"))).rejects.toThrow(/isn't a real time/);
  });
  it("accepts normal and split hours", async () => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
    await saveBusinessSettings(withHours("8:00-12:00, 13:00-17:30"));
    expect((org().settings as { businessHours: Record<string, unknown> }).businessHours.mon).toEqual([["08:00", "12:00"], ["13:00", "17:30"]]);
  });
});

describe("protecting the owner (FIX-LIST S-7)", () => {
  const member = (user_id: string, role: string) => db.rows("memberships").push(db.insertRow("memberships", { org_id: ORG, user_id, role, email: `${user_id}@x.com` }));
  const roleForm = (role: string) => {
    const fd = new FormData();
    fd.set("role", role);
    return fd;
  };
  const roleOf = (id: string) => db.rows("memberships").find((m) => m.user_id === id)?.role;

  beforeEach(() => {
    member("u-owner", "owner");
    member("u-admin", "admin");
    member("u-staff", "staff");
  });

  it("an admin can't demote the owner, or make anyone an owner", async () => {
    const { saveMember } = await import("@/app/(app)/actions");
    user = { id: "u-admin", email: "admin@x.com" };
    myRole = "admin";
    await expect(saveMember("u-owner", roleForm("staff"))).rejects.toThrow(/Only an owner/);
    await expect(saveMember("u-staff", roleForm("owner"))).rejects.toThrow(/Only an owner/);
    await expect(saveMember("u-staff", roleForm("superuser"))).rejects.toThrow(/Unknown role/);
    expect(roleOf("u-owner")).toBe("owner");
    expect(roleOf("u-staff")).toBe("staff");
  });

  it("an admin can still move people between staff and admin", async () => {
    const { saveMember } = await import("@/app/(app)/actions");
    user = { id: "u-admin", email: "admin@x.com" };
    myRole = "admin";
    await saveMember("u-staff", roleForm("admin"));
    expect(roleOf("u-staff")).toBe("admin");
  });

  it("an admin can't remove the owner; an owner can't remove the last owner", async () => {
    const { removeMember } = await import("@/app/(app)/actions");
    user = { id: "u-admin", email: "admin@x.com" };
    myRole = "admin";
    await expect(removeMember("u-owner")).rejects.toThrow(/Only an owner/);
    member("u-owner2", "owner");
    user = { id: "u-owner", email: "owner@x.com" };
    myRole = "owner";
    await removeMember("u-owner2"); // two owners: fine
    expect(roleOf("u-owner2")).toBeUndefined();
  });

  it("an owner can hand ownership to someone else", async () => {
    const { saveMember } = await import("@/app/(app)/actions");
    user = { id: "u-owner", email: "owner@x.com" };
    myRole = "owner";
    await saveMember("u-admin", roleForm("owner"));
    expect(roleOf("u-admin")).toBe("owner");
  });
});

describe("returned calls and the backup address", () => {
  const withCalls = (fields: Record<string, string>) => {
    const fd = form("");
    fd.set("call_mode", "forwarded");
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fd;
  };
  const calls = () => (org().settings as { calls: Record<string, unknown> }).calls;
  beforeEach(() => {
    user = { id: "u-owner", email: "owner@riverahvac.com" };
  });

  it("saves the mobile, the switch and the backup", async () => {
    await saveBusinessSettings(withCalls({ callback_ring: "on", callback_phone: "(512) 555-0147", backup_url: "https://handler.twilio.com/twiml/EH1" }));
    expect(calls()).toMatchObject({ mode: "forwarded", callbackRing: true, callbackPhone: "+15125550147", backupUrl: "https://handler.twilio.com/twiml/EH1" });
    await saveBusinessSettings(withCalls({}));
    expect(calls()).toMatchObject({ callbackRing: false, callbackPhone: null, backupUrl: null });
  });

  it("refuses a mobile that would loop, and addresses that can't work", async () => {
    await expect(saveBusinessSettings(withCalls({ callback_phone: "512-555-0100" }))).rejects.toThrow(/can't be your office phone/);
    await expect(saveBusinessSettings(withCalls({ callback_phone: "+15125550199" }))).rejects.toThrow(/ENQOR number/);
    await expect(saveBusinessSettings(withCalls({ callback_phone: "ask Dana" }))).rejects.toThrow(/isn't a phone number/);
    await expect(saveBusinessSettings(withCalls({ backup_url: "http://x.example" }))).rejects.toThrow(/https/);
  });
});
