import Link from "next/link";
import type { Metadata } from "next";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, PageHeader, StatTiles, fmtDateTime, fmtPhone } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { resolveSettings } from "@/lib/settings";
import { isWithheldNumber } from "@/lib/workflows/rules";
import { NO_KEY, STOPPED_DAYS, blockedNumbers, stoppedCalls, type StoppedCall } from "@/lib/workflows/spam-calls";
import { adminDb } from "@/lib/supabase/admin";
import { blockNumberAction, restoreCallAction, unblockNumberAction } from "./actions";

export const metadata: Metadata = { title: "Blocked callers" };
const SHOWN = 50;

export default async function BlockedPage() {
  const { org, membership } = await requireMember();
  const crumb = <Link href="/settings#calls" className="hover:text-ink">Settings</Link>;
  const numbers = membership.role === "staff" ? null : await blockedNumbers(org.id);
  if (!numbers) {
    return (
      <div>
        <PageHeader title="Blocked callers" crumb={crumb} />
        <EmptyState title={membership.role === "staff" ? "Only owners and admins can manage blocked callers" : "Blocking isn't switched on yet"} />
      </div>
    );
  }
  const [calls, { data: members }] = await Promise.all([stoppedCalls(org.id), adminDb().from("memberships").select("user_id, full_name, email").eq("org_id", org.id)]);
  const names = new Map((members ?? []).map((m) => [m.user_id, m.full_name || m.email]));
  const tries = new Map<string, StoppedCall[]>();
  for (const c of calls) tries.set(c.from_number, [...(tries.get(c.from_number) ?? []), c]);
  const noKey = calls.filter((c) => c.dial_status === NO_KEY).length;
  const { keyCheck } = resolveSettings(org.settings).calls;

  return (
    <div className="space-y-7">
      <PageHeader crumb={crumb} title="Blocked callers" finding="Their calls don't ring and their texts get no answer, lead or alert. A text about gas or carbon monoxide always gets through." />

      <StatTiles
        items={[
          { tone: "calm", label: "Numbers blocked", value: numbers.length },
          { tone: "calm", label: "Blocked calls stopped", value: calls.length - noKey, hint: `last ${STOPPED_DAYS} days` },
          { tone: "calm", label: "Didn't press a key", value: noKey, hint: keyCheck ? `last ${STOPPED_DAYS} days` : "the key check is off" },
        ]}
      />

      <section aria-labelledby="numbers-h" className="panel">
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
          <div>
            <h2 id="numbers-h" className="h2">Blocked numbers</h2>
            <p className="mt-1 text-[13px] text-muted">You can also open a lead and choose More → Block this caller.</p>
          </div>
          <form action={blockNumberAction} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="block-phone" className="label">Number to block</label>
              <input id="block-phone" name="phone" type="tel" required placeholder="(614) 555-0147" className="input num w-full sm:w-[190px]" />
            </div>
            <SubmitButton pending="Blocking…">Block</SubmitButton>
          </form>
        </div>
        {numbers.length ? (
          <ul className="divide-y divide-rule border-t border-line">
            {numbers.map((n) => {
              const mine = tries.get(n.phone) ?? [];
              const by = n.blocked_by ? names.get(n.blocked_by) : null;
              return (
                <li key={n.phone} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <p className="num text-[14px] text-ink" style={{ fontWeight: 500 }}>{fmtPhone(n.phone)}</p>
                    <p className="text-[13px] text-muted">
                      Blocked {fmtDateTime(n.created_at, org.timezone)}{by ? ` by ${by}` : ""}
                      {mine.length ? ` · ${mine.length} ${mine.length === 1 ? "call" : "calls"} stopped, last ${fmtDateTime(mine[0].created_at, org.timezone)}` : ""}
                    </p>
                  </div>
                  <form action={unblockNumberAction.bind(null, n.phone)}>
                    <SubmitButton className="btn-secondary btn-sm" pending="Unblocking…">Unblock</SubmitButton>
                  </form>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border-t border-line px-4 py-4 text-[14px] text-muted sm:px-5">No numbers blocked.</p>
        )}
      </section>

      <section aria-labelledby="stopped-h" className="panel">
        <div className="p-4 sm:p-5">
          <h2 id="stopped-h" className="h2">Calls ENQOR stopped</h2>
          <p className="mt-1 text-[13px] text-muted">
            The last {STOPPED_DAYS} days. If one was a customer, make it a lead: that also unblocks the number. They aren&apos;t texted, so call them back.
          </p>
        </div>
        {calls.length ? (
          <ul className="divide-y divide-rule border-t border-line">
            {calls.slice(0, SHOWN).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-[14px] text-ink">
                    <span className="num" style={{ fontWeight: 500 }}>{isWithheldNumber(c.from_number) ? "Hidden number" : fmtPhone(c.from_number)}</span>
                    <Badge tone={c.dial_status === NO_KEY ? "warning" : "neutral"}>{c.dial_status === NO_KEY ? "Didn't press a key" : "Blocked number"}</Badge>
                  </p>
                  <p className="num text-[13px] text-muted">{fmtDateTime(c.created_at, org.timezone)}</p>
                </div>
                <form action={restoreCallAction.bind(null, c.id)}>
                  <SubmitButton className="btn-secondary btn-sm" pending="Adding…">Make it a lead</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-line px-4 py-4 text-[14px] text-muted sm:px-5">None yet.</p>
        )}
        {calls.length > SHOWN ? <p className="border-t border-line px-4 py-3 text-[13px] text-faint sm:px-5">Showing the latest {SHOWN} of {calls.length}.</p> : null}
      </section>
    </div>
  );
}
