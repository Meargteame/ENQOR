import { healthReport, listErrorGroups } from "@/lib/monitoring";
import { recentOpsActions, redactContact, requireOperator, webhookQueue } from "@/lib/ops";
import { currentKeyId, hasEncryptionKey } from "@/lib/integrations/crypto";
import { reencryptStatus } from "@/lib/integrations/credentials";
import { PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { resolveErrorAction } from "../actions";
import { Ago, human, plural, Quiet, Section } from "../_components/bits";
import { Reencrypt } from "../_components/reencrypt";

export const dynamic = "force-dynamic";

const CHECK_LABEL: Record<string, string> = {
  config: "Texting setup",
  database: "Database",
  runner: "Job runner",
  queue: "Job queue",
  failedJobs: "Failed jobs",
  errors: "Errors",
};
const STATUS = {
  ok: { text: "Everything is running.", dot: "bg-lime" },
  degraded: { text: "Running, with a problem to look at.", dot: "bg-wait" },
  down: { text: "The database isn't answering.", dot: "bg-negative" },
} as const;

export default async function OpsSystem() {
  // Each page checks access itself: Next.js can skip re-running the layout (FIX-LIST S-2).
  await requireOperator();
  const keyOk = hasEncryptionKey();
  const [health, errors, queue, enc, log] = await Promise.all([
    healthReport(),
    listErrorGroups({ limit: 50 }),
    webhookQueue(),
    keyOk ? reencryptStatus() : Promise.resolve(null),
    recentOpsActions(10),
  ]);

  return (
    <>
      <PageHeader
        title="System"
        finding={
          <span className="inline-flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${STATUS[health.status].dot}`} aria-hidden />
            {STATUS[health.status].text}
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Section title="Health" aside="Same checks as /api/health">
            <ul>
              {Object.entries(health.checks).map(([k, c], i) => (
                <li key={k} className={`flex items-center gap-3 px-5 py-3 ${i ? "border-t border-line" : ""}`}>
                  <span className={`h-2 w-2 flex-none rounded-full ${c.ok ? "bg-lime" : "bg-negative"}`} aria-hidden />
                  <span className="w-28 flex-none text-[14px] text-ink">{CHECK_LABEL[k] ?? human(k)}</span>
                  <span className={`min-w-0 text-[13px] ${c.ok ? "text-muted" : "text-negative"}`}>{c.detail}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Errors" aside={errors.length ? plural(errors.length, "open group") : undefined}>
            {errors.length ? (
              <ul>
                {errors.map((e, i) => (
                  <li key={e.fingerprint} className={`flex items-start gap-4 px-5 py-3.5 ${i ? "border-t border-line" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] break-words text-ink">{redactContact(e.message)}</p>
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
              <Quiet>No open errors.</Quiet>
            )}
          </Section>
        </div>

        <div className="min-w-0 space-y-5">
          <Section title="Webhook deliveries" aside="All businesses">
            <dl className="grid grid-cols-3 divide-x divide-line">
              {[
                { label: "Waiting", value: queue.pending, tone: "text-ink" },
                { label: "Sent today", value: queue.succeeded24h, tone: "text-ink" },
                { label: "Failed today", value: queue.failed24h, tone: queue.failed24h ? "text-negative" : "text-ink" },
              ].map((s) => (
                <div key={s.label} className="px-5 py-4">
                  <dt className="text-[12px] text-faint">{s.label}</dt>
                  <dd className={`num mt-1 text-[24px] leading-none ${s.tone}`}>{s.value}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section title="Encryption key">
            <div className="space-y-3 px-5 py-4">
              {!keyOk ? (
                <p className="text-[14px] text-negative">INTEGRATIONS_ENCRYPTION_KEY isn&rsquo;t set. Businesses can&rsquo;t save account details or add webhooks.</p>
              ) : (
                <>
                  <p className="text-[14px] text-muted">
                    Current key <code className="rounded bg-paper px-1.5 py-0.5 text-[13px] text-ink">{currentKeyId()}</code>
                    {enc ? (
                      enc.stale ? (
                        <> · <span className="text-warning">{plural(enc.stale, "secret")} still under an older key</span></>
                      ) : (
                        <> · {enc.total ? `all ${plural(enc.total, "secret")} up to date` : "no secrets stored yet"}</>
                      )
                    ) : null}
                  </p>
                  <Reencrypt stale={enc?.stale ?? 0} />
                  <p className="text-[12px] text-faint">After rotating: set the new key, keep the old one as INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS, deploy, re-encrypt here, then remove the old key.</p>
                </>
              )}
            </div>
          </Section>

          <Section title="Operator log" aside="Last 10">
            {log.length ? (
              <ul>
                {log.map((l, i) => (
                  <li key={l.id} className={`px-5 py-3 ${i ? "border-t border-line" : ""}`}>
                    <p className="text-[14px] text-ink">{l.summary}</p>
                    <p className="mt-0.5 truncate text-[12px] text-faint">{l.actor_email} · <Ago iso={l.created_at} /></p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-5 text-[14px] text-faint">Nothing done from the console yet.</p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
