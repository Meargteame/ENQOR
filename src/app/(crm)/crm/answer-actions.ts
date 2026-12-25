"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireOperator } from "@/lib/ops";
import { ANSWERED_NOTE, NOTHING_NEEDED, answerProblem, bouncedAddress, messageIds, ownWords, parseReply, readAnswer, replyBody, searchesFor, subjectsOf, waitingAnswer, whose } from "@/lib/sales/answers";
import * as data from "@/lib/sales/data";
import { GMAIL_COOKIE, GmailReadError, findMessages, sendOne, unseal } from "@/lib/sales/gmail";
import { ASSISTANT, BOUNCED, OPTED_OUT, addDays, isOptedOut, localDate } from "@/lib/sales/model";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const gmailOf = async (operator: string) => unseal((await cookies()).get(GMAIL_COOKIE)?.value, operator);
/** How long to look for answers from a company after its last step. */
const DAYS = 45;

export type Checked = { ok: true; answered: number; no: number; bounced: number } | { ok: false; reconnect: boolean };
/**
 * Looks in the operator's Gmail for answers from companies they emailed, while they have the page open.
 * An answer moves a company to Replied, a plain no or a dead address to Lost. Anything less clear is
 * Replied too, so no follow-up goes out, and the operator decides.
 */
export async function checkAnswersAction(): Promise<Checked> {
  const op = await requireOperator();
  const g = await gmailOf(op.email);
  if (!g?.reads) return { ok: false, reconnect: true };
  const recent = new Date(Date.now() - DAYS * 864e5).toISOString();
  const companies = (await data.listCompanies()).filter((c) => c.stage !== "prospect" && c.email && !isOptedOut(c) && c.updated_at > recent);
  const acts = await data.activitiesOf(companies.map((c) => c.id));
  // Only those really emailed: a company marked lost without an email has nothing to answer.
  const emailed = companies.map((c) => ({ ...c, subjects: subjectsOf(acts.filter((a) => a.company_id === c.id)), sent: acts.some((a) => a.company_id === c.id && (a.type === "email" || a.type === "followup")) })).filter((c) => c.sent);
  const count = { answered: 0, no: 0, bounced: 0 };
  let found;
  try { found = await findMessages(g, searchesFor(emailed.map((c) => c.email!)), messageIds(acts)); } catch (e) {
    return { ok: false, reconnect: e instanceof GmailReadError && e.reconnect };
  }
  for (const m of found) {
    if (m.bounce) {
      const dead = bouncedAddress(m, emailed.map((c) => c.email!));
      const c = dead && emailed.find((x) => x.email === dead);
      if (!c || (c.stage !== "emailed" && c.stage !== "followed_up")) continue;
      await data.changeStage(c.id, "lost", ASSISTANT, { lost_reason: BOUNCED });
      await data.logActivity(c.id, "note", `The email to ${dead} came back: the address doesn't work. (message ${m.id})`, ASSISTANT);
      c.stage = "lost"; count.bounced++;
      continue;
    }
    if (m.auto) continue;
    const c = emailed.find((x) => x.id === whose(m, emailed));
    // Older than our first email: about something else.
    const first = c && acts.filter((a) => a.company_id === c.id && a.type === "email").map((a) => a.at).sort()[0];
    if (!c || (first && m.at < first)) continue;
    const words = ownWords(m.text);
    await data.logActivity(c.id, "reply", replyBody(words, m), ASSISTANT, m.at);
    if (readAnswer(words, m.subject) === "no") {
      if (c.stage === "lost") await data.updateCompany(c.id, { lost_reason: OPTED_OUT });
      else await data.changeStage(c.id, "lost", ASSISTANT, { lost_reason: OPTED_OUT });
      c.stage = "lost"; count.no++;
      continue;
    }
    if (["emailed", "followed_up", "lost"].includes(c.stage)) { await data.changeStage(c.id, "replied", ASSISTANT); c.stage = "replied"; }
    const s = await data.getSettings();
    await data.updateCompany(c.id, { next_date: localDate(new Date(), s.timezone) });
    count.answered++;
  }
  if (count.answered + count.no + count.bounced) revalidatePath("/crm", "layout");
  return { ok: true, ...count };
}

export type Answered = { ok: true } | { ok: false; text: string; reconnect?: boolean };
/** Sends one answer: the one on screen, after the operator pressed Send on it. It goes to whoever wrote, in the same conversation. */
export async function sendAnswerAction(id: string, subject: string, body: string): Promise<Answered> {
  const op = await requireOperator();
  const c = isId(id) ? await data.getCompany(id) : null;
  if (!c || isOptedOut(c)) return { ok: false, text: "They asked for no more emails, or aren't in the CRM any more." };
  const theirs = waitingAnswer(await data.activitiesFor(id));
  if (!theirs) return { ok: false, text: "This one was already answered." };
  const { meta } = parseReply(theirs.body);
  const mail = { to: meta?.from ?? c.email ?? "", subject: String(subject ?? "").trim(), body: String(body ?? "").trim() };
  const problem = answerProblem(mail);
  if (problem) return { ok: false, text: problem };
  const g = await gmailOf(op.email);
  if (!g) return { ok: false, text: "Connect your Gmail first.", reconnect: true };
  const r = await sendOne(g, { ...mail, ...(meta ? { answers: { thread: meta.thread, ref: meta.ref } } : {}) });
  if (!r.ok) return { ok: false, text: r.sure === "unsure" ? "Gmail didn't confirm this one, so it may have gone. Look in Gmail's Sent folder before you send it again." : r.why === "reconnect" ? "Google needs you to connect your Gmail again. Nothing was sent." : "Gmail didn't take it. Nothing was sent.", reconnect: r.why === "reconnect" };
  await done(id, `${ANSWERED_NOTE}${mail.subject}\n\n${mail.body}`, op.email, 3);
  return { ok: true };
}

async function done(id: string, note: string, by: string, days: number | null) {
  const s = await data.getSettings();
  await data.logActivity(id, "note", note, by);
  // It comes back under Due today if they go quiet.
  await data.updateCompany(id, { next_date: days === null ? null : addDays(localDate(new Date(), s.timezone), days) });
  revalidatePath("/crm", "layout");
}
/** Answered in Gmail by hand, or nothing to say. */
export async function closeAnswerAction(id: string, how: "sent" | "nothing"): Promise<void> {
  const op = await requireOperator();
  if (!isId(id)) return;
  await done(id, how === "sent" ? `${ANSWERED_NOTE}in Gmail` : NOTHING_NEEDED, op.email, how === "sent" ? 3 : null);
}
