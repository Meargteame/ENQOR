"use server";
import { headers } from "next/headers";
import { withinRateLimit } from "@/lib/http/rate-limit";
import { env } from "@/lib/env";
import { sendEmail } from "@/lib/integrations/email";
import { captureError } from "@/lib/monitoring";
import { planOf, planTag, usd, yearlyPerMonth, yearlyTotal } from "@/lib/offer";
import { operatorEmails } from "@/lib/ops";
import * as sales from "@/lib/sales/data";
import { cleanInput, localDate } from "@/lib/sales/model";
import { formatUsPhone, isTextableNumber, normalizeEmail, normalizePhone } from "@/lib/workflows/rules";

export type StartResult = { ok?: boolean; problem?: string; at?: number };

/** "Get started" on the site: the company lands in the CRM and the operator gets an email. No account is made. */
export async function requestCallAction(_prev: StartResult, fd: FormData): Promise<StartResult> {
  const t = (k: string, max: number) => String(fd.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const say = (problem: string): StartResult => ({ problem, at: Date.now() });
  // A box people can't see. Only a robot fills it in, and it's told all is well.
  if (t("website_url", 200)) return { ok: true, at: Date.now() };

  const name = t("name", 80), company = t("company", 120), email = normalizeEmail(t("email", 200)), phone = normalizePhone(t("phone", 40)), note = t("note", 500);
  if (!name || !company) return say("Please add your name and your company's name.");
  if (!email) return say("Please check the email address.");
  if (!isTextableNumber(phone)) return say("Please add a US phone number with its area code.");

  // Chosen on the pricing page, if they came from there. Only a plan we sell counts.
  const plan = planOf(t("plan", 20)), yearly = t("billing", 20) === "yearly";
  const wants = plan ? `\nPlan: ${plan.name}, ${yearly ? `paid yearly, ${usd(yearlyTotal(plan))} a year` : `${usd(plan.monthly)} a month`}` : "";

  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  if (!(await withinRateLimit(`start:${ip}`, 5, 3600)) || !(await withinRateLimit("start:all", 60, 3600))) return say("That's a lot of requests from here. Please try again in an hour.");

  try {
    const input = cleanInput({ name: company, owner_name: name, email, phone: formatUsPhone(phone!), source: "Website", stage: "replied", ...(plan ? { price: yearly ? yearlyPerMonth(plan) : plan.monthly, tags: planTag(plan, yearly) } : {}) });
    const today = localDate(new Date(), (await sales.getSettings()).timezone);
    const known = await sales.findDuplicate(input);
    // A company you already know keeps its own details: what a visitor types only goes in the note.
    const id = known?.id ?? (await sales.createCompany({ ...input, next_date: today }, "website"));
    const said = `Asked to get started on the website. ${name}, ${email}, ${formatUsPhone(phone!)}${note ? `\n"${note}"` : ""}${wants}`;
    if (known) await sales.updateCompany(id, { next_date: today });
    await sales.logActivity(id, "reply", said, "website");
    for (const to of operatorEmails()) {
      await sendEmail({ to, replyTo: email, subject: `New request: ${company}`, text: `${said}\n\nReply to this email to answer them.\n${env.baseUrl()}/crm/companies/${id}` }).catch((e) => captureError(e, { kind: "server", route: "start:email" }));
    }
    return { ok: true, at: Date.now() };
  } catch (e) {
    await captureError(e, { kind: "server", route: "start" });
    return say("We couldn't send that. Please try again in a minute.");
  }
}
