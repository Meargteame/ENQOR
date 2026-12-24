"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/ops";
import { sameLead } from "@/lib/sales/contact";
import { FIRST_GOAL, emailProblem, greetedName, inEmailFlow, logBody, planDay } from "@/lib/sales/daily";
import * as data from "@/lib/sales/data";
import { GMAIL_COOKIE, cookieOptions, revoke, sendOne, unseal, type Sent } from "@/lib/sales/gmail";
import { BOUNCED, MAX_GOAL, OPTED_OUT, STAGE_LABEL, isOptedOut, localDate, matchesSearch, quickLogPatch, type Company } from "@/lib/sales/model";
import { fromList, unsureNote } from "@/lib/sales/outreach";

/** One email, as it stood on the screen when the operator pressed Send. */
export type OneEmail = { id: string | null; place_id: string | null; kind: "email" | "followup"; to: string; subject: string; body: string };
/** `stop`: nothing more can go out for now. `drop`: this company is done with. Otherwise it can be tried again. */
export type SendResult = { ok: true; sentToday: number } | { ok: false; text: string; then: "stop" | "drop" | "retry"; reconnect?: boolean };

const no = (text: string, then: "stop" | "drop" | "retry" = "retry", reconnect = false): SendResult => ({ ok: false, text, then, ...(reconnect ? { reconnect } : {}) });
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

/** The company this email is for, added to the CRM if it was only on the list. Text when it may not be emailed. */
async function companyFor(m: Pick<OneEmail, "id" | "place_id" | "to">, by: string): Promise<Company | string> {
  const all = await data.listCompanies();
  const place = m.place_id;
  let c = isId(m.id) ? all.find((x) => x.id === m.id) : place ? all.find((x) => x.place_id === place) : undefined;
  const lead = c ?? (place ? fromList(place, m.to) : null);
  if (!lead) return "This company isn't in the CRM any more.";
  if (all.some((x) => isOptedOut(x) && (x.id === c?.id || sameLead(x, { ...lead, email: m.to })))) return `${lead.name} asked for no more emails.`;
  if (!c) {
    const same = all.find((x) => sameLead(x, lead));
    if (same) return `${lead.name} is already in your CRM${same.name === lead.name ? "" : ` as ${same.name}`}.`;
    const id = await data.createCompany(fromList(place!, m.to)!, by);
    c = (await data.getCompany(id)) ?? undefined;
  }
  return c ?? "This company isn't in the CRM any more.";
}

const WHY: Record<Exclude<Sent, { ok: true }>["why"], [string, "stop" | "retry"]> = {
  reconnect: ["Google needs you to connect your Gmail again. Nothing was sent.", "stop"],
  limit: ["Gmail has paused your sending. It usually opens again within 24 hours, so stop for today. This one wasn't sent.", "stop"],
  address: ["Gmail didn't accept this address. It wasn't sent.", "retry"],
  other: ["Gmail couldn't be reached. This one wasn't sent.", "stop"],
};

/**
 * Sends exactly one email: the one on screen, after the operator pressed Send on it. There is no way
 * to pass a list, and nothing else in ENQOR calls this. `viaGmail` false means they sent it in Gmail
 * themselves and this only records it.
 */
export async function sendEmailAction(m: OneEmail, viaGmail: boolean): Promise<SendResult> {
  const op = await requireOperator();
  if (!m || typeof m.to !== "string" || typeof m.subject !== "string" || typeof m.body !== "string" || (m.kind !== "email" && m.kind !== "followup")) return no("That email couldn't be read. Refresh the page.");
  const to = m.to.trim().toLowerCase(), subject = m.subject.trim(), body = m.body.trim();
  const s = await data.getSettings();
  const already = await data.emailsSentToday(s.timezone);
  const gmail = viaGmail ? unseal((await cookies()).get(GMAIL_COOKIE)?.value, op.email) : null;
  if (viaGmail) {
    const problem = emailProblem({ to, subject, body }, s);
    if (problem) return no(problem);
    if (already >= s.daily_goal) return no(`You've sent today's ${s.daily_goal}. The rest can wait until tomorrow.`, "stop");
    if (!gmail) return no(WHY.reconnect[0], "stop", true);
  }
  const c = await companyFor({ ...m, to }, op.email);
  if (typeof c === "string") return no(c, "drop");

  // Taken before it's sent, so a second press or a second tab finds it gone.
  const from = m.kind === "email" ? "prospect" : "emailed";
  const patch = quickLogPatch(c, m.kind, localDate(new Date(), s.timezone), s.followup_days);
  const name = !c.owner_name ? greetedName(body) : null;
  if (c.stage !== from || !(await data.claimForEmail(c.id, from, { ...patch, ...(name ? { owner_name: name } : {}) }))) return no(`${c.name} was already emailed, or answered. Nothing was sent.`, "drop");

  if (gmail) {
    const r = await sendOne(gmail, { to, subject, body });
    if (!r.ok) {
      await data.updateCompany(c.id, { stage: from, next_date: c.next_date, owner_name: c.owner_name });
      if (r.sure === "unsure") {
        await data.logActivity(c.id, "note", unsureNote(subject), op.email);
        return no("Gmail didn't confirm this one, so it may have gone. Look in Gmail's Sent folder before you send it again.", "stop");
      }
      return no(...WHY[r.why], r.why === "reconnect");
    }
  }
  await data.logActivity(c.id, m.kind, logBody(subject, body), op.email).catch(() => undefined);
  await data.logActivity(c.id, "stage", `${STAGE_LABEL[from]} → ${STAGE_LABEL[patch.stage ?? from]}`, op.email).catch(() => undefined);
  return { ok: true, sentToday: already + 1 };
}

