import { requireOperator } from "@/lib/ops";
import { listTasks } from "@/lib/sales/data";
import { TASK_SECTIONS } from "@/lib/sales/tasks";
import { Meter, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { addTaskAction, deleteTaskAction } from "../actions";
import { Panel } from "../_components/bits";
import { TaskRow } from "../_components/misc-client";

export const dynamic = "force-dynamic";

export default async function CrmTasks() {
  await requireOperator();
  const tasks = await listTasks();
  const done = tasks.filter((t) => t.done_at).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return (
    <>
      <PageHeader title="My tasks" finding={`${done} of ${tasks.length} done. Everything you need to do to get ENQOR its first customers.`} />
      <div className="mb-6 max-w-[520px]"><Meter pct={pct} /></div>
      <div className="grid gap-5">
        {TASK_SECTIONS.map((sec) => {
          const list = tasks.filter((t) => t.section === sec.id);
          if (!list.length && sec.id !== "mine") return null;
          const left = list.filter((t) => !t.done_at).length;
          return (
            <Panel key={sec.id} title={sec.title} aside={list.length ? (left ? `${left} left` : "All done ✓") : undefined}>
              <div className="px-5">
                {sec.hint ? <p className="border-b border-line py-3 text-[14px] text-muted">{sec.hint}</p> : null}
                <ul className="divide-y divide-line">
                  {list.map((t) => (
                    <li key={t.id} className="flex items-start gap-2">
                      <div className="min-w-0 flex-1"><TaskRow t={t} /></div>
                      {!t.key ? (
                        <form action={deleteTaskAction} className="pt-3">
                          <input type="hidden" name="id" value={t.id} />
                          <SubmitButton pending="…" className="text-[13px] text-faint hover:text-negative" confirm="Delete this task?">Delete</SubmitButton>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {sec.id === "mine" ? (
                  <form action={addTaskAction} className="flex gap-2 border-t border-line py-3 first:border-t-0">
                    <label htmlFor="new-task" className="sr-only">New task</label>
                    <input id="new-task" name="title" className="input" placeholder="Add your own task" required maxLength={200} />
                    <SubmitButton pending="Adding…" className="btn-secondary btn-sm">Add</SubmitButton>
                  </form>
                ) : null}
              </div>
            </Panel>
          );
        })}
      </div>
    </>
  );
}
