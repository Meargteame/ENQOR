import { env } from "@/lib/env";
import type { Organization } from "@/lib/types";
import { listApiKeys, maskApiKey, type ApiKey } from "@/lib/integrations/api-keys";
import { hasEncryptionKey } from "@/lib/integrations/crypto";
import {
  WEBHOOK_EVENTS,
  listDeliveries,
  listEndpoints,
  type WebhookDelivery,
  type WebhookEndpoint,
} from "@/lib/integrations/webhooks";
import { Badge, fmtDateTime, fmtDuration, timeAgo } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { deleteEndpointAction, retryDeliveryAction, revokeApiKeyAction, toggleEndpointAction } from "../actions";
import { CreateKey } from "./create-key";
import { KeyGlyph } from "./secret-reveal";
import { AddEndpoint, SendTest } from "./webhook-forms";

/** The two management views (7.1 webhooks, 7.2 API keys), each shown on its own sub-page. */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const EVENT_LABEL: Record<string, string> = { ping: "Test event", ...Object.fromEntries(WEBHOOK_EVENTS.map((e) => [e.type, e.label])) };
const host = (url: string) => {
  try {
    const u = new URL(url);
    return u.host + (u.pathname === "/" ? "" : u.pathname);
  } catch {
    return url;
  }
};

export async function WebhooksSection({ org }: { org: Organization }) {
  const [endpoints, deliveries] = await Promise.all([listEndpoints(org.id), listDeliveries(org.id, 25)]);
  const lastByEndpoint = new Map<string, WebhookDelivery>();
  for (const d of deliveries) if (!lastByEndpoint.has(d.endpoint_id)) lastByEndpoint.set(d.endpoint_id, d);
  const endpointById = new Map(endpoints.map((e) => [e.id, e]));
  return (
    <section aria-label="Webhooks">
      <p className="max-w-[68ch] text-[14px] leading-6 text-muted">
        Send events to another system the moment they happen. Every request is signed, so the receiver can check it came from ENQOR.
      </p>
      {!hasEncryptionKey() ? (
        <p className="mt-4 rounded-[12px] bg-warning-bg px-4 py-3 text-[13px] text-warning">
          Webhooks need <code className="font-mono">INTEGRATIONS_ENCRYPTION_KEY</code> set on the server before you can add one.
        </p>
      ) : null}
      <div className="panel mt-4">
        {endpoints.length ? (
          <ul>
            {endpoints.map((e) => (
              <EndpointRow key={e.id} e={e} last={lastByEndpoint.get(e.id)} />
            ))}
          </ul>
        ) : null}
        <div className={endpoints.length ? "border-t border-line" : ""}>
          <AddEndpoint events={WEBHOOK_EVENTS.map((e) => ({ ...e }))} startOpen={!endpoints.length} />
        </div>
      </div>

      <h2 className="mt-8 text-[15px] text-ink" style={{ fontWeight: 500 }}>Recent deliveries</h2>
      <div className="panel mt-3">
        {deliveries.length ? (
          <ul>
            {deliveries.map((d) => (
              <DeliveryRow key={d.id} d={d} endpoint={endpointById.get(d.endpoint_id)} tz={org.timezone} />
            ))}
          </ul>
        ) : (
          <p className="px-5 py-6 text-center text-[13px] text-muted">Nothing sent yet. Use “Send test” on an endpoint to try it.</p>
        )}
        <div className="rounded-b-[11px] border-t border-line bg-paper px-5 py-3 text-[13px] text-faint">
          Failed deliveries are retried 5 times over about 9 hours: after 1 min, 5 min, 30 min, 2 h and 6 h.
        </div>
      </div>
      <VerifySnippet />
    </section>
  );
}

export async function ApiKeysSection({ org }: { org: Organization }) {
  const keys = await listApiKeys(org.id);
  const activeKeys = keys.filter((k) => !k.revoked_at);
  const revokedKeys = keys.filter((k) => k.revoked_at);
  return (
    <section aria-label="API keys">
      <p className="max-w-[68ch] text-[14px] leading-6 text-muted">
        Let your own server send enquiries to ENQOR. Keys are for servers only, so never put one in website code.
      </p>
      <div className="panel mt-4">
        <CreateKey />
        {keys.length ? (
          <ul className="border-t border-line">
            {[...activeKeys, ...revokedKeys].map((k) => (
              <KeyRow key={k.id} k={k} tz={org.timezone} />
            ))}
          </ul>
        ) : (
          <div className="border-t border-line px-5 py-8 text-center">
            <p className="text-[14px] text-ink" style={{ fontWeight: 500 }}>No API keys yet</p>
            <p className="mt-1 text-[13px] text-muted">Create one above when a system needs to send you enquiries.</p>
          </div>
        )}
        {keys.length ? (
          <div className="rounded-b-[11px] border-t border-line bg-paper px-5 py-3 text-[13px] text-faint">
            {plural(activeKeys.length, "active key")}
            {revokedKeys.length ? ` · ${revokedKeys.length} revoked` : ""}
          </div>
        ) : null}
      </div>
      <UsageSnippet baseUrl={env.baseUrl()} />
    </section>
  );
}