/** Not a fit, or no second email wanted: it goes to Lost on Pipeline and doesn't come up again. */
export async function skipEmailAction(m: Pick<OneEmail, "id" | "place_id" | "kind" | "to">): Promise<void> {
  const op = await requireOperator();
  const c = await companyFor(m, op.email);
  if (typeof c === "string" || (c.stage !== "prospect" && c.stage !== "emailed")) return;
  await data.changeStage(c.id, "lost", op.email, { lost_reason: m.kind === "email" ? "Not a fit" : "No reply" });
}

/** Opened in Gmail to send by hand. Until they say it went, the CRM warns before writing to the same company again. */
export async function openedInGmailAction(m: Pick<OneEmail, "id" | "place_id" | "to" | "subject">): Promise<{ text?: string }> {
  const op = await requireOperator();
  const c = await companyFor(m, op.email);
  if (typeof c === "string") return { text: `${c} Don't send this one.` };
  await data.logActivity(c.id, "note", unsureNote(m.subject.slice(0, 200)), op.email);
  return {};
}

export type Contacted = { id: string; name: string; email: string | null; where: string };
/** Someone wrote back: find them among everyone emailed. */
export async function findContactedAction(q: string): Promise<Contacted[]> {
  await requireOperator();
  const needle = String(q ?? "").slice(0, 100);
  if (needle.trim().length < 2) return [];
  return (await data.listCompanies()).filter((c) => c.stage !== "prospect" && !isOptedOut(c) && matchesSearch(c, needle)).slice(0, 5)
    .map((c) => ({ id: c.id, name: c.name, email: c.email, where: [c.city, c.state].filter(Boolean).join(", ") }));
}
/** What came back. "no" is final: they're never emailed, added or suggested again. */
export async function answeredAction(id: string, what: "replied" | "no" | "bounced"): Promise<void> {
  const op = await requireOperator();
  if (!isId(id)) return;
  if (what === "replied") await data.quickLog(id, "reply", op.email);
  else {
    const c = await data.getCompany(id);
    if (!c || isOptedOut(c)) return;
    const reason = what === "no" ? OPTED_OUT : BOUNCED;
    // Already lost for another reason: the no still has to stick.
    if (c.stage === "lost") {
      if (what !== "no") return;
      await data.updateCompany(id, { lost_reason: reason });
      await data.logActivity(id, "stage", `Lost (${reason})`, op.email);
    } else await data.changeStage(id, "lost", op.email, { lost_reason: reason });
  }
  revalidatePath("/crm", "layout");
}

/** Saves the day's number and opens the first email. */
export async function startEmailsAction(fd: FormData) {
  await requireOperator();
  const n = Math.round(Number(fd.get("daily_goal")));
  await data.updateSettings({ daily_goal: Number.isFinite(n) && n >= 1 ? Math.min(MAX_GOAL, n) : FIRST_GOAL });
  redirect("/crm/today/emails");
}

/** Everyone who got both emails and stayed silent moves to Lost, "No reply". */
export async function closeQuietAction() {
  const op = await requireOperator();
  const s = await data.getSettings();
  const { quiet } = planDay(await data.listCompanies(), localDate(new Date(), s.timezone));
  for (let i = 0; i < quiet.length; i += 10) await Promise.all(quiet.slice(i, i + 10).filter(inEmailFlow).map((c) => data.changeStage(c.id, "lost", op.email, { lost_reason: "No reply" })));
  revalidatePath("/crm", "layout");
}

export async function disconnectGmailAction() {
  const op = await requireOperator();
  const jar = await cookies();
  const g = unseal(jar.get(GMAIL_COOKIE)?.value, op.email);
  jar.set(GMAIL_COOKIE, "", cookieOptions(0));
  if (g) await revoke(g.refresh);
  redirect("/crm/today/emails");
}
