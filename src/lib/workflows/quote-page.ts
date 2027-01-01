/**
 * The quote a customer opens from a private link (/q/{token}), and accepts or turns down there.
 *
 * Whoever has the link can answer, as with a paper quote, so the page shows the quote and nothing else ENQOR
 * knows about them. Their yes goes through the same steps as "They said yes" on the lead.
 */
import { assertFeature } from "@/lib/plan-gates";
import "server-only";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { sendEmail } from "@/lib/integrations/email";
import { QUOTE_TOKEN, quotePageState, type QuotePageState } from "@/lib/quote-page-rules";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { DeclineReason, Lead, Organization, Quote } from "@/lib/types";
import { acceptQuote, declineQuote, enqueue, loadLead, loadOrg, logEvent, sendManualSms, sendQuote, settingsOf, withContactLock } from "./engine";
import { customerEmailSender, firstName, normalizeEmail, renderTemplate } from "./rules";

const notThereYet = (e: { code?: string } | null) => Boolean(e && (e.code === "42703" || e.code === "PGRST204"));

/** False until the quote pages migration has run. */
export async function quotePagesReady(orgId: string): Promise<boolean> {
  const res = await adminDb().from("quotes").select("link_token").eq("org_id", orgId).limit(1);
  if (notThereYet(res.error)) return false;
  must(res, "the quotes");
  return true;
}

export const quoteUrl = (q: Pick<Quote, "link_token">) => `${env.baseUrl()}/q/${q.link_token}`;

export type SendBy = "sms" | "email";
export type QuotePageData = { quote: Quote; lead: Lead; org: Organization; state: QuotePageState };

const lockOf = (q: Pick<Quote, "lead_id">) => `quotes:${q.lead_id}`;

async function stateOf(quote: Quote): Promise<QuotePageState> {
  const others = must(await adminDb().from("quotes").select("status, sent_at").eq("lead_id", quote.lead_id).neq("id", quote.id), "the other quotes") as Array<Pick<Quote, "status" | "sent_at">> | null;
  return quotePageState(quote, others ?? [], new Date());
}

/** Null for a wrong link. A draft has a link too, but the caller decides who may see it. */
export async function quoteByToken(token: string): Promise<QuotePageData | null> {
  if (!QUOTE_TOKEN.test(token)) return null;
  const res = await adminDb().from("quotes").select("*").eq("link_token", token).maybeSingle();
  if (notThereYet(res.error)) return null;
  const quote = must(res, "the quote") as Quote | null;
  const lead = quote ? await loadLead(quote.lead_id) : null;
  if (!quote || !lead) return null;
  return { quote, lead, org: await loadOrg(quote.org_id), state: await stateOf(quote) };
}

/** Checked before anything is saved, so a refused send leaves no half-made quote behind. */
export function checkCanSend(lead: Lead, options: Quote["options"], by: SendBy) {
  if (by === "sms" && !lead.phone) throw new UserError("This lead has no phone number.");
  if (by === "email" && !normalizeEmail(lead.email)) throw new UserError("This lead has no email address.");
  if (options.some((o) => o.amount == null && o.label.trim()) || !options.some((o) => o.amount != null)) throw new UserError("Add a price to every option before sending it, so the customer knows what they accept.");
}

/** Texts or emails the link. A draft becomes "sent" only once the message has gone; a sent quote just gets its link again. */
export async function deliverQuote(org: Organization, leadId: string, quoteId: string, userId: string, by: SendBy, validDays: number | null = null) {
  assertFeature(org, "quotePages");
  await withContactLock(org.id, `quotes:${leadId}`, async () => {
    const quote = must(await adminDb().from("quotes").select("*").eq("id", quoteId).eq("lead_id", leadId).maybeSingle(), "the quote") as Quote | null;
    const lead = await loadLead(leadId);
    if (!quote?.link_token || !lead) throw new UserError("That quote no longer exists.");
    if (quote.status !== "draft" && (await stateOf(quote)) !== "open") throw new UserError("The customer can’t accept this quote any more. Send a revised quote instead.");
    checkCanSend(lead, quote.options, by);
    await sendLink(org, lead, quote, userId, by);
    // Sending may have moved the lead on (a first text makes it "contacted").
    if (quote.status === "draft") await sendQuote(org, (await loadLead(leadId)) ?? lead, quote, userId, validDays);
  });
}

