"use server";
import { AiError, askForEmail, emailAiReady } from "@/lib/ai/claude";
import { requireOperator } from "@/lib/ops";
import { getCompany, getSettings } from "@/lib/sales/data";
import { findFacts, sameBusiness } from "@/lib/sales/email-facts";
import { AI_SCHEMA, aiPrompt, aiSystemFor, assembleEmail, checkOpening, openingFromFacts, type WrittenEmail } from "@/lib/sales/email-writer";
import { localDate } from "@/lib/sales/model";
import { readSiteText, type SiteText } from "@/lib/sales/website";

export type WriteResult = { ok: true; email: WrittenEmail } | { ok: false; text: string };

const WHY: Record<NonNullable<SiteText["why"]>, string> = {
  robots: "Their website asks programs not to read it, so ENQOR didn't. Open it yourself and use a template.",
  refused: "Their website turned ENQOR away. Open it yourself and use a template.",
  down: "Their website didn't answer. Try again later, or use a template.",
};

/** Drafts a first email from the company's own website. Saves nothing and sends nothing. */
export async function writeEmailAction(id: string, withAi: boolean): Promise<WriteResult> {
  await requireOperator();
  const c = await getCompany(id);
  if (!c) return { ok: false, text: "Unknown company." };
  if (!c.website) return { ok: false, text: "Add their website under Details first." };
  const [s, site] = await Promise.all([getSettings(), readSiteText(c.website)]);
  if (!site.ok) return { ok: false, text: site.why ? WHY[site.why] : "That website address doesn't look right. Check it under Details." };

  const found = findFacts(site.pages, c.name);
  const moved = site.movedTo && !sameBusiness(c.name, site.movedTo) ? site.movedTo : null;
  const rules = openingFromFacts(c, found, Number(localDate(new Date(), "America/Chicago").slice(5, 7)));
  if (!withAi || !emailAiReady()) return { ok: true, email: assembleEmail(c, rules, found, s, "rules", moved) };

  let opening: ReturnType<typeof checkOpening> = null;
  let problem = "The AI's version said something that isn't on their website, so this one was built from the facts instead.";
  try {
    opening = checkOpening(await askForEmail({ system: aiSystemFor(c), user: aiPrompt(c, site.pages), schema: AI_SCHEMA }), c, site.pages);
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    problem = "The AI didn't answer, so this one was built from the facts on their website.";
  }
  if (opening) return { ok: true, email: assembleEmail(c, opening, found, s, "ai", moved) };
  const email = assembleEmail(c, rules, found, s, "rules", moved);
  return { ok: true, email: { ...email, notes: [problem, ...email.notes] } };
}
