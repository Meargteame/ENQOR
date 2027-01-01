import { SubmitButton } from "@/components/submit-button";
import { Badge, fmtPhone } from "@/components/ui";
import { OFFER, firstInvoice, usd } from "@/lib/offer";
import { CARRIERS } from "@/lib/onboarding/forwarding";
import { checkGuarantee, type GuaranteeCheck } from "@/lib/onboarding/guarantee";
import { phoneRoute } from "@/lib/onboarding/provision";
import { loadSetup, type Step } from "@/lib/onboarding/store";
import type { Company } from "@/lib/sales/model";
import { invoiceSentAction, reopenFormAction, retrySetupAction } from "../actions";
import { Panel, fmtDay } from "./bits";
import { OpenClientForm } from "./company-client";

const STEP_LABEL: Record<Step, string> = {
  account: "Opening their phone account",
  number: "Getting their number",
  profile: "Sending their business details",
  trust: "Sending their business details",
  brand: "Registering the business",
  brand_wait: "Waiting for carriers to approve the business",
  service: "Preparing texting",
  campaign: "Registering what they text",
  campaign_wait: "Waiting for carriers to approve texting",
  done: "Texting is live",
};

const VERDICT: Record<GuaranteeCheck["verdict"], (g: GuaranteeCheck) => string> = {
  running: (g) => `Still running until ${fmtDay(g.ends)}. Nobody has replied yet, so look at their first texts with them.`,
  no_refund: () => "Callers are replying, so no refund is due.",
  too_few: () => `Fewer than ${OFFER.guaranteeMinCalls} calls from mobiles were missed, so no refund is due.`,
  refund: () => "Nobody replied. The promise applies: refund the first month.",
};

/** Pay, form, phone line, live: where this client is, and what's yours to do next. */
export async function ClientSetupPanel({ c, today }: { c: Company; today: string }) {
  const setup = c.org_id ? await loadSetup(c.org_id).catch(() => null) : null;
  const guarantee = c.org_id && c.pilot_start ? await checkGuarantee(c.org_id, c.pilot_start, today).catch(() => null) : null;
  const managed = phoneRoute() === "managed";
  const invoiced = Boolean(c.setup?.invoiced);
  const badge = !c.paid_since ? <Badge>{invoiced ? "Invoice sent" : "Not paid yet"}</Badge> : !setup || setup.formOpen ? <Badge tone="warning">Waiting for their form</Badge> : setup.status === "needs_you" ? <Badge tone="warning">Needs you</Badge> : null;

  return (
    <Panel title="Client setup" aside={badge}>
      <div className="grid gap-4 px-5 py-4 text-[14px]">
        {!c.paid_since || !c.org_id || !setup ? (
          <>
            <p className="text-muted">
              {c.paid_since && c.org_id
                ? `Paid ${fmtDay(c.paid_since)}. The form was sent and isn't filled in yet.`
                : invoiced
                  ? "When the money is in your account, press this. It opens their account and emails them the one form."
                  : `Send them an invoice for ${usd(firstInvoice(c).amount)} first, for ${firstInvoice(c).covers}. Nothing is bought, and no form is sent, before it's paid.`}
            </p>
            {!c.paid_since && !invoiced ? (
              <form action={invoiceSentAction}>
                <input type="hidden" name="id" value={c.id} />
                <SubmitButton pending="Saving…" className="btn-secondary btn-sm">I sent the invoice</SubmitButton>
              </form>
            ) : null}
            <OpenClientForm id={c.id} today={c.paid_since ?? today} resend={Boolean(c.paid_since && c.org_id)} />
          </>
        ) : (
          <>
            <dl className="grid gap-2">
              <Row k="First payment" v={fmtDay(c.paid_since)} />
              <Row k="Form" v={setup.formOpen ? "Open again for them to check" : `Sent ${fmtDay(setup.submittedAt)}`} />
              <Row k="Business phone" v={`${fmtPhone(setup.form.businessPhone)}, ${CARRIERS.find((x) => x.value === setup.form.carrier)?.label.replace(/ \(.*/, "")}`} />
              <Row k="Contact" v={`${setup.form.firstName} ${setup.form.lastName}, ${fmtPhone(setup.form.mobile)}`} />
              {managed ? <Row k="Phone line" v={STEP_LABEL[setup.step]} /> : null}
            </dl>
            {managed ? (
              setup.problem && setup.status === "needs_you" ? <p className="rounded-[10px] bg-warning-bg px-3 py-2 text-ink">{setup.problem}</p> : null
            ) : (
              <p className="rounded-[10px] bg-paper px-3 py-2 text-muted">
                ENQOR can&rsquo;t hold phone accounts yet, so set theirs up with them on one short call. The steps are in docs/ONBOARDING.md, and the checklist below keeps track.
              </p>
            )}
            {setup.status !== "done" && !setup.formOpen ? (
              <div className="flex flex-wrap gap-2">
                {managed && setup.status === "needs_you" ? (
                  <form action={retrySetupAction}>
                    <input type="hidden" name="org_id" value={c.org_id} />
                    <SubmitButton pending="Trying…" className="btn-primary btn-sm">Try again</SubmitButton>
                  </form>
                ) : null}
                <form action={reopenFormAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <SubmitButton pending="Opening…" className="btn-secondary btn-sm" confirm={`Email ${c.name} to check their details?`}>Ask them to check the form</SubmitButton>
                </form>
              </div>
            ) : null}
          </>
        )}
        {guarantee ? (
          <div className="border-t border-line pt-4">
            <h3 className="text-ink" style={{ fontWeight: 500 }}>Refund promise</h3>
            <p className="mt-1 text-muted">
              {guarantee.texted} missed {guarantee.texted === 1 ? "call" : "calls"} from mobiles, {guarantee.replied} {guarantee.replied === 1 ? "caller" : "callers"} replied. {VERDICT[guarantee.verdict](guarantee)}
            </p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{k}</dt>
      <dd className="m-0 text-right text-ink">{v}</dd>
    </div>
  );
}
