import Link from "next/link";
import { planOf } from "@/lib/offer";
import { PlanForm } from "../_components/plan-form";
import { notFound } from "next/navigation";
import { businessDetail, requireOperator } from "@/lib/ops";
import { PageHeader, StatTiles } from "@/components/ui";
import { resolveErrorAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { aiReady } from "@/lib/ai/claude";
import { AiAnsweringForm } from "../_components/ai-answering";
import { Ago, human, plural, Quiet, Section } from "../_components/bits";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROVIDER = { twilio: "Twilio", resend: "Resend" } as Record<string, string>;

export default async function OpsBusiness({ params }: { params: Promise<{ orgId: string }> }) {
  // Each page checks access itself: Next.js can skip re-running the layout (FIX-LIST S-2).
  await requireOperator();
  const { orgId } = await params;
  if (!UUID.test(orgId)) notFound();
  const d = await businessDetail(orgId);
  if (!d) notFound();

  const failed = d.failedJobs.reduce((n, j) => n + j.count, 0);
  const alerts = d.alerts.reduce((n, a) => n + a.count, 0);
  const issues = [
    failed ? plural(failed, "failed job") + " this week" : null,
    alerts ? plural(alerts, "open alert") : null,
    d.errors.length ? plural(d.errors.length, "open error group") : null,
    d.integrations.failedDeliveries24h ? plural(d.integrations.failedDeliveries24h, "failed webhook delivery", "failed webhook deliveries") + " today" : null,
    ...d.integrations.credentials.filter((c) => c.status === "failed").map((c) => `${PROVIDER[c.provider] ?? c.provider} check failed`),
  ].filter(Boolean) as string[];
  const finding = d.org.automation_paused
    ? "Emergency stop is on: no automatic customer messages are going out."
    : issues.length
      ? `${issues.join(", ")}.`.replace(/^\w/, (c) => c.toUpperCase())
      : "Nothing failing.";

  return (
    <>
      <PageHeader crumb={<Link href="/ops" className="link">Businesses</Link>} title={d.org.name} finding={finding} />

      <StatTiles
        items={[
          { label: "Leads, 30 days", value: d.leads.last30, hint: `${d.leads.total} all time`, tone: "new" },
          { label: "Booked, 30 days", value: d.leads.booked30, hint: d.leads.last30 ? `${Math.round((d.leads.booked30 / d.leads.last30) * 100)}% of new leads` : "No leads yet", tone: "money" },
          { label: "Failed jobs, 7 days", value: failed, hint: failed ? "See below" : "None", tone: failed ? "late" : "calm" },
          { label: "Open alerts", value: alerts, hint: alerts ? "Shown in their Activity page" : "None", tone: alerts ? "wait" : "calm" },
        ]}
      />

      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Section title="Failed jobs" aside="Last 7 days">
            {d.failedJobs.length ? (
              <ul>
                {d.failedJobs.map((j, i) => (
                  <li key={j.kind} className={`px-5 py-3.5 ${i ? "border-t border-line" : ""}`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[14px] text-ink" style={{ fontWeight: 500 }}>{human(j.kind)}</span>
                      <span className="num text-[13px] text-negative">{j.count}×</span>
                    </div>
                    <p className="mt-1 text-[13px] break-words text-muted">{j.last_error || "No error text"}</p>
                    <p className="mt-0.5 text-[12px] text-faint">Last <Ago iso={j.last_at} /></p>
                  </li>
                ))}
              </ul>
            ) : (
              <Quiet>No failed jobs this week.</Quiet>
            )}
          </Section>

          <Section title="Errors" aside="Open, from this business">
            {d.errors.length ? (
              <ul>
                {d.errors.map((e, i) => (
                  <li key={e.fingerprint} className={`flex items-start gap-4 px-5 py-3.5 ${i ? "border-t border-line" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] break-words text-ink">{e.message}</p>
                      <p className="mt-0.5 text-[12px] text-faint">
                        {human(e.kind)}{e.route ? ` · ${e.route}` : ""} · {e.count}× · last <Ago iso={e.last_seen} />
                      </p>
                    </div>
                    <form action={resolveErrorAction}>
                      <input type="hidden" name="fingerprint" value={e.fingerprint} />
                      <SubmitButton className="btn-secondary btn-sm" pending="Saving…">Mark fixed</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <Quiet>No open errors traced to this business.</Quiet>
            )}
          </Section>

          {d.alerts.length ? (
            <Section title="Open alerts" aside="By kind">
              <ul className="flex flex-wrap gap-2 px-5 py-4">
                {d.alerts.map((a) => (
                  <li key={a.kind} className="inline-flex h-7 items-center gap-2 rounded-full bg-warning-bg px-3 text-[13px] text-warning">
                    {human(a.kind)} <span className="num" style={{ fontWeight: 600 }}>{a.count}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          <Section title="Integrations">
            <dl className="divide-y divide-line text-[14px]">
              {(["twilio", "resend"] as const).map((p) => {
                const c = d.integrations.credentials.find((x) => x.provider === p);
                const tone = !c ? "text-faint" : c.status === "ok" ? "text-positive" : c.status === "failed" ? "text-negative" : "text-muted";
                const text = !c ? "Not saved" : c.status === "ok" ? "Saved, check passed" : c.status === "failed" ? "Check failed" : "Saved, not checked";
                return (
                  <div key={p} className="flex items-baseline justify-between gap-3 px-5 py-3">
                    <dt className="text-muted">{PROVIDER[p]} account</dt>
                    <dd className={tone} title={c?.last_error || undefined}>{text}</dd>
                  </div>
                );
              })}
              <div className="flex items-baseline justify-between gap-3 px-5 py-3">
                <dt className="text-muted">Webhooks</dt>
                <dd className={d.integrations.failedDeliveries24h ? "text-negative" : "text-ink"}>
                  {d.integrations.endpoints ? `${d.integrations.endpointsOn} of ${d.integrations.endpoints} on` : <span className="text-faint">None</span>}
                  {d.integrations.failedDeliveries24h ? ` · ${d.integrations.failedDeliveries24h} failed today` : ""}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-5 py-3">
                <dt className="text-muted">API keys</dt>
                <dd className={d.integrations.apiKeys ? "text-ink" : "text-faint"}>{d.integrations.apiKeys ? `${d.integrations.apiKeys} active` : "None"}</dd>
              </div>
            </dl>
          </Section>

          <Section title="Plan" aside={planOf(d.plan)?.name ?? "No plan: every feature on"}>
            <PlanForm orgId={d.org.id} plan={d.plan} />
          </Section>

          <Section title="AI call answering" aside={d.aiAnswering.enabled ? `On, ${plural(d.aiAnswering.calls30, "call")} in 30 days` : "Off"}>
            <AiAnsweringForm orgId={d.org.id} enabled={d.aiAnswering.enabled} monthlyCalls={d.aiAnswering.monthlyCalls} facts={d.aiAnswering.facts} ready={aiReady()} />
          </Section>

          <Section title="Team" aside={plural(d.team.length, "person", "people")}>
            <ul>
              {d.team.map((m, i) => (
                <li key={i} className={`flex items-center gap-3 px-5 py-3 ${i ? "border-t border-line" : ""}`}>
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-dusk text-[12px] text-ink uppercase" style={{ fontWeight: 600 }} aria-hidden>
                    {(m.name || m.email || "?").slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[14px] text-ink">{m.name || m.email || "Unnamed"}</span>
                    {m.name && m.email ? <span className="block truncate text-[12px] text-faint">{m.email}</span> : null}
                  </span>
                  <span className="text-[12px] text-muted capitalize">{m.role}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Setup">
            <dl className="divide-y divide-line text-[14px]">
              <div className="flex items-baseline justify-between gap-3 px-5 py-3">
                <dt className="text-muted">Joined</dt>
                <dd className="text-ink"><Ago iso={d.org.created_at} /></dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-5 py-3">
                <dt className="text-muted">Time zone</dt>
                <dd className="text-ink">{d.org.timezone.replace(/_/g, " ")}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-5 py-3">
                <dt className="text-muted">Texting number</dt>
                <dd className={d.org.has_number ? "text-ink" : "text-faint"}>{d.org.has_number ? "Set" : "Not set"}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-5 py-3">
                <dt className="text-muted">Emergency stop</dt>
                <dd className={d.org.automation_paused ? "text-warning" : "text-ink"}>{d.org.automation_paused ? "On" : "Off"}</dd>
              </div>
            </dl>
          </Section>
        </div>
      </div>
    </>
  );
}