async function sendLink(org: Organization, lead: Lead, quote: Quote, userId: string, by: SendBy) {
  const { templates } = settingsOf(org);
  const url = quoteUrl(quote);
  const vars = { first_name: firstName(lead.name), company: org.name, quote_link: url };
  // An edited template may have lost the link, and the message is nothing without it.
  const withLink = (body: string, gap: string) => (body.includes(url) ? body : `${body}${gap}${url}`.trim());
  if (by === "sms") return sendManualSms(org, lead, userId, withLink(renderTemplate(templates.quote_link_sms ?? "", vars), " "));
  const to = normalizeEmail(lead.email)!;
  const from = customerEmailSender(org, env.defaultEmailFrom());
  const subject = renderTemplate(templates.quote_link_email_subject ?? "", vars) || `Your quote from ${org.name}`;
  const body = withLink(renderTemplate(templates.quote_link_email_body ?? "", vars), "\n\n");
  const res = await sendEmail({ to, from, subject, text: body });
  must(await adminDb().from("messages").insert({ org_id: org.id, lead_id: lead.id, direction: "outbound", channel: "email", audience: "customer", to_addr: to, from_addr: from, subject, body, status: res.status, provider_id: res.providerId, automated: false }), "the sent email");
}

/** The first time the customer opens it. The page reports this from the browser, so a phone's link preview doesn't count. */
export async function quoteViewed(p: QuotePageData) {
  if (p.quote.status === "draft" || p.quote.viewed_at) return;
  const seen = must(await adminDb().from("quotes").update({ viewed_at: new Date().toISOString() }).eq("id", p.quote.id).is("viewed_at", null).select("id"), "the quote") as unknown[] | null;
  if (seen?.length) await logEvent(p.lead, "quote_viewed", { quoteId: p.quote.id, title: p.quote.title }, "customer");
}

export type QuoteAnswer = { ok: true } | { ok: false; state: QuotePageState };

/** Both answers: under the lead's lock, on a fresh copy, and only while the quote is still open. */
async function answer(token: string, already: (q: Quote) => boolean, act: (p: QuotePageData) => Promise<void>, reason: "quote_accepted" | "quote_declined"): Promise<QuoteAnswer | null> {
  const first = await quoteByToken(token);
  if (!first || first.quote.status === "draft") return null;
  return withContactLock(first.org.id, lockOf(first.quote), async (): Promise<QuoteAnswer | null> => {
    const p = await quoteByToken(token);
    if (!p) return null;
    if (already(p.quote)) return { ok: true }; // pressed twice, or a retry after a lost connection
    if (p.state !== "open") return { ok: false, state: p.state };
    await act(p);
    await enqueue({ orgId: p.org.id, leadId: p.lead.id, kind: "staff_notify", payload: { reason, quoteId: p.quote.id }, dedupeKey: `notify:${reason}:${p.quote.id}` });
    return { ok: true };
  });
}

export const acceptOnline = (token: string, option: number, name: string) =>
  answer(
    token,
    (q) => q.status === "accepted" && q.chosen_option === option,
    async ({ org, lead, quote }) => {
      if (quote.options[option]?.amount == null) throw new UserError("Please pick one of the options.");
      await acceptQuote(org, lead, quote, option, null, name);
    },
    "quote_accepted",
  );

/** The lead stays open: a person decides whether to call them or close it. */
export const declineOnline = (token: string, why: DeclineReason) =>
  answer(token, (q) => q.status === "declined" && q.decline_reason !== "replaced", ({ org, lead, quote }) => declineQuote(org, lead, quote, why, false, null), "quote_declined");
