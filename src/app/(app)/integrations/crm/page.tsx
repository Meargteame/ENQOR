import Link from "next/link";
import { hasFeature, planNameFor } from "@/lib/plan-gates";
import { PageHeader } from "@/components/ui";
import { listEndpoints } from "@/lib/integrations/webhooks";
import { automationService } from "@/lib/integrations/overview";
import { requireIntegrationsAdmin } from "../_components/guard";
import { getSummary } from "@/lib/integrations/credentials";
import { jobberConfigured } from "@/lib/integrations/crm";

export const metadata = { title: "CRM · Integrations · ENQOR" };

/** Fields in every webhook event, in the words a CRM uses. */
const FIELDS: Array<[string, string]> = [
  ["lead.name", "Contact name"],
  ["lead.phone", "Phone"],
  ["lead.email", "Email"],
  ["lead.address", "Address or ZIP"],
  ["lead.service_type", "Service needed (e.g. no_cool)"],
  ["lead.status", "Status (new, booked, lost…)"],
  ["lead.source", "Where it came from (call, text, form…)"],
  ["lead.url", "Link back to the lead in ENQOR"],
  ["type", "What happened (lead.created, lead.booked…)"],
];

const STEPS: Array<{ title: string; body: React.ReactNode }> = [
  {
    title: "Start a new automation",
    body: (
      <>
        In <b>Zapier</b>, create a Zap with the trigger <b>Webhooks by Zapier → Catch Hook</b>. In <b>Make</b>, add <b>Webhooks → Custom webhook</b>. Copy the address it gives you.
      </>
    ),
  },
  {
    title: "Add that address in ENQOR",
    body: (
      <>
        On <Link href="/integrations/webhooks" className="link">Webhooks</Link>, add an endpoint with that address. Pick <b>New lead</b> and <b>Lead booked</b> (add others if your CRM tracks them). Press <b>Send test</b> so Zapier or Make sees a sample.
      </>
    ),
  },
  {
    title: "Add your CRM as the action",
    body: <>Choose your CRM’s “create or update contact” (or client/customer) action, then match the fields using the table below.</>,
  },
  {
    title: "Turn it on",
    body: <>Each new lead is sent to your CRM as it happens, and this page shows it as connected.</>,
  },
];

