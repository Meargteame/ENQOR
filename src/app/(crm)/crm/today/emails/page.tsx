import { cookies } from "next/headers";
import Link from "next/link";
import { requireOperator } from "@/lib/ops";
import { planDay, startingGoal } from "@/lib/sales/daily";
import { emailsSentToday, getSettings, listCompanies } from "@/lib/sales/data";
import { GMAIL_COOKIE, gmailReady, returnUrl, unseal } from "@/lib/sales/gmail";
import { localDate } from "@/lib/sales/model";
import { EmptyState, PageHeader } from "@/components/ui";
import { ConnectGmail } from "../../_components/connect-gmail";
import { SendEmails } from "../../_components/send-emails";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PROBLEM: Record<string, string> = {
  refused: "Google didn't connect your Gmail. Try again.",
  scope: "The box that lets ENQOR send email was left unticked on Google's page. Connect again and tick it.",
  personal: "That isn't a personal Gmail account. Connect the one that ends in @gmail.com.",
};

/** The day's emails, one at a time: read it, press Enter, and the next one is there. */
export default async function CrmEmails({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const op = await requireOperator();
  const { gmail: problem = "" } = await searchParams;
  const s = await getSettings();
  const [companies, sent, jar] = await Promise.all([listCompanies(), emailsSentToday(s.timezone), cookies()]);
  const plan = planDay(companies, localDate(new Date(), s.timezone));
  const gmail = gmailReady() ? unseal(jar.get(GMAIL_COOKIE)?.value, op.email) : null;
  const missing = [!s.your_name && "your name", !s.address && "your mailing address"].filter(Boolean);
  return (
    <>
      <PageHeader crumb={<Link href="/crm/today" className="link">Today</Link>} title="Emails" />
      {missing.length ? (
        <EmptyState title={`Add ${missing.join(" and ")} first.`} action={<Link href="/crm/settings" className="btn-primary">Open Settings</Link>}>
          US law needs a real name and a mailing address in every sales email.
        </EmptyState>
      ) : (
        <>
          {gmail ? null : <ConnectGmail ready={gmailReady()} returnUrl={returnUrl()} problem={PROBLEM[problem]} />}
          <SendEmails
            goal={startingGoal(s.daily_goal)}
            sentToday={sent}
            followUps={plan.followUps.map((c) => c.id)}
            waiting={[...plan.waiting, ...plan.noEmail].map((c) => c.id)}
            gmail={gmail?.email ?? null}
            reads={!!gmail?.reads}
            sender={{ your_name: s.your_name, address: s.address }}
          />
        </>
      )}
    </>
  );
}
