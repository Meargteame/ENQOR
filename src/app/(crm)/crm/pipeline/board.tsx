"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PIPELINE_STAGES, STAGE_LABEL, dueState, type Stage } from "@/lib/sales/model";
import { money } from "@/components/ui";
import { moveStageAction } from "../actions";
import { StageBadge, fmtDay } from "../_components/bits";

type Card = { id: string; name: string; owner_name: string | null; city: string | null; stage: Stage; next_date: string | null; price: number | null };

/** Past this many, a column says how many more there are: with 100 emails a day it would never end. */
const SHOWN = 25;

export function Board({ companies, today }: { companies: Card[]; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [over, setOver] = useState<Stage | null>(null);
  const [cards, move] = useOptimistic(companies, (list: Card[], m: { id: string; stage: Stage }) => list.map((c) => (c.id === m.id ? { ...c, stage: m.stage } : c)));

  function drop(id: string, stage: Stage) {
    const c = cards.find((x) => x.id === id);
    if (!c || c.stage === stage) return;
    // Lost needs a reason: open the company page instead.
    if (stage === "lost") return router.push(`/crm/companies/${id}?lose=1`);
    start(async () => {
      move({ id, stage });
      await moveStageAction(id, stage);
    });
  }

  return (
    <div className={`-mx-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0 ${pending ? "cursor-progress" : ""}`}>
      <div className="grid min-w-max auto-cols-[248px] grid-flow-col gap-3 lg:min-w-0 lg:auto-cols-[minmax(152px,1fr)] lg:gap-2">
        {PIPELINE_STAGES.map((st) => {
          const list = cards.filter((c) => c.stage === st).sort((a, b) => (a.next_date ?? "9").localeCompare(b.next_date ?? "9"));
          return (
            <section
              key={st}
              aria-label={STAGE_LABEL[st]}
              onDragOver={(e) => { e.preventDefault(); setOver(st); }}
              onDragLeave={() => setOver((o) => (o === st ? null : o))}
              onDrop={(e) => { e.preventDefault(); setOver(null); drop(e.dataTransfer.getData("text/plain"), st); }}
              className={`flex min-h-[420px] flex-col gap-2 rounded-[18px] bg-paper p-2.5 transition-shadow ${over === st ? "ring-2 ring-data" : ""}`}
            >
              <div className="flex items-center justify-between px-1.5 pt-0.5 pb-1">
                <StageBadge stage={st} />
                <span className="num text-[13px] text-faint">{list.length}</span>
              </div>
              {list.slice(0, SHOWN).map((c) => {
                const d = dueState(c, today);
                return (
                  <Link
                    key={c.id}
                    href={`/crm/companies/${c.id}`}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}
                    className="wait-card block cursor-grab px-3 py-3 transition-shadow hover:shadow-[0_0_0_1px_var(--color-control)] active:cursor-grabbing"
                  >
                    <span className="line-clamp-2 text-[14px] leading-5 text-ink" style={{ fontWeight: 500 }}>{c.name}</span>
                    <span className="block truncate text-[12px] text-faint">{[c.owner_name, c.city].filter(Boolean).join(" · ") || "—"}</span>
                    {d ? (
                      <span className={`mt-1.5 block text-[12px] ${d === "late" ? "text-negative" : d === "today" ? "text-warning" : "text-muted"}`} style={{ fontWeight: 500 }}>
                        {d === "late" ? "Late · " : d === "today" ? "Due today" : "Next: "}{d === "today" ? "" : fmtDay(c.next_date)}
                      </span>
                    ) : null}
                    {st === "paying" && c.price ? <span className="mt-1.5 block text-[12px] text-positive">{money(c.price)}/mo</span> : null}
                  </Link>
                );
              })}
              {list.length > SHOWN ? <p className="px-1.5 py-1 text-[12px] text-faint">And {list.length - SHOWN} more. Search to find one.</p> : null}
              {list.length === 0 ? <div className="rounded-xl border border-dashed border-control px-3 py-6 text-center text-[12px] text-faint">Drop here</div> : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