export default async function CrmPage() {
  const { ctx, denied } = await requireIntegrationsAdmin();
  if (denied) return denied;
  const endpoints = await listEndpoints(ctx.org.id);
  const linked = endpoints.map((e) => ({ ...e, via: automationService(e.url) })).filter((e) => e.via);
  const live = linked.filter((e) => e.enabled);
  const [hcp, jobber] = await Promise.all([getSummary(ctx.org.id, "housecallpro"), getSummary(ctx.org.id, "jobber")]);
  const onPlan = hasFeature(ctx.org, "fieldCrm");
  const direct = [
    { id: "housecallpro", name: "Housecall Pro", how: "Paste an API key (MAX plan)", s: hcp, available: onPlan },
    { id: "jobber", name: "Jobber", how: "Sign in to Jobber and allow access", s: jobber, available: onPlan && jobberConfigured() },
  ];

  return (
    <div className="mx-auto max-w-[880px] space-y-6">
      <PageHeader
        title="Connect your CRM"
        crumb={<Link href="/integrations" className="link">Integrations</Link>}
        finding={
          live.length
            ? `Connected through ${[...new Set(live.map((e) => e.via))].join(" and ")}.`
            : "Send every new lead straight into Housecall Pro or Jobber, or to any CRM through Zapier or Make. No code."
        }
      />

      <section className="panel overflow-hidden">
        <h2 className="h2 border-b border-line px-5 py-3.5">Direct connections</h2>
        <ul>
          {direct.map((d, i) => {
            const on = d.s && d.s.status !== "failed";
            return (
              <li key={d.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 ${i ? "border-t border-line" : ""}`}>
                <span className={`h-2 w-2 flex-none rounded-full ${on ? "bg-lime" : d.s ? "bg-negative" : "bg-control"}`} aria-hidden />
                <span className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{d.name}</span>
                <span className="text-[13px] text-muted">
                  {on ? "Connected: new leads go here automatically" : d.s ? (d.s.last_error ?? "Connection failed") : d.available ? d.how : !onPlan ? planNameFor("fieldCrm").replace(/^the/, "On the") : "Coming soon (use Zapier or Make below)"}
                </span>
                {d.available || (d.s && onPlan) ? (
                  <Link href={`/integrations/accounts/${d.id}`} className="link ml-auto text-[13px]">{d.s ? "Manage" : "Connect"}</Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {/* The route a lead takes, as three tiles */}
      <div className="panel grid grid-cols-1 items-center gap-3 p-5 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:p-6">
        {[
          { t: "ENQOR", d: "A lead comes in or is booked", tile: "bg-[#fbe3ec] text-[#a12a5e]" },
          { t: "Zapier or Make", d: "Receives the webhook", tile: "bg-[#fbeedd] text-warning" },
          { t: "Your CRM", d: "Contact created or updated", tile: "bg-positive-bg text-positive" },
        ].map((s, i) => (
          <div key={s.t} className="contents">
            {i ? (
              <svg className="mx-auto rotate-90 text-faint sm:rotate-0" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 10h12M12 6l4 4-4 4" />
              </svg>
            ) : null}
            <div className="flex items-center gap-3">
              <span className={`grid h-9 w-9 flex-none place-items-center rounded-[10px] text-[13px] ${s.tile}`} style={{ fontWeight: 600 }} aria-hidden>{i + 1}</span>
              <div className="min-w-0">
                <div className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{s.t}</div>
                <div className="text-[13px] text-muted">{s.d}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {linked.length ? (
        <section className="panel overflow-hidden">
          <h2 className="h2 border-b border-line px-5 py-3.5">Your connections</h2>
          <ul>
            {linked.map((e, i) => (
              <li key={e.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 ${i ? "border-t border-line" : ""}`}>
                <span className={`h-2 w-2 flex-none rounded-full ${e.enabled ? "bg-lime" : "bg-control"}`} aria-hidden />
                <span className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{e.description || e.via}</span>
                <span className="text-[13px] text-muted">{e.via} · {e.enabled ? "on" : "off"} · {e.events.length} {e.events.length === 1 ? "event" : "events"}</span>
                <Link href="/integrations/webhooks" className="link ml-auto text-[13px]">Manage</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="panel overflow-hidden">
        <h2 className="h2 border-b border-line px-5 py-3.5">Set it up in four steps</h2>
        <ol className="relative px-5 py-5">
          <span className="absolute top-7 bottom-7 left-[31px] w-px bg-line" aria-hidden />
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative grid grid-cols-[24px_1fr] gap-4 pb-6 last:pb-0">
              <span className="num grid h-6 w-6 place-items-center rounded-full bg-ink text-[12px] text-white ring-4 ring-white" style={{ fontWeight: 600 }} aria-hidden>{i + 1}</span>
              <div>
                <div className="text-[15px] text-ink" style={{ fontWeight: 500 }}>{s.title}</div>
                <p className="mt-0.5 text-[14px] leading-6 text-muted [&_b]:text-ink [&_b]:font-medium">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel overflow-hidden">
        <h2 className="h2 border-b border-line px-5 py-3.5">Fields to match</h2>
        <dl className="divide-y divide-line text-[14px]">
          {FIELDS.map(([k, v]) => (
            <div key={k} className="grid grid-cols-1 gap-0.5 px-5 py-2.5 sm:grid-cols-[220px_1fr] sm:gap-4">
              <dt><code className="rounded bg-paper px-1.5 py-0.5 text-[13px] text-ink">{k}</code></dt>
              <dd className="text-muted">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-line bg-paper px-5 py-3 text-[13px] text-muted">
          Which CRM actions are available depends on your CRM and your Zapier or Make plan. Events are signed, so you can verify they came from ENQOR (see Webhooks).
        </p>
      </section>
    </div>
  );
}
