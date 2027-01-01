import Link from "next/link";
import { LockedPage } from "@/components/locked";
import { hasFeature } from "@/lib/plan-gates";
import { EmptyState, PageHeader, fmtDateTime } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { GMAIL_FILTER, SITES } from "@/lib/lead-mail-rules";
import { KEEP_DAYS, mailboxAddress, mailboxOf, recentMails, type LeadMail } from "@/lib/workflows/lead-mail";
import { CopyButton } from "../../settings/_components/copy-button";
import { dismissLeadMailAction, leadMailTextBackAction, makeLeadAction } from "../actions";
import { requireIntegrationsAdmin } from "../_components/guard";

export const metadata = { title: "Lead emails · Integrations · ENQOR" };

const OUTCOME: Record<LeadMail["outcome"], string> = { new: "Being read", lead: "Lead added", reply: "Added to their lead", aside: "Not added", confirm: "Gmail confirmation" };

export default async function LeadEmailsPage() {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  const { org } = ctx;
  if (!hasFeature(org, "leadEmails")) return <LockedPage title="Lead emails" feature="leadEmails" />;
  const box = await mailboxOf(org.id);
  const address = box && mailboxAddress(box);
  const crumb = <Link href="/integrations" className="link">Integrations</Link>;
  if (!box || !address) {
    return (
      <div className="mx-auto max-w-[760px]">
        <PageHeader title="Lead emails" crumb={crumb} />
        <EmptyState title="Lead emails aren’t switched on yet">Ask ENQOR support to switch them on.</EmptyState>
      </div>
    );
  }
  const mails = await recentMails(org.id);
  // The newest one, and only while someone would still be setting this up.
  const confirm = mails.find((m) => m.outcome === "confirm" && Date.now() - new Date(m.created_at).getTime() < 2 * 86_400_000);
  const listed = mails.filter((m) => m.outcome !== "confirm");
  const step = "grid h-6 w-6 flex-none place-items-center rounded-full bg-paper text-[13px] text-ink num";

  return (
    <div className="mx-auto max-w-[760px] space-y-6">
      <PageHeader
        title="Lead emails"
        crumb={crumb}
        finding="Angi, Thumbtack, Yelp, Google Local Services and Facebook email you about new leads. Send those emails here and each one becomes a lead by itself."
      />

      <section className="panel" aria-labelledby="set-h">
        <div className="border-b border-line px-5 py-4">
          <h2 id="set-h" className="h2">Your lead address</h2>
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[10px] bg-paper px-3 py-2.5">
            <code className="min-w-0 flex-1 basis-[240px] font-mono text-[13px] break-all text-ink select-all">{address}</code>
            <CopyButton text={address} label="Copy address" />
          </div>
          <p className="mt-2 text-[13px] text-faint">Keep it private. Anyone who has it can add leads.</p>
        </div>
        {confirm?.code ? (
          <div role="status" className="border-b border-line bg-mint px-5 py-4">
            <p className="text-[15px] text-ink">Gmail’s confirmation code is <span className="num text-[18px] select-all" style={{ fontWeight: 500 }}>{confirm.code}</span></p>
            <p className="mt-1 text-[14px] text-muted">Type it in Gmail next to the forwarding address and press Verify. Ignore it if nobody here is setting up forwarding.</p>
          </div>
        ) : null}
        <ol className="space-y-4 px-5 py-5 text-[15px] text-ink">
          <li className="flex gap-3">
            <span className={step}>1</span>
            <span>In Gmail, open <b className="font-medium">Settings → Forwarding</b>, press <b className="font-medium">Add a forwarding address</b> and paste the address above. The code Gmail asks for appears on this page a minute later.</span>
          </li>
          <li className="flex gap-3">
            <span className={step}>2</span>
            <div className="min-w-0 flex-1">
              Leave forwarding for all mail off. Search Gmail for this instead, press the filter icon, <b className="font-medium">Create filter</b>, then <b className="font-medium">Forward it to</b> your lead address:
              <div className="mt-2 flex flex-wrap items-center gap-3 rounded-[10px] bg-paper px-3 py-2.5">
                <code className="min-w-0 flex-1 basis-[240px] font-mono text-[12px] leading-5 break-words text-ink select-all">{GMAIL_FILTER}</code>
                <CopyButton text={GMAIL_FILTER} label="Copy search" />
              </div>
            </div>
          </li>
          <li className="flex gap-3">
            <span className={step}>3</span>
            <span>To check it, forward one old lead email to the address. It shows up below.</span>
          </li>
        </ol>
        <p className="border-t border-rule px-5 py-3 text-[13px] leading-5 text-faint">
          Not on Gmail? Make a rule that forwards emails from those sites, or add the address to each site’s notification settings. Facebook’s emails often leave out the customer’s details; if so, connect it through <Link href="/integrations/api-keys" className="link">an API key</Link> and Zapier.
        </p>
      </section>

      <section className="panel" aria-labelledby="txt-h">
        <form action={leadMailTextBackAction} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0 flex-1 basis-[300px]">
            <h2 id="txt-h" className="h2">Text these customers back: {box.text_back ? "on" : "off"}</h2>
            <p className="mt-1 text-[14px] text-muted">
              {box.text_back
                ? "New leads with a phone number get your first text and follow-ups automatically."
                : "New leads alert your team, but nobody is texted automatically. Turn this on only if the sites you use tell their customers that you may text them."}
            </p>
          </div>
          <input type="hidden" name="on" value={box.text_back ? "" : "1"} />
          <SubmitButton className="btn-secondary btn-sm" pending="Saving…" confirm={box.text_back ? undefined : "Text new leads from these sites automatically? By turning this on you confirm their customers agreed to be texted by your business."}>
            {box.text_back ? "Turn off" : "Turn on"}
          </SubmitButton>
        </form>
      </section>

      <section className="panel" aria-labelledby="got-h">
        <div className="border-b border-line px-5 py-4">
          <h2 id="got-h" className="h2">Emails received</h2>
          <p className="mt-1 text-[14px] text-muted">Emails that didn’t look like a new lead are kept here for {KEEP_DAYS} days, in case one was.</p>
        </div>
        {listed.length ? (
          <ul className="divide-y divide-rule">
            {listed.map((m) => (
              <li key={m.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="min-w-0 flex-1 basis-[260px]">
                    <span className="block truncate text-[15px] text-ink">{m.subject || "No subject"}</span>
                    <span className="block text-[13px] text-muted">
                      {m.site ? SITES[m.site].name : m.sender} · <span className="num">{fmtDateTime(m.created_at, org.timezone)}</span> · <span className={m.lead_id ? "text-positive" : ""}>{OUTCOME[m.outcome]}</span>
                    </span>
                  </span>
                  {m.lead_id ? (
                    <Link href={`/leads/${m.lead_id}`} className="btn-secondary btn-sm">Open lead</Link>
                  ) : (
                    <span className="flex gap-2">
                      <form action={makeLeadAction.bind(null, m.id)}><SubmitButton className="btn-secondary btn-sm" pending="Adding…">It’s a lead</SubmitButton></form>
                      <form action={dismissLeadMailAction.bind(null, m.id)}><SubmitButton className="btn-secondary btn-sm" pending="Removing…">Remove</SubmitButton></form>
                    </span>
                  )}
                </div>
                {m.lead_id ? null : (
                  <details className="mt-1">
                    <summary className="w-fit cursor-pointer text-[13px] text-muted">Read it</summary>
                    <p className="mt-2 max-h-64 overflow-y-auto rounded-[10px] bg-paper p-3 text-[13px] leading-5 break-words whitespace-pre-wrap text-ink">{m.body || "The email was empty."}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-[15px] text-muted">Nothing yet.</p>
        )}
      </section>
    </div>
  );
}
