import { requireOperator } from "@/lib/ops";
import { getSettings, listTemplates } from "@/lib/sales/data";
import { TEMPLATE_VARS } from "@/lib/sales/model";
import { EmptyState, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { currentOfferAction, deleteTemplateAction, newTemplateAction } from "../actions";
import { Panel } from "../_components/bits";
import { TemplateForm } from "../_components/misc-client";

export const dynamic = "force-dynamic";

export default async function CrmTemplates() {
  await requireOperator();
  const [templates, s] = await Promise.all([listTemplates(), getSettings()]);
  const missing = [!s.your_name && "your name", !s.address && "mailing address", !s.youtube && "YouTube link"].filter(Boolean);
  return (
    <>
      <PageHeader
        title="Email templates"
        finding={<>These fill in for each company: {TEMPLATE_VARS.map((v) => <code key={v} className="mr-1 rounded bg-paper px-1 text-[13px]">{v}</code>)}</>}
        actions={
          <>
            <form action={currentOfferAction}>
              <SubmitButton pending="Updating…" className="btn-secondary" confirm="Rewrite the standard emails with the current offer? Your changes to those emails are lost. Emails you added yourself stay.">Use the current offer</SubmitButton>
            </form>
            <form action={newTemplateAction}><SubmitButton pending="Adding…">New template</SubmitButton></form>
          </>
        }
      />
      {missing.length ? <p className="mb-4 text-[14px] text-warning">Set {missing.join(", ")} in Settings so the templates fill in completely.</p> : null}
      {templates.length ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {templates.map((t) => (
            <Panel
              key={t.id}
              title={t.name}
              aside={
                <form action={deleteTemplateAction}>
                  <input type="hidden" name="id" value={t.id} />
                  <SubmitButton pending="…" className="text-[13px] text-faint hover:text-negative" confirm={`Delete the “${t.name}” template?`}>Delete</SubmitButton>
                </form>
              }
            >
              <div className="px-5 py-4"><TemplateForm t={t} /></div>
            </Panel>
          ))}
        </div>
      ) : (
        <EmptyState title="No templates." action={<form action={newTemplateAction}><SubmitButton pending="Adding…">New template</SubmitButton></form>} />
      )}
    </>
  );
}
