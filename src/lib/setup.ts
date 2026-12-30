import type { CompanyProfile, OrgSettings, SetupState } from "@/lib/settings";
import { resolveSettings } from "@/lib/settings";
import type { Membership, Organization } from "@/lib/types";

/** The setup steps a new customer goes through. The first two happen before the company exists. */
export const STEPS = [
  { key: "you", title: "About you", short: "You", note: "Your name and mobile" },
  { key: "company", title: "Your company", short: "Company", note: "Name, trade and time zone" },
  { key: "hours", title: "Opening hours", short: "Hours", note: "So after-hours callers get the right reply" },
  { key: "phones", title: "Your phones", short: "Phones", note: "How missed calls reach ENQOR" },
  { key: "team", title: "Your team", short: "Team", note: "Who else follows up" },
  { key: "try", title: "See it work", short: "Preview", note: "The text a missed caller gets" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

export const isStep = (v: unknown): v is StepKey => STEPS.some((s) => s.key === v);
export const stepIndex = (k: StepKey | "done") => (k === "done" ? STEPS.length : STEPS.findIndex((s) => s.key === k));

/** The step after `k`, or "done". */
export function nextStep(k: "company" | "hours" | "phones" | "team" | "try"): SetupState["step"] {
  return (STEPS[stepIndex(k) + 1]?.key ?? "done") as SetupState["step"];
}

/** Saving an earlier step again never moves someone back. */
export function advance(setup: SetupState | undefined, to: SetupState["step"]): SetupState {
  const now = setup?.step ?? "hours";
  return { ...setup, step: stepIndex(to) > stepIndex(now) ? to : now };
}

export const inSetup = (org: Pick<Organization, "settings">) => Boolean(org.settings?.setup && org.settings.setup.step !== "done");

type Mine = Pick<Membership, "org_id" | "role"> & { organizations: Organization };

/** The company this person is still setting up: the one they have open if possible. Never one they only work for. */
export function companyInSetup<M extends Mine>(orgs: M[], selectedId?: string): M | undefined {
  const open = orgs.filter((o) => o.role !== "staff" && inSetup(o.organizations));
  return open.find((o) => o.org_id === selectedId) ?? open.find((o) => o.role === "owner");
}

export const TRADES: Array<[string, string]> = [
  ["hvac", "Heating and cooling"],
  ["hvac_plumbing", "Heating, cooling and plumbing"],
  ["plumbing", "Plumbing"],
  ["electrical", "Electrical"],
  ["other", "Another home service"],
];
export const TEAM_SIZES: Array<[string, string]> = [
  ["1", "Just me"],
  ["2-5", "2 to 5 people"],
  ["6-15", "6 to 15 people"],
  ["16-50", "16 to 50 people"],
  ["51+", "More than 50"],
];
export const JOBS: Array<[string, string]> = [
  ["owner", "Owner"],
  ["office", "Office manager"],
  ["dispatch", "Dispatcher"],
  ["marketing", "Marketing"],
  ["other", "Something else"],
];

/** "riverahvac.com" → "https://riverahvac.com". Null when it isn't a web address. */
export function cleanWebsite(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(u.protocol) && !u.username && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname) ? u.toString().replace(/\/$/, "").slice(0, 200) : null;
  } catch {
    return null;
  }
}

/** Only known choices are kept; free text is trimmed. */
export function cleanProfile(p: Record<keyof CompanyProfile, string | null>): CompanyProfile {
  return {
    trade: TRADES.some(([k]) => k === p.trade) ? p.trade : null,
    teamSize: TEAM_SIZES.some(([k]) => k === p.teamSize) ? p.teamSize : null,
    website: cleanWebsite(p.website),
    address: p.address?.trim().slice(0, 200) || null,
  };
}

export type Todo = { key: string; title: string; note: string; href: string; action: string; done: boolean };

/** What's left before ENQOR catches this business's calls, in the order it has to happen. */
export function setupTodos(org: Pick<Organization, "office_phone" | "sms_number" | "settings">, facts: { calls: number; team: number; imported: boolean }): Todo[] {
  const s: OrgSettings = resolveSettings(org.settings);
  const forwards = s.calls.mode === "forwarded";
  const todos: Todo[] = [
    { key: "steps", title: "Finish the setup steps", note: "Hours, phones and your team.", href: "/onboarding", action: "Continue", done: !inSetup(org) },
    { key: "office", title: "Add your office phone", note: "The number your customers call today.", href: "/settings#business", action: "Add it", done: Boolean(org.office_phone) },
    { key: "number", title: "Connect your ENQOR number", note: "The number ENQOR answers and texts from.", href: "/integrations", action: "Connect", done: Boolean(org.sms_number) },
    {
      key: "texting",
      title: "Get texting approved",
      note: "US phone companies approve every business first. It usually takes 1 to 3 weeks.",
      href: "/settings#calls",
      action: "See how",
      done: Boolean(org.sms_number) && s.texting.live,
    },
    {
      key: "call",
      title: forwards ? "Forward your missed calls" : "Get your first call",
      note: forwards ? "Dial one code on your office phone, then call it and let it ring." : "Call your ENQOR number and let it ring to see it work.",
      href: "/settings#calls",
      action: forwards ? "Get the code" : "See how",
      done: facts.calls > 0,
    },
    { key: "team", title: "Invite your team", note: "So more than one person can call back.", href: "/settings#team", action: "Invite", done: facts.team > 1 || s.profile?.teamSize === "1" },
    { key: "customers", title: "Bring in your customers", note: "Upload the list you have, so ENQOR knows who's calling.", href: "/customers/import", action: "Import", done: facts.imported },
    { key: "reviews", title: "Add your review link", note: "ENQOR asks for a review after a finished visit.", href: "/settings#reviews", action: "Add it", done: Boolean(s.reviews.url) },
  ];
  // Businesses made before the setup steps existed never had them to finish.
  return org.settings?.setup ? todos : todos.filter((t) => t.key !== "steps");
}
