import type { Metadata } from "next";
import { requireOperator } from "@/lib/ops";
import { ensureSeeded, getSettings, listCompanies, listTasks } from "@/lib/sales/data";
import { dueState, localDate } from "@/lib/sales/model";
import { CrmShell } from "./_components/crm-shell";

export const metadata: Metadata = { title: "Sales CRM · ENQOR", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Private sales CRM for whoever runs ENQOR (OPS_ADMIN_EMAILS). Everyone else gets a 404. */
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const op = await requireOperator();
  await ensureSeeded();
  const [companies, tasks, s] = await Promise.all([listCompanies(), listTasks(), getSettings()]);
  const today = localDate(new Date(), s.timezone);
  const due = companies.filter((c) => dueState(c, today) === "late" || dueState(c, today) === "today").length;
  return (
    <CrmShell
      email={op.email}
      due={due}
      tasksOpen={tasks.filter((t) => !t.done_at).length}
      pilots={companies.filter((c) => c.stage === "pilot").length}
    >
      {children}
    </CrmShell>
  );
}
