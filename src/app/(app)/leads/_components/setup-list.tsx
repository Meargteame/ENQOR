import Link from "next/link";
import { hideSetupList } from "@/app/onboarding/actions";
import { SubmitButton } from "@/components/submit-button";
import { setupTodos } from "@/lib/setup";
import { adminDb } from "@/lib/supabase/admin";
import type { Organization } from "@/lib/types";

/** "Finish setup" on the Leads page, for owners and admins, until everything is done or they put it away. */
export async function SetupList({ org }: { org: Organization }) {
  if (org.settings.setup?.hideList) return null;
  const db = adminDb();
  const [calls, team, invited, imports] = await Promise.all([
    db.from("calls").select("id").eq("org_id", org.id).eq("simulated", false).limit(1),
    db.from("memberships").select("user_id").eq("org_id", org.id).limit(2),
    db.from("invitations").select("id").eq("org_id", org.id).limit(1),
    db.from("customer_imports").select("id").eq("org_id", org.id).limit(1),
  ]);
  const count = (r: { data: unknown[] | null }) => r.data?.length ?? 0;
  const todos = setupTodos(org, { calls: count(calls), team: count(team) + count(invited), imported: count(imports) > 0 });
  const done = todos.filter((t) => t.done).length;
  if (done === todos.length) return null;
  const next = todos.find((t) => !t.done);
  return (
    <section aria-labelledby="setup-h" className="panel">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-4">
        <h2 id="setup-h" className="text-[18px] leading-tight tracking-[-0.015em] text-ink" style={{ fontWeight: 500 }}>Finish setup</h2>
        <span className="text-[14px] text-muted"><span className="num">{done}</span> of <span className="num">{todos.length}</span> done</span>
        <form action={hideSetupList.bind(null, org.id)} className="ml-auto">
          <SubmitButton className="cursor-pointer text-[13px] text-muted underline decoration-control underline-offset-4 hover:text-ink" pending="Hiding…" confirm="Hide this list for everyone in the company? You can still change everything in Settings.">Hide</SubmitButton>
        </form>
      </div>
      <ul className="divide-y divide-line">
        {todos.map((t) => (
          <li key={t.key} className="flex items-center gap-3 px-5 py-3">
            <span className={`grid h-5 w-5 flex-none place-items-center rounded-full ${t.done ? "bg-action text-white" : "ring-1 ring-control"}`}>
              {t.done ? (
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="Done">
                  <path d="m3.5 8.5 3 3 6-7" />
                </svg>
              ) : null}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`text-[14px] ${t.done ? "text-faint" : "text-ink"}`} style={{ fontWeight: 500 }}>{t.title}</div>
              {t.done ? null : <p className="text-[13px] text-muted">{t.note}</p>}
            </div>
            {t.done ? null : <Link href={t.href} className={`${t === next ? "btn-primary" : "btn-secondary"} btn-sm flex-none`}>{t.action}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
