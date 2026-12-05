import Link from "next/link";
import type { Task } from "@/lib/types";
import { AssigneeAvatar, type People } from "../../leads/_components/shared";
import { completeTaskAction, rescheduleTaskAction } from "../../actions";
import { TaskKindTile, dueState, fmtDue, taskTitle } from "./task-bits";

/**
 * One follow-up: tick to complete, what it is, (optionally) which lead, when it's due, who has it,
 * and a Snooze menu with quick re-times. Works without client JS (plain forms).
 */
export function TaskRow({
  task,
  now,
  tz,
  people,
  lead,
  presets,
}: {
  task: Task;
  now: Date;
  tz: string;
  people: People;
  lead?: { id: string; name: string } | null;
  presets: Array<{ label: string; value: string }>;
}) {
  const done = Boolean(task.done_at);
  const state = done ? "later" : dueState(task.due_at, now, tz);
  const dueTone = state === "overdue" ? "text-negative" : state === "today" ? "text-warning" : "text-faint";
  return (
    <li className={`flex items-center gap-3 px-4 py-3 ${done ? "opacity-60" : ""}`}>
      {done ? (
        <span aria-label="Done" className="grid h-6 w-6 flex-none place-items-center rounded-full bg-positive text-white">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
        </span>
      ) : (
        <form action={completeTaskAction.bind(null, task.id)} className="flex-none">
          <button
            type="submit"
            title="Mark done"
            className="group grid h-6 w-6 place-items-center rounded-full border-[1.5px] border-control text-transparent transition-colors hover:border-positive hover:bg-positive-bg hover:text-positive"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m3.5 8.5 3 3 6-7" />
            </svg>
            <span className="sr-only">Mark done</span>
          </button>
        </form>
      )}
      <TaskKindTile kind={task.kind} />
      <div className="min-w-0 flex-1">
        <div className={`truncate text-[14px] ${done ? "text-muted line-through" : "text-ink"}`} style={{ fontWeight: 500 }}>
          {taskTitle(task.kind, task.note)}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
          {lead ? (
            <Link href={`/leads/${lead.id}`} className="truncate text-muted hover:text-ink hover:underline">
              {lead.name}
            </Link>
          ) : null}
          {lead ? <span className="text-faint">·</span> : null}
          <span className={`num ${dueTone}`} style={state === "overdue" ? { fontWeight: 500 } : undefined}>
            {done ? `Done ${fmtDue(task.done_at!, now, tz).replace(/^(Today|Yesterday|Tomorrow) /, (m) => m.toLowerCase())}` : state === "overdue" ? `Overdue · was due ${fmtDue(task.due_at, now, tz)}` : fmtDue(task.due_at, now, tz)}
          </span>
          {task.attempts ? (
            <>
              <span className="text-faint">·</span>
              <span className="num text-faint">
                {task.attempts} {task.attempts === 1 ? "try" : "tries"}
                {!done && task.last_outcome ? `, last: ${task.last_outcome === "voicemail" ? "voicemail" : "no answer"}` : ""}
              </span>
            </>
          ) : null}
        </div>
      </div>
      {!done ? (
        <details className="relative flex-none">
          <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-full px-3 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink [&::-webkit-details-marker]:hidden">
            Snooze
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
              <path d="m3 4.5 3 3 3-3" />
            </svg>
          </summary>
          <div className="absolute right-0 z-40 mt-1.5 w-max min-w-[170px] rounded-[12px] bg-white p-1.5 shadow-[0_0_0_1px_var(--color-line),0_12px_32px_-12px_rgb(37_37_37/0.28)]">
            {presets.map((p) => (
              <form key={p.label} action={rescheduleTaskAction.bind(null, task.id)}>
                <input type="hidden" name="due" value={p.value} />
                <button type="submit" className="block w-full rounded-[8px] px-2.5 py-2 text-left text-[14px] text-muted hover:bg-[#f3f0e8] hover:text-ink">
                  {p.label}
                </button>
              </form>
            ))}
          </div>
        </details>
      ) : null}
      <AssigneeAvatar person={task.assigned_to ? people[task.assigned_to] : null} size={24} showEmpty />
    </li>
  );
}
