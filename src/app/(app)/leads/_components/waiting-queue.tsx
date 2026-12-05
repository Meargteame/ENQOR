import Link from "next/link";
import { Badge, fmtDuration } from "@/components/ui";
import { CallButton } from "@/components/call-button";
import { SERVICE_LABEL, type Lead } from "@/lib/types";
import { AssigneeAvatar, LeadAvatar, ServiceIcon, WaitRing, ageMs, leadName, targetMs, type People } from "./shared";

const SHOWN = 4;
const PHONE_SHOWN = 3;

const PhoneIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
    <path d="M3 2.5h2.5l1.2 3-1.5 1a8 8 0 0 0 4.3 4.3l1-1.5 3 1.2V13a1 1 0 0 1-1 1A11.5 11.5 0 0 1 2 3.5a1 1 0 0 1 1-1Z" />
  </svg>
);

/** Oldest-first cards of people nobody has called back yet. The ring shows time waited against the response target. */
export function WaitingQueue({ waiting, total, slaMinutes, now, people }: { waiting: Lead[]; total: number; slaMinutes: number; now: number; people: People }) {
  return (
    <section aria-labelledby="waiting-h">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="waiting-h" className="h2 flex items-center gap-2">
          <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${total ? "bg-wait" : "bg-lime"}`} />
          Waiting for a call back
          {total ? (
            <span className="num text-faint" style={{ fontWeight: 400 }}>
              {total}
            </span>
          ) : null}
        </h2>
        <span className="text-[13px] text-faint">
          Oldest first · target {slaMinutes} min, urgent 10 min
          {total > SHOWN ? (
            <>
              {" · "}
              <Link href="/leads?status=new" className="link text-ink">
                View all {total}
              </Link>
            </>
          ) : null}
        </span>
      </div>

      {waiting.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 xl:gap-3.5">
          {waiting.slice(0, SHOWN).map((l, i) => {
            const waited = ageMs(l.created_at, now);
            const target = targetMs(l, slaMinutes);
            const late = waited > target;
            const pct = Math.round((waited / target) * 100);
            return (
              <li
                key={l.id}
                className={`wait-card ${late ? "wait-card-late" : ""} flex-col gap-4 p-4 ${i >= PHONE_SHOWN ? "hidden sm:flex" : "flex"}`}
              >
                <div className="flex items-center gap-2.5">
                  <LeadAvatar lead={l} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/leads/${l.id}`} className="block truncate text-[15px] text-ink hover:underline" style={{ fontWeight: 500 }}>
                      {leadName(l)}
                    </Link>
                    <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
                      <ServiceIcon type={l.service_type} />
                      <span className="truncate">{SERVICE_LABEL[l.service_type]}</span>
                    </div>
                  </div>
                  {l.urgency === "emergency" ? (
                    <Badge tone="negative">Urgent</Badge>
                  ) : late ? (
                    <Badge tone="negative">Late</Badge>
                  ) : (
                    <Badge tone="warning">Waiting</Badge>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <WaitRing pct={pct} late={late} />
                  <div className="min-w-0">
                    <div className={`num text-[18px] leading-tight ${late ? "text-negative" : "text-ink"}`} style={{ fontWeight: 500 }}>
                      {fmtDuration(waited)}
                    </div>
                    <div className={`num truncate text-[12.5px] ${late ? "text-negative" : "text-faint"}`}>
                      {late ? `${fmtDuration(waited - target)} past target` : `of ${fmtDuration(target)} target`}
                    </div>
                  </div>
                  <span className="ml-auto">
                    <AssigneeAvatar person={l.assigned_to ? people[l.assigned_to] : null} size={24} showEmpty />
                  </span>
                </div>

                <div className="mt-auto flex gap-1.5">
                  {l.phone ? (
                    <CallButton leadId={l.id} phone={l.phone} className="btn-primary btn-sm min-w-0 flex-1" aria-label={`Call ${leadName(l)}`}>
                      <PhoneIcon />
                      Call
                    </CallButton>
                  ) : null}
                  <Link href={`/leads/${l.id}`} className="btn-secondary btn-sm flex-1">
                    Open
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {waiting.length && total > PHONE_SHOWN ? (
        <Link href="/leads?status=new" className="btn-secondary mt-3 w-full sm:hidden">
          View all {total} waiting
        </Link>
      ) : null}
      {waiting.length ? null : (
        <div className="wait-card flex items-center gap-3 px-5 py-4 text-[15px] text-muted">
          <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="var(--color-positive)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
          Nobody is waiting. New enquiries land here until someone reaches them.
        </div>
      )}
    </section>
  );
}
