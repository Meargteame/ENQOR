import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PIPELINE_STAGES, STAGES, isToContact, matchesSearch, type Company, type Stage } from "@/lib/sales/model";

const db = vi.hoisted(() => ({ companies: [] as unknown[], deleted: [] as string[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/crm/companies",
}));
vi.mock("@/lib/ops", () => ({ requireOperator: async () => ({ email: "op@enqor.test" }), isOperator: () => true, operatorEmails: () => [] }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ email: "op@enqor.test" }) }));
vi.mock("@/lib/sales/data", () => ({
  getSettings: async () => ({ timezone: "UTC" }),
  listCompanies: async () => db.companies,
  activitiesOf: async (ids: string[]) => ids.flatMap((id) => [{ company_id: id, type: "email", body: "Subject: x", at: "2026-12-22T10:00:00Z", created_by: "op" }, { company_id: id, type: "stage", body: "Added · To contact", at: "2026-12-21T10:00:00Z", created_by: "ENQOR" }]),
  getCompany: async (id: string) => (db.companies as Company[]).find((c) => c.id === id) ?? null,
  deleteCompany: async (id: string) => { db.deleted.push(id); },
}));
vi.mock("@/app/(crm)/crm/actions", () => ({ moveStageAction: async () => {} }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const company = (n: number, name: string, stage: Stage, more: Partial<Company> = {}): Company => ({
  id: uuid(n), name, stage, owner_name: null, email: null, phone: null, website: null, city: null, state: null, reviews: null, crm: null, source: null,
  next_date: null, price: null, tags: null, notes: null, lost_reason: null, paid_since: null, pilot_start: null, pilot_end: null, baseline_missed: null,
  job_value: null, result: null, setup: {}, org_id: null, place_id: null, created_at: "2026-12-20T10:00:00Z", updated_at: "2026-12-23T10:00:00Z", ...more,
});
/** One company in every stage, named after it. */
const oneOfEach = () => STAGES.map((st, i) => company(i + 1, `Air ${st}`, st, { city: "Tulsa", email: `${st}@air.test` }));

const companiesPage = async (q: Record<string, string> = {}) => {
  const { default: Page } = await import("@/app/(crm)/crm/companies/page");
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(q) }));
};
const pipelinePage = async (q: Record<string, string> = {}) => {
  const { default: Page } = await import("@/app/(crm)/crm/pipeline/page");
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(q) }));
};
const opens = (html: string, n: number) => html.includes(`href="/crm/companies/${uuid(n)}"`);

beforeEach(() => { db.companies = oneOfEach(); db.deleted = []; });

describe("every company is on exactly one of the two pages", () => {
  it("splits the stages with none left over", () => {
    expect(PIPELINE_STAGES).toEqual(STAGES.filter((s) => s !== "prospect"));
    expect(PIPELINE_STAGES).toContain("lost");
    for (const stage of STAGES) expect(isToContact({ stage })).toBe(!PIPELINE_STAGES.includes(stage));
  });
  it("shows only who is still to contact on Companies, and everyone else, Lost included, on Pipeline", async () => {
    const [companies, pipeline] = [await companiesPage(), await pipelinePage()];
    STAGES.forEach((st, i) => {
      expect(opens(companies, i + 1), `${st} on Companies`).toBe(st === "prospect");
      expect(opens(pipeline, i + 1), `${st} on Pipeline`).toBe(st !== "prospect");
    });
    expect(companies).toContain("1 company still to contact.");
    expect(companies).toMatch(/7 more in <a[^>]*href="\/crm\/pipeline"/);
    expect(companies).not.toContain('aria-label="Stage"');
    expect(pipeline).toContain('aria-label="Lost"');
    expect(pipeline).not.toContain('aria-label="To contact"');
    expect(pipeline).toContain("To contact (1)");
  });
  it("sends old links to a stage's tab on to Pipeline", async () => {
    await expect(companiesPage({ stage: "lost" })).rejects.toThrow("redirect /crm/pipeline");
    expect(opens(await companiesPage({ stage: "prospect" }), 1)).toBe(true);
  });
});

describe("finding a company", () => {
  it("searches both pages' companies from Companies and says which are in Pipeline", async () => {
    const html = await companiesPage({ q: "tulsa" });
    expect(html).toContain("8 matches for “tulsa”.");
    STAGES.forEach((_, i) => expect(opens(html, i + 1)).toBe(true));
    expect(html).toContain("In Pipeline");
  });
  it("doesn't say nothing was found when the only match is in Pipeline", async () => {
    const html = await companiesPage({ q: "air lost" });
    expect(html).toContain("1 match for");
    expect(html).not.toContain("No company matches.");
    expect(await companiesPage({ q: "nobody" })).toContain("No company matches.");
  });
  it("narrows the Pipeline board by name, owner, email or city", async () => {
    const html = await pipelinePage({ q: "LOST@air.test" });
    expect(opens(html, STAGES.indexOf("lost") + 1)).toBe(true);
    expect(opens(html, STAGES.indexOf("emailed") + 1)).toBe(false);
    expect(html).toContain("1 match.");
    expect(matchesSearch(company(1, "Cool Air", "lost", { owner_name: "Mike Ross" }), " mike ")).toBe(true);
    expect(matchesSearch(company(1, "Cool Air", "lost"), "")).toBe(true);
  });
});

describe("the steps on a card", () => {
  it("shows the last one, with the ones before behind it", async () => {
    const html = await pipelinePage({ q: "air emailed" });
    expect(html).toMatch(/<summary[^>]*>First email sent, Dec 22<\/summary>/);
    expect(html).toContain("Dec 21: Picked from the company list");
  });
});

describe("empty pages", () => {
  it("says so when everyone has been contacted", async () => {
    db.companies = [company(1, "Cool Air", "emailed")];
    const html = await companiesPage();
    expect(html).toContain("Nobody left to contact.");
    expect(html).toContain("0 companies still to contact.");
  });
  it("says so when there are no companies, or none contacted yet", async () => {
    db.companies = [company(1, "Cool Air", "prospect")];
    expect(await pipelinePage()).toContain("Nobody here yet.");
    db.companies = [];
    expect(await companiesPage()).toContain("No companies yet.");
  });
});

describe("export and delete", () => {
  it("exports the list on the page from Companies, and everyone from Settings", async () => {
    const { GET } = await import("@/app/(crm)/crm/export/route");
    const list = await GET(new Request("https://enqor.test/crm/export?stage=prospect"));
    expect((await list.text()).trim().split("\r\n")).toHaveLength(2);
    expect(list.headers.get("Content-Disposition")).toContain("enqor-to-contact-");
    const every = await GET(new Request("https://enqor.test/crm/export"));
    expect((await every.text()).trim().split("\r\n")).toHaveLength(1 + STAGES.length);
  });
  it("goes back to the page a deleted company was on", async () => {
    const { deleteCompanyAction } = await vi.importActual<typeof import("@/app/(crm)/crm/actions")>("@/app/(crm)/crm/actions");
    const del = (n: number) => { const fd = new FormData(); fd.set("id", uuid(n)); return deleteCompanyAction(fd); };
    await expect(del(STAGES.indexOf("lost") + 1)).rejects.toThrow("redirect /crm/pipeline");
    await expect(del(1)).rejects.toThrow("redirect /crm/companies");
    expect(db.deleted).toHaveLength(2);
  });
});