// ---- Webhook rows ------------------------------------------------------------------------------

function health(e: WebhookEndpoint, last?: WebhookDelivery): { dot: string; text: string } {
  if (!e.enabled) return { dot: "bg-control", text: "Off" };
  if (!last) return { dot: "bg-control", text: "Nothing sent yet" };
  if (last.status === "succeeded") return { dot: "bg-positive", text: `Last delivery OK · ${timeAgo(last.delivered_at ?? last.created_at)} ago` };
  if (last.status === "failed") return { dot: "bg-negative", text: "Last delivery failed" };
  return { dot: "bg-wait", text: "Retrying" };
}

function EndpointRow({ e, last }: { e: WebhookEndpoint; last?: WebhookDelivery }) {
  const h = health(e, last);
  return (
    <li className="border-b border-line px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <span className={`grid h-9 w-9 flex-none place-items-center rounded-[10px] ${e.enabled ? "bg-[#fbe3ec] text-[#a12a5e]" : "bg-raised text-faint"}`} aria-hidden>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="4.5" cy="10" r="2.5" fill="currentColor" fillOpacity="0.2" />
            <path d="M7 10h6.5M11 6.5 14.5 10 11 13.5" />
            <path d="M17 4v12" />
          </svg>
        </span>
        <div className="min-w-0 flex-1 basis-[260px]">
          <div className="truncate text-[14px] text-ink" style={{ fontWeight: 500 }} title={e.url}>
            {e.description || host(e.url)}
          </div>
          {e.description ? <div className="truncate text-[13px] text-muted" title={e.url}>{host(e.url)}</div> : null}
          <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
            <span className={`h-1.5 w-1.5 flex-none rounded-full ${h.dot}`} aria-hidden />
            {h.text}
            <span className="text-faint">· secret …{e.secret_last4}</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {e.events.map((t) => (
              <span key={t} className="inline-flex h-6 items-center rounded-full bg-paper px-2.5 text-[12px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)]">
                {EVENT_LABEL[t] ?? t}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {e.enabled ? <SendTest id={e.id} /> : null}
          <form action={toggleEndpointAction}>
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="enabled" value={String(!e.enabled)} />
            <SubmitButton className="btn-secondary btn-sm" pending={e.enabled ? "Turning off…" : "Turning on…"}>
              {e.enabled ? "Turn off" : "Turn on"}
            </SubmitButton>
          </form>
          <form action={deleteEndpointAction}>
            <input type="hidden" name="id" value={e.id} />
            <SubmitButton className="btn-danger btn-sm" pending="Removing…" confirm={`Remove ${host(e.url)}? Its delivery history goes too.`}>
              Remove
            </SubmitButton>
          </form>
        </div>
      </div>
    </li>
  );
}

function DeliveryRow({ d, endpoint, tz }: { d: WebhookDelivery; endpoint?: WebhookEndpoint; tz: string }) {
  const tone =
    d.status === "succeeded" ? "positive" : d.status === "failed" ? "negative" : d.status === "sending" ? "info" : "warning";
  const label = d.status === "succeeded" ? "Delivered" : d.status === "failed" ? "Failed" : d.status === "sending" ? "Sending" : "Retrying";
  const detail =
    d.status === "succeeded"
      ? `${d.last_status_code} · ${d.last_duration_ms ?? 0} ms`
      : d.status === "failed"
        ? `${d.last_error ?? "Error"} · ${plural(d.attempts, "attempt")}`
        : d.status === "pending" && d.attempts > 0
          ? `${d.last_error ?? "Error"} · next try in ${fmtDuration(Math.max(0, Date.parse(d.next_attempt_at) - Date.now()))}`
          : "Queued";
  return (
    <li className="flex items-center gap-3 border-b border-line px-5 py-3 last:border-b-0">
      <Badge tone={tone} className="w-[78px] justify-center">{label}</Badge>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="flex-none text-[14px] text-ink" style={{ fontWeight: 500 }}>{EVENT_LABEL[d.event_type] ?? d.event_type}</span>
          <span className="truncate text-[13px] text-faint">{endpoint ? endpoint.description || host(endpoint.url) : "Removed endpoint"}</span>
        </div>
        <div className="truncate text-[13px] text-muted" title={d.last_error ?? undefined}>
          {detail}
          <span className="hidden sm:inline"> · {fmtDateTime(d.created_at, tz)}</span>
        </div>
      </div>
      {d.status === "failed" && endpoint?.enabled ? (
        <form action={retryDeliveryAction}>
          <input type="hidden" name="id" value={d.id} />
          <SubmitButton className="btn-secondary btn-sm" pending="Retrying…">Retry</SubmitButton>
        </form>
      ) : null}
    </li>
  );
}

function VerifySnippet() {
  const code = [
    `// Node.js: check a delivery really came from ENQOR`,
    `const [t, v1] = req.headers["enqor-signature"].split(",").map((p) => p.split("=")[1]);`,
    `const expected = crypto.createHmac("sha256", WEBHOOK_SECRET)`,
    `  .update(t + "." + rawBody).digest("hex");`,
    `const ok = expected === v1 && Math.abs(Date.now() / 1000 - Number(t)) < 300;`,
  ];
  return (
    <details className="group mt-4 rounded-[14px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 text-[14px] text-ink" style={{ fontWeight: 500 }}>
        How to check a delivery is genuine
        <Chevron />
      </summary>
      <div className="border-t border-line px-5 py-4">
        <p className="text-[13px] text-muted">
          Each request is a JSON <code className="font-mono">POST</code> with headers <code className="font-mono">ENQOR-Event</code>,{" "}
          <code className="font-mono">ENQOR-Delivery</code> and <code className="font-mono">ENQOR-Signature: t=…,v1=…</code>. Reply with any 2xx within 10 seconds.
        </p>
        <pre className="mt-3 overflow-x-auto rounded-[10px] bg-[#1d1b19] px-4 py-3 font-mono text-[12.5px] leading-6 text-[#f2efe8]">{code.join("\n")}</pre>
      </div>
    </details>
  );
}

// ---- API key rows ------------------------------------------------------------------------------

function KeyRow({ k, tz }: { k: ApiKey; tz: string }) {
  const off = Boolean(k.revoked_at);
  return (
    <li className="flex items-center gap-3 border-b border-line px-5 py-3.5 last:border-b-0">
      <span className={`grid h-9 w-9 flex-none place-items-center rounded-[10px] ${off ? "bg-raised text-faint" : "bg-[#fbe3ec] text-[#a12a5e]"}`} aria-hidden>
        <KeyGlyph />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`truncate text-[14px] ${off ? "text-muted line-through decoration-faint" : "text-ink"}`} style={{ fontWeight: 500 }}>
            {k.name}
          </span>
          <code className="hidden flex-none font-mono text-[12px] text-faint sm:inline">{maskApiKey(k)}</code>
        </div>
        <div className="mt-0.5 truncate text-[13px] text-muted">
          <code className="font-mono text-[12px] text-faint sm:hidden">{maskApiKey(k)} · </code>
          {off ? `Revoked ${fmtDateTime(k.revoked_at, tz)}` : k.last_used_at ? `Last used ${timeAgo(k.last_used_at)} ago` : "Never used"}
          <span className="hidden sm:inline"> · Created {fmtDateTime(k.created_at, tz)}</span>
        </div>
      </div>
      {off ? (
        <Badge tone="quiet">Revoked</Badge>
      ) : (
        <form action={revokeApiKeyAction}>
          <input type="hidden" name="id" value={k.id} />
          <SubmitButton className="btn-danger btn-sm" pending="Revoking…" confirm={`Revoke “${k.name}”? Anything using this key will stop working straight away.`}>
            Revoke
          </SubmitButton>
        </form>
      )}
    </li>
  );
}

function UsageSnippet({ baseUrl }: { baseUrl: string }) {
  const lines = [
    `curl -X POST ${baseUrl}/api/enquiries \\`,
    `  -H "Authorization: Bearer enq_live_…" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"name":"Jordan Lee","phone":"+15125550142","message":"AC not cooling"}'`,
  ];
  return (
    <details className="group mt-4 rounded-[14px] bg-surface shadow-[0_0_0_1px_var(--color-line)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 text-[14px] text-ink" style={{ fontWeight: 500 }}>
        How a server sends an enquiry
        <Chevron />
      </summary>
      <div className="border-t border-line px-5 py-4">
        <pre className="overflow-x-auto rounded-[10px] bg-[#1d1b19] px-4 py-3 font-mono text-[12.5px] leading-6 text-[#f2efe8]">{lines.join("\n")}</pre>
        <p className="mt-2.5 text-[13px] text-muted">Send a phone number or an email (or both). The enquiry is handled exactly like one from your web form.</p>
      </div>
    </details>
  );
}

function Chevron() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="text-faint transition-transform group-open:rotate-180" aria-hidden>
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}
