import { cookies } from "next/headers";
import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { parseReply, readAnswer, readyAnswer, waitingAnswer } from "@/lib/sales/answers";
import { activitiesOf, getSettings, listCompanies } from "@/lib/sales/data";
import { GMAIL_COOKIE, gmailReady, unseal } from "@/lib/sales/gmail";
import { isOptedOut, isToContact } from "@/lib/sales/model";
import { PageHeader } from "@/components/ui";
import { AnswerList, type Waiting } from "../../_components/answer-list";
import { fmtWhen } from "../../_components/bits";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Who wrote back and still waits for an answer, with one ready to edit and send. */
export default async function CrmAnswers() {
  const op = await requireOperator();
  const [s, everyone, jar] = await Promise.all([getSettings(), listCompanies(), cookies()]);
  const g = gmailReady() ? unseal(jar.get(GMAIL_COOKIE)?.value, op.email) : null;
  // Whoever is still only emailed can't be waiting. The rest is small enough to look through.
  const open = everyone.filter((c) => !isToContact(c) && !isOptedOut(c) && !["emailed", "followed_up", "lost"].includes(c.stage));
  const acts = await activitiesOf(open.map((c) => c.id));
  const waiting: Waiting[] = open.flatMap((c) => {
    const a = waitingAnswer(acts.filter((x) => x.company_id === c.id));
    if (!a) return [];
    const { words, meta } = parseReply(a.body);
    return [{
      id: c.id, name: c.name, who: meta?.fromName || c.owner_name || "", to: meta?.from ?? c.email ?? "", when: fmtWhen(a.at, s.timezone), at: a.at,
      words, maybeNo: readAnswer(words) !== "answer", ...readyAnswer(c, words, meta?.subject ?? "", s),
    }];
  }).sort((a, b) => a.at.localeCompare(b.at));
  return (
    <>
      <PageHeader crumb={<Link href="/crm/today" className="link">Today</Link>} title="Answers" finding={waiting.length ? `${waiting.length} compan${waiting.length === 1 ? "y is" : "ies are"} waiting for you to write back.` : undefined} />
      <AnswerList waiting={waiting} connected={!!g} reads={!!g?.reads} canConnect={gmailReady()} />
    </>
  );
}
