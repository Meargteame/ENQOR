import Link from "next/link";
import { notFound } from "next/navigation";
import { isOptedOut } from "@/lib/sales/model";
import { emailAiReady } from "@/lib/ai/claude";
import { businessDetail, requireOperator } from "@/lib/ops";
import { activitiesFor, getCompany, getSettings, listTemplates, orgOptions } from "@/lib/sales/data";
import { linksFromNotes } from "@/lib/sales/contact";
import { QUICK_LOGS, ACTIVITY_LABEL, daysBetween, localDate } from "@/lib/sales/model";
import { OFFER } from "@/lib/offer";
import { Badge, PageHeader, money } from "@/components/ui";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";
import { EmailWriter } from "../../_components/email-writer";
import { deleteCompanyAction, findEmailAction, linkOrgAction, nextDateAction, noteAction, quickLogAction, updateCompanyAction } from "../../actions";
import { ActivityItem, CompanyPhoto, ContactLinkList, PhoneLink, NextStep, Panel, StageBadge, fmtDay } from "../../_components/bits";
import { CompanyForm } from "../../_components/company-form";
import { ClientSetupPanel } from "../../_components/client-setup";
import { EmailBox, PilotForm, SetupList, StageForm } from "../../_components/company-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function CrmCompany({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lose?: string }> }) {
  await requireOperator();
  const { id } = await params;
  const { lose } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = await getCompany(id);
  if (!c) notFound();
  const [s, acts, templates, orgs] = await Promise.all([getSettings(), activitiesFor(id), listTemplates(), orgOptions()]);
  const biz = c.org_id ? await businessDetail(c.org_id).catch(() => null) : null;
  const today = localDate(new Date(), s.timezone);
  const links = linksFromNotes(c.notes);
  const never = isOptedOut(c);
  const pilotDay = c.pilot_start ? Math.max(0, daysBetween(c.pilot_start, today)) + 1 : null;
  const showPilot = c.stage === "pilot" || c.stage === "paying" || !!c.pilot_start;
  const site = c.website ? (c.website.startsWith("http") ? c.website : `https://${c.website}`) : null;

  return (
    <>
      <PageHeader
        crumb={c.stage === "prospect" ? <Link href="/crm/companies" className="link">Companies</Link> : <Link href="/crm/pipeline" className="link">Pipeline</Link>}
        title={
          <span className="flex items-center gap-3">
            <CompanyPhoto name={c.name} photo={links.photo} />
            <span className="min-w-0">{c.name}</span>
          </span>
        }
        finding={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StageBadge stage={c.stage} />
            {c.owner_name ? <span>{c.owner_name}</span> : null}
            {c.city || c.state ? <span>{[c.city, c.state].filter(Boolean).join(", ")}</span> : null}
            {c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : null}
            {c.phone ? <PhoneLink phone={c.phone} /> : null}
            {site ? <a className="link" href={site} target="_blank" rel="noopener noreferrer">Website ↗</a> : null}
            <ContactLinkList links={links} />
            {links.open24 ? <Badge tone="info">Says 24/7</Badge> : null}
          </span>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 content-start gap-5">
          <Panel title="Log what happened" aside="Moves the stage forward for you">
            <div className="grid gap-4 px-5 py-4">
              <div className="flex flex-wrap gap-2">
                {QUICK_LOGS.filter((t) => !never || (t !== "email" && t !== "followup")).map((t) => (
                  <form key={t} action={quickLogAction}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="type" value={t} />
                    <SubmitButton pending="…" className="btn-secondary btn-sm">{ACTIVITY_LABEL[t]}</SubmitButton>
                  </form>
                ))}
              </div>
              <form action={noteAction} className="grid gap-2">
                <input type="hidden" name="id" value={c.id} />
                <label htmlFor="note" className="sr-only">Note</label>
                <textarea id="note" name="body" rows={2} className="textarea" placeholder="Add a note — what they said, what to do next…" required />
                <SubmitButton pending="Saving…" className="btn-primary btn-sm justify-self-start">Add note</SubmitButton>
              </form>
            </div>
          </Panel>

          {never ? (
            <Panel title="Email">
              <p className="px-5 py-4 text-[14px] text-muted">They asked for no more emails. ENQOR won&apos;t write to them, add them or suggest them again.</p>
            </Panel>
          ) : <Panel title="Email" aside={c.stage === "prospect" ? "First email" : "Follow-up"}>
            {c.website && (!c.email || !links.photo) ? (
              <form action={findEmailAction} className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
                <input type="hidden" name="id" value={c.id} />
                <span className="flex-1 text-[14px] text-muted">{c.email ? "ENQOR can look on their website for a picture and other ways to reach them." : links.form ? "No email yet, but they have a contact form (link at the top). ENQOR can look on their website again." : "No email yet. ENQOR can look on their website."}</span>
                <SubmitButton pending="Searching their website…" className="btn-secondary btn-sm">Check their website</SubmitButton>
              </form>
            ) : null}
            {c.stage === "prospect" ? <EmailWriter c={{ id: c.id, email: c.email, website: c.website, stage: c.stage }} ai={emailAiReady()} missing={[!s.your_name && "your name", !s.address && "your mailing address"].filter((x): x is string => !!x)} /> : null}
            <EmailBox c={c} templates={templates} settings={s} />
          </Panel>}

          <Panel title="Timeline" aside={`${acts.length} entr${acts.length === 1 ? "y" : "ies"}`}>
            {acts.length ? (
              <ul className="divide-y divide-line px-5">{acts.map((a) => <ActivityItem key={a.id} a={a} tz={s.timezone} />)}</ul>
            ) : (
              <p className="px-5 py-4 text-[14px] text-muted">Nothing logged yet.</p>
            )}
          </Panel>

          <Panel title="Details">
            <div className="px-5 py-4">
              <CompanyForm action={updateCompanyAction} company={c} />
            </div>
          </Panel>
        </div>

        <div className="grid content-start gap-5">
          <Panel title="Stage">
            <div className="grid gap-4 px-5 py-4">
              <StageForm key={c.stage} c={c} lose={lose === "1" && c.stage !== "lost"} />
              <form action={nextDateAction} className="grid gap-2 border-t border-line pt-4">
                <input type="hidden" name="id" value={c.id} />
                <div className="flex items-center justify-between">
                  <label className="label !mb-0" htmlFor="next_date">Next step</label>
                  <span className="text-[13px]"><NextStep c={c} today={today} /></span>
                </div>
                <div className="flex gap-2">
                  <input id="next_date" name="next_date" type="date" defaultValue={c.next_date ?? ""} className="input" />
                  <SubmitButton pending="…" className="btn-secondary btn-sm">Set</SubmitButton>
                </div>
              </form>
            </div>
          </Panel>

          {c.stage === "lost" ? null : <ClientSetupPanel c={c} today={today} />}

          {showPilot ? (
            <Panel title={c.stage === "paying" ? "Customer" : "First month"} aside={c.stage === "paying" && c.price ? `${money(c.price)}/mo` : pilotDay && c.stage === "pilot" ? `Day ${pilotDay} of ${OFFER.guaranteeDays}` : undefined}>
              <div className="grid gap-5 px-5 py-4">
                <PilotForm c={c} />
                <div className="border-t border-line pt-4">
                  <h3 className="mb-1 text-[14px] text-ink" style={{ fontWeight: 500 }}>Setup checklist</h3>
                  <SetupList id={c.id} setup={c.setup ?? {}} />
                </div>
              </div>
            </Panel>
          ) : null}

          <Panel title="ENQOR account">
            <div className="grid gap-3 px-5 py-4">
              {biz ? (
                <div className="grid gap-2 text-[14px]">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/ops/${biz.org.id}`} className="link truncate" style={{ fontWeight: 500 }}>{biz.org.name}</Link>
                    {biz.org.automation_paused ? <Badge tone="warning">Paused</Badge> : <Badge tone="positive">Live</Badge>}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <Stat label="Leads 30d" value={biz.leads.last30} />
                    <Stat label="Booked 30d" value={biz.leads.booked30} />
                    <Stat label="All leads" value={biz.leads.total} />
                  </div>
                  <div className="text-[13px] text-faint">
                    {biz.org.has_number ? "Twilio number connected" : "No Twilio number yet"} · {biz.team.length} on team · since {fmtDay(biz.org.created_at, true)}
                  </div>
                </div>
              ) : c.org_id ? (
                <p className="text-[14px] text-muted">Linked account not found.</p>
              ) : (
                <p className="text-[14px] text-muted">Link their ENQOR account to see their leads here.</p>
              )}
              <form action={linkOrgAction} className="flex gap-2">
                <input type="hidden" name="id" value={c.id} />
                <div className="min-w-0 flex-1">
                  <Select name="org_id" defaultValue={c.org_id ?? ""} options={[{ value: "", label: "Not linked" }, ...orgs.map((o) => ({ value: o.id, label: o.name }))]} aria-label="ENQOR account" />
                </div>
                <SubmitButton pending="…" className="btn-secondary btn-sm">Link</SubmitButton>
              </form>
            </div>
          </Panel>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-faint">
            <span>Added {fmtDay(c.created_at, true)}{c.source ? ` · ${c.source}` : ""}</span>
            {never ? <span>Kept, so it can&apos;t come back</span> : <form action={deleteCompanyAction}>
              <input type="hidden" name="id" value={c.id} />
              <SubmitButton pending="Deleting…" className="btn-danger btn-sm" confirm={`Delete ${c.name} and its timeline? This can't be undone.`}>Delete</SubmitButton>
            </form>}
          </div>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-[10px] bg-paper px-2 py-2">
      <div className="num text-[18px] text-ink">{value}</div>
      <div className="text-[12px] text-faint">{label}</div>
    </div>
  );
}
