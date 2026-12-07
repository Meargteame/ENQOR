import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, fmtDateTime, timeAgo } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { hasEncryptionKey } from "@/lib/integrations/crypto";
import { PROVIDERS, getSummary, type CredentialSummary } from "@/lib/integrations/credentials";
import { deleteCredentialsAction } from "../../actions";
import { requireIntegrationsAdmin } from "../../_components/guard";
import { CredentialsForm, TestConnection } from "../../_components/credentials-form";

export async function generateMetadata({ params }: { params: Promise<{ provider: string }> }) {
  const p = PROVIDERS[(await params).provider as keyof typeof PROVIDERS];
  return { title: `${p?.name ?? "Account"} · Integrations · ENQOR` };
}

function statusOf(s: CredentialSummary | null): { dot: string; text: string } {
  if (!s) return { dot: "bg-control", text: "Not saved yet" };
  if (s.status === "ok") return { dot: "bg-positive", text: `Connection works · checked ${timeAgo(s.last_checked_at!)} ago` };
  if (s.status === "failed") return { dot: "bg-negative", text: s.last_error ?? "Check failed" };
  return { dot: "bg-wait", text: "Saved, not checked yet" };
}

export default async function ProviderAccountPage({ params }: { params: Promise<{ provider: string }> }) {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  const spec = PROVIDERS[(await params).provider as keyof typeof PROVIDERS];
  if (!spec) notFound();
  const summary = await getSummary(ctx.org.id, spec.id);
  const st = statusOf(summary);
  const fields = spec.fields.map(({ key, label, secret, required, hint, placeholder }) => ({ key, label, secret, required, hint, placeholder }));

  return (
    <div className="mx-auto max-w-[720px]">
      <PageHeader
        title={`Your ${spec.name} account`}
        crumb={<Link href="/integrations" className="link">Integrations</Link>}
        finding={`${spec.purpose}. Saved here for when live sending is switched on; until then ENQOR keeps using demo mode.`}
      />

      {!hasEncryptionKey() ? (
        <p className="mb-4 rounded-[12px] bg-warning-bg px-4 py-3 text-[13px] text-warning">
          Saving needs <code className="font-mono">INTEGRATIONS_ENCRYPTION_KEY</code> set on the server.
        </p>
      ) : null}

      <div className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <span className="flex min-w-0 items-center gap-2 text-[14px] text-ink">
            <span className={`h-2 w-2 flex-none rounded-full ${st.dot}`} aria-hidden />
            <span className="min-w-0">{st.text}</span>
          </span>
          {summary ? <TestConnection provider={spec.id} /> : null}
        </div>
        <CredentialsForm provider={spec.id} fields={fields} hints={summary?.hints ?? null} />
        <div className="rounded-b-[11px] border-t border-line bg-paper px-5 py-3 text-[13px] text-faint">
          Stored encrypted. Secrets are never shown again, only their last 4 characters.
          {summary ? ` Last changed ${fmtDateTime(summary.updated_at, ctx.org.timezone)}.` : ""}
        </div>
      </div>

      {summary ? (
        <section aria-labelledby="remove-h" className="mt-10">
          <h2 id="remove-h" className="text-[15px] text-ink" style={{ fontWeight: 500 }}>Remove these details</h2>
          <p className="mt-1 text-[13px] text-muted">Deletes the saved {spec.name} details from ENQOR. Your {spec.name} account itself isn’t touched.</p>
          <form action={deleteCredentialsAction} className="mt-3">
            <input type="hidden" name="provider" value={spec.id} />
            <SubmitButton className="btn-danger btn-sm" pending="Removing…" confirm={`Remove the saved ${spec.name} details?`}>
              Remove {spec.name} details
            </SubmitButton>
          </form>
        </section>
      ) : null}
    </div>
  );
}
