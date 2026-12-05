"use client";
import { useState } from "react";
import { Select, type SelectOption } from "@/components/select";
import { SubmitButton } from "@/components/submit-button";

/** Add-a-follow-up form: what, when (with quick picks), who, and an optional note. */
export function TaskForm({
  action,
  kinds,
  people,
  defaultAssignee,
  presets,
  idPrefix = "t",
}: {
  action: (fd: FormData) => void | Promise<void>;
  kinds: SelectOption[];
  people: SelectOption[];
  defaultAssignee: string;
  presets: Array<{ label: string; value: string }>;
  idPrefix?: string;
}) {
  const [due, setDue] = useState(presets[2]?.value ?? "");
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${idPrefix}-kind`}>
            What
          </label>
          <Select id={`${idPrefix}-kind`} name="kind" defaultValue="call_back" options={kinds} />
        </div>
        <div>
          <label className="label" htmlFor={`${idPrefix}-who`}>
            Who
          </label>
          <Select id={`${idPrefix}-who`} name="assignee" defaultValue={defaultAssignee} options={people} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-due`}>
          When
        </label>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setDue(p.value)}
              aria-pressed={due === p.value}
              className={`h-8 rounded-full px-3 text-[13px] transition-colors ${
                due === p.value ? "bg-ink text-white" : "bg-surface text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <input
          id={`${idPrefix}-due`}
          name="due"
          type="datetime-local"
          required
          value={due}
          onChange={(e) => setDue(e.target.value)}
          className="input num w-full sm:w-[240px]"
        />
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-note`}>
          Note <span className="text-faint">(optional)</span>
        </label>
        <input id={`${idPrefix}-note`} name="note" className="input" placeholder="e.g. after 3 PM, ask about the second unit" maxLength={200} />
      </div>
      <div className="flex justify-end">
        <SubmitButton pending="Adding…">Add follow-up</SubmitButton>
      </div>
    </form>
  );
}
