import { requireOperator } from "@/lib/ops";
import { getSettings } from "@/lib/sales/data";
import { PageHeader } from "@/components/ui";
import { Panel } from "../_components/bits";
import { BackupImport, CsvImport, SettingsForm, TestDigest } from "../_components/misc-client";

export const dynamic = "force-dynamic";

export default async function CrmSettings() {
  await requireOperator();
  const s = await getSettings();
  return (
    <>
      <PageHeader title="CRM settings" finding="Only you can see this CRM. Your customers never do." />
      <div className="grid max-w-[820px] gap-5">
        <Panel title="You and your outreach">
          <div className="px-5 py-4"><SettingsForm s={s} /></div>
        </Panel>
        <Panel title="Morning email" aside={s.morning_email ? `On · ${String(s.digest_hour).padStart(2, "0")}:00 ${s.timezone}` : "Off"}>
          <div className="grid gap-2 px-5 py-4">
            <p className="text-[14px] text-muted">Goes to the operator email(s). Lists who to follow up with today, who’s overdue and whose first month is ending.</p>
            <TestDigest />
          </div>
        </Panel>
        <section id="import" className="grid gap-5 scroll-mt-20">
          <Panel title="Import from Google Sheets (CSV)">
            <div className="px-5 py-4"><CsvImport /></div>
          </Panel>
          <Panel title="Import from ENQOR-CRM.html">
            <div className="px-5 py-4"><BackupImport /></div>
          </Panel>
        </section>
        <Panel title="Export">
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <p className="flex-1 text-[14px] text-muted">Download every company as a CSV you can open in Google Sheets.</p>
            <a href="/crm/export" className="btn-secondary btn-sm">Download CSV</a>
          </div>
        </Panel>
      </div>
    </>
  );
}
