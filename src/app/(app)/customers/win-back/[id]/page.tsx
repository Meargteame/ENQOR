import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, StatTiles, StatusBadge, fmtDateTime, fmtPhone, money } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { resolveSettings } from "@/lib/settings";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { LeadStatus } from "@/lib/types";
import { DAY, REST_DAYS, nextWinbackTime, winbackText, type WinbackText } from "@/lib/winback-rules";
import { campaignStats } from "@/lib/workflows/winback";
import { deliveryProblem } from "@/lib/workflows/runner";
import { setCampaignAction } from "../actions";
import { winbackPage } from "../guard";
import { StatusLabel } from "../status-label";

export const metadata = { title: "Win-back campaign" };
const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`;

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, list, denied } = await winbackPage();
  if (denied) return denied;
  const { org } = ctx;
  const c = list.find((x) => x.id === id);
  if (!c) notFound();
  const db = adminDb();
  const [stats, back, missed] = await Promise.all([
    campaignStats(org.id),
    db.from("winback_texts").select("id, customer_id, phone, answer, answered_at, sent_at, customers(name)").eq("campaign_id", c.id).not("answer", "is", null).order("answered_at", { ascending: false }).limit(200),
    db.from("winback_texts").select("id, status, reason").eq("campaign_id", c.id).in("status", ["failed", "skipped"]).limit(1000),
  ]);
  const s = stats.get(c.id) ?? { waiting: 0, sent: 0, failed: 0, skipped: 0, replied: 0, said_no: 0, stopped: 0, leads: 0, booked: 0, value: 0 };
  type Row = Pick<WinbackText, "id" | "customer_id" | "phone" | "answer" | "answered_at" | "sent_at"> & { customers: { name: string | null } | null };
  const replies = ((must(back, "the replies") ?? []) as unknown as Row[]).filter((r) => r.answer === "reply");
  const { data: leadRows } = replies.length ? await db.from("leads").select("id, customer_id, status, created_at").eq("org_id", org.id).in("customer_id", replies.map((r) => r.customer_id)).order("created_at", { ascending: true }) : { data: [] };
  const leadOf = (r: Row) => (leadRows ?? []).find((l) => l.customer_id === r.customer_id && r.sent_at && l.created_at >= r.sent_at && +new Date(l.created_at) - +new Date(r.sent_at) < REST_DAYS * DAY) as { id: string; status: LeadStatus } | undefined;
  const why = new Map<string, number>();
  for (const m of (must(missed, "texts that didn't go") ?? []) as Array<Pick<WinbackText, "status" | "reason">>) {
    const text = m.status === "failed" ? (/\d{5}/.test(m.reason ?? "") ? deliveryProblem(m.reason) : m.reason ?? "it failed") : m.reason ?? "skipped";
    why.set(text, (why.get(text) ?? 0) + 1);
  }
  const settings = resolveSettings(org.settings);
  const now = new Date();
  const next = nextWinbackTime(now, org.timezone, settings);
  const state =
    c.status === "paused"
      ? c.pause_reason
        ? `ENQOR paused this because texts weren’t getting through: ${/\d{5}/.test(c.pause_reason) ? deliveryProblem(c.pause_reason) : c.pause_reason}.`
        : "Paused. Nobody else is texted until you resume."
      : c.status !== "sending"
        ? null
        : org.automation_paused
          ? "The emergency stop is on, so nothing goes out."
          : !settings.texting.live
            ? "Texting is off in Settings, so nothing goes out."
            : !next
              ? "Your opening hours leave no time between 9 am and 8 pm, so nothing goes out."
              : next > now
                ? `Up to ${c.per_day} a day. More go out ${fmtDateTime(next.toISOString(), org.timezone)}.`
                : `Up to ${c.per_day} a day, spread over about two hours.`;

  return (
    <div className="mx-auto max-w-[880px] space-y-6">
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{c.name} <StatusLabel status={c.status} /></span>}
        crumb={<Link href="/customers/win-back" className="link">Win-back texts</Link>}
        finding={state}
        actions={
          c.status === "sending" || c.status === "paused" ? (
            <>
              <form action={setCampaignAction.bind(null, c.id, c.status === "sending" ? "paused" : "sending")}>
                <SubmitButton className={c.status === "sending" ? "btn-secondary btn-sm" : "btn-primary btn-sm"} pending="Saving…">{c.status === "sending" ? "Pause" : "Resume"}</SubmitButton>
              </form>
              <form action={setCampaignAction.bind(null, c.id, "stopped")}>
                <SubmitButton className="btn-secondary btn-sm" pending="Stopping…" confirm="Stop for good? The people still waiting won’t be texted.">Stop</SubmitButton>
              </form>
            </>
          ) : null
        }
      />
      <StatTiles
        items={[
          { label: "Sent", tone: "new", value: n(s.sent), hint: s.waiting ? `${n(s.waiting)} still to go` : `of ${n(c.total)}` },
          { label: "Replied", tone: "repeat", value: n(s.replied), hint: `${n(s.said_no)} said no, ${n(s.stopped)} opted out` },
          { label: "Booked", tone: s.booked ? "money" : "calm", value: n(s.booked), hint: "Within 30 days of their text" },
          { label: "Booked value", tone: s.value ? "money" : "calm", value: money(s.value), hint: `From ${plural(s.leads, "enquiry", "enquiries")}` },
        ]}
      />
      <section className="panel" aria-labelledby="rep-h">
        <h2 id="rep-h" className="h2 border-b border-line px-5 py-4">Replies</h2>
        {replies.length ? (
          <ul className="divide-y divide-rule">
            {replies.map((r) => {
              const lead = leadOf(r);
              return (
                <li key={r.id}>
                  <Link href={lead ? `/leads/${lead.id}` : `/customers/${r.customer_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-paper">
                    <span className="min-w-0 flex-1 truncate text-[15px] text-ink" style={{ fontWeight: 500 }}>{r.customers?.name || fmtPhone(r.phone)}</span>
                    {lead ? <StatusBadge status={lead.status} /> : null}
                    <span className="num text-[13px] text-muted">{fmtDateTime(r.answered_at, org.timezone)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-5 text-[14px] text-muted">Nobody has replied yet. Each reply becomes a lead, and your team is alerted as usual.</p>
        )}
      </section>
      <section className="panel px-5 py-4" aria-labelledby="msg-h">
        <h2 id="msg-h" className="h2">The message</h2>
        <p className="mt-2 max-w-[62ch] text-[15px] leading-6 text-ink">{winbackText(c.body, org.name, "Sam")}</p>
        <p className="mt-2 text-[13px] text-muted">{c.registered_by} confirmed the number is registered for marketing texts.</p>
      </section>
      {why.size ? (
        <section className="panel" aria-labelledby="not-h">
          <h2 id="not-h" className="h2 border-b border-line px-5 py-4">Not sent or not delivered</h2>
          <ul className="divide-y divide-rule">
            {[...why].sort((a, b) => b[1] - a[1]).map(([text, count]) => (
              <li key={text} className="flex items-baseline gap-4 px-5 py-3 text-[14px]"><span className="flex-1 text-muted first-letter:uppercase">{text}</span><span className="num text-ink">{n(count)}</span></li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
