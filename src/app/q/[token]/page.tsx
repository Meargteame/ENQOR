import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fmtPhone } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { canSeeLead } from "@/lib/permissions";
import { exactPrice } from "@/lib/quote-page-rules";
import { quoteByToken, type QuotePageData } from "@/lib/workflows/quote-page";
import { PublicPage } from "../../f/[key]/chrome";
import { QuoteAnswerForm } from "./answer-form";

export const dynamic = "force-dynamic";

/** Private links stay out of search results, and out of the referrer when someone follows a link from here. */
export const metadata: Metadata = { title: { absolute: "Your quote" }, robots: { index: false, follow: false }, referrer: "no-referrer" };

const Note = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="panel mt-8 p-6 sm:p-8" role="status">
    <h2 className="text-[28px] leading-tight tracking-[-0.025em] text-ink" style={{ fontWeight: 500 }}>{title}</h2>
    <div className="mt-3 text-[16px] leading-6 text-muted">{children}</div>
  </div>
);

export default async function QuotePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ preview?: string }> }) {
  const p = await quoteByToken((await params).token);
  if (!p) notFound();
  const preview = (await searchParams).preview === "1";
  // The team's own look at it: signed in, same business, and nothing on it counts.
  if (preview) {
    const me = await requireMember();
    if (me.org.id !== p.org.id || !canSeeLead(me.perms, me.user.id, p.lead)) notFound();
  } else if (p.quote.status === "draft") notFound();

  const { quote, lead, org } = p;
  const phone = org.office_phone ?? org.sms_number;
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: org.timezone }).format(new Date(iso));
  const state = quote.status === "draft" ? "open" : p.state;
  const about = [lead.name ? `For ${lead.name}` : null, state === "open" && quote.expires_at ? `Valid until ${day(quote.expires_at)}` : null].filter(Boolean).join(" · ");
  return (
    <PublicPage org={org} title="Your quote" status={null} phone={phone} phoneNote="Questions? Call us.">
      {preview ? <p className="mt-6 rounded-[10px] bg-[#fde6d6] px-3.5 py-2.5 text-[15px] text-ink">This is a preview. The customer sees this page, and nothing you do here counts.</p> : null}
      <Answer state={state} p={p} day={day} />
      <section aria-labelledby="quote-title" className="mt-10">
        <h2 id="quote-title" className="text-[28px] leading-tight tracking-[-0.025em] break-words text-ink" style={{ fontWeight: 500 }}>{quote.title}</h2>
        {about ? <p className="mt-1.5 text-[15px] text-muted">{about}</p> : null}
        {quote.details ? <p className="mt-5 text-[16px] leading-7 break-words whitespace-pre-line text-ink">{quote.details}</p> : null}
      </section>
      {state === "open" ? (
        <QuoteAnswerForm token={quote.link_token!} orgName={org.name} options={quote.options.map((o) => ({ label: o.label, note: o.note ?? null, price: o.amount == null ? null : exactPrice(o.amount) }))} name={lead.name ?? ""} preview={preview} />
      ) : (
        <ul className="mt-6 divide-y divide-rule rounded-[16px] border border-line">
          {quote.options.map((o, i) => (
            <li key={i} className={`flex items-start justify-between gap-4 px-5 py-4 ${state === "accepted" && quote.chosen_option === i ? "" : "opacity-60"}`}>
              <div className="min-w-0">
                <p className="text-[16px] break-words text-ink" style={{ fontWeight: 500 }}>{o.label}{state === "accepted" && quote.chosen_option === i ? <span className="ml-2 text-[14px] text-positive">Chosen</span> : null}</p>
                {o.note ? <p className="mt-0.5 text-[14px] break-words text-muted">{o.note}</p> : null}
              </div>
              {o.amount != null ? <span className="num flex-none text-[17px] text-ink" style={{ fontWeight: 500 }}>{exactPrice(o.amount)}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {phone && state === "open" ? <p className="mt-8 text-[14px] text-muted">To ask something first, call {org.name} on <a href={`tel:${phone}`} className="num whitespace-nowrap underline underline-offset-2 hover:text-ink">{fmtPhone(phone)}</a>.</p> : null}
    </PublicPage>
  );
}

function Answer({ state, p: { quote, org }, day }: { state: string; p: QuotePageData; day: (iso: string) => string }) {
  if (state === "accepted") {
    const chosen = quote.chosen_option != null ? quote.options[quote.chosen_option] : null;
    return (
      <Note title="Quote accepted">
        <p className="text-ink">{chosen ? `${chosen.label}${chosen.amount != null ? `, ${exactPrice(chosen.amount)}` : ""}. ` : ""}{org.name} will call you to agree a date.</p>
        {quote.accepted_name && quote.decided_at ? <p className="mt-1 text-[14px]">Accepted by {quote.accepted_name} on {day(quote.decided_at)}. You can come back to this page any time.</p> : null}
      </Note>
    );
  }
  if (state === "declined") return <Note title="This quote is closed">Thanks for letting us know. If you change your mind, call us.</Note>;
  if (state === "expired") return <Note title="This quote has expired">{quote.expires_at ? `It was valid until ${day(quote.expires_at)}. ` : ""}Call us and we’ll check the price for you.</Note>;
  if (state === "replaced") return <Note title="There’s a newer quote">This one can’t be accepted any more. Use the link in our latest message, or call us.</Note>;
  return null;
}
