import Link from "next/link";
import { APPT_LABEL, APPT_STATUS_LABEL, type Appointment } from "@/lib/types";
import { SubmitButton } from "@/components/submit-button";
import { ETA_MINUTES, isVisitToday, type OnTheWay } from "@/lib/workflows/on-my-way-rules";
import { Select, type SelectOption } from "@/components/select";
import { AssigneeAvatar, type People } from "../../leads/_components/shared";
import { appointmentStatusAction, moveAppointmentAction, onMyWayAction, reassignAppointmentAction } from "../../actions";
import { ApptKindTile, DateLeaf, WINDOWS, dayKey, dayLabel, windowLabel } from "./appt-bits";

const pillMenu =
  "flex h-8 cursor-pointer list-none items-center gap-1 rounded-full px-3 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-ink [&::-webkit-details-marker]:hidden";
const menu = "absolute right-0 z-40 mt-1.5 w-max min-w-[180px] rounded-[12px] bg-white p-1.5 shadow-[0_0_0_1px_var(--color-line),0_12px_32px_-12px_rgb(37_37_37/0.28)]";
const menuItem = "block w-full rounded-[8px] px-2.5 py-2 text-left text-[14px] text-muted hover:bg-[#f3f0e8] hover:text-ink";

const Caret = () => (
  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
    <path d="m3 4.5 3 3 3-3" />
  </svg>
);

/**
 * One visit: calendar leaf, what it is, where/when, who's going, and quick actions
 * (move, mark done / no one home / cancel). Plain forms; works without client JS except the technician picker.
 */
export function ApptRow({
  appt,
  now,
  tz,
  people,
  techOptions,
  lead,
  showDay = true,
  canText = false,
  onWay,
}: {
  appt: Appointment;
  now: Date;
  tz: string;
  people: People;
  techOptions: SelectOption[];
  lead?: { id: string; name: string; address?: string | null; phone?: string | null } | null;
  showDay?: boolean;
  /** Texting is on and this customer can be texted: shows "On my way" on the day. */
  canText?: boolean;
  onWay?: OnTheWay;
}) {
  const scheduled = appt.status === "scheduled";
  const overdue = scheduled && new Date(appt.ends_at).getTime() < now.getTime();
  const when = `${showDay ? `${dayLabel(appt.starts_at, now, tz)} · ` : ""}${windowLabel(appt.starts_at, appt.ends_at, tz)}`;
  const time = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return (
    <li className={`flex flex-wrap items-center gap-3 px-4 py-3 ${scheduled ? "" : "opacity-60"}`}>
      <DateLeaf iso={appt.starts_at} tz={tz} muted={!scheduled} />
      <ApptKindTile kind={appt.kind} />
      {/* In a narrow card (the lead page) the buttons move to their own line instead of squeezing this. */}
      <div className="min-w-0 flex-1 basis-[180px] sm:basis-[260px]">
        <div className="flex items-center gap-2">
          <span className={`truncate text-[14px] ${scheduled ? "text-ink" : "text-muted line-through"}`} style={{ fontWeight: 500 }}>
            {lead ? (
              <Link href={`/leads/${lead.id}`} className="hover:underline">
                {lead.name}
              </Link>
            ) : (
              APPT_LABEL[appt.kind]
            )}
          </span>
          {lead ? <span className="flex-none text-[13px] text-muted">{APPT_LABEL[appt.kind]}</span> : null}
          {!scheduled ? <span className="flex-none rounded-full bg-raised px-2 py-0.5 text-[12px] text-muted">{APPT_STATUS_LABEL[appt.status]}</span> : null}
          {appt.notify_customer && scheduled ? (
            <span title="Customer gets a confirmation and a day-before reminder" className="flex-none text-data">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-label="Customer texted">
                <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 2.5v-2.5A1.5 1.5 0 0 1 2.5 10Z" />
              </svg>
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
          <span className={`num ${overdue ? "text-negative" : "text-muted"}`} style={overdue ? { fontWeight: 500 } : undefined}>
            {overdue ? `Needs an outcome · ${when}` : when}
          </span>
          {lead?.address ? (
            <>
              <span className="text-faint">·</span>
              <a href={`https://maps.google.com/?q=${encodeURIComponent(lead.address)}`} target="_blank" rel="noreferrer" className="truncate text-muted hover:text-ink hover:underline">
                {lead.address}
              </a>
            </>
          ) : null}
          {appt.note ? (
            <>
              <span className="text-faint">·</span>
              <span className="truncate text-faint">{appt.note}</span>
            </>
          ) : null}
        </div>
        {onWay && scheduled ? (
          <p className="text-[13px] text-positive">
            On the way{onWay.eta ? `, about ${onWay.eta} min` : ""} · texted <span className="num whitespace-nowrap">{time(onWay.at)}</span>
          </p>
        ) : null}
      </div>

      {scheduled ? (
        <div className="flex w-full flex-none flex-wrap items-center gap-1.5 sm:ml-auto sm:w-auto sm:flex-nowrap">
          {canText && isVisitToday(appt, now, tz) ? (
            // The key closes the menu once the text has gone.
            <details key={onWay?.at ?? "not-sent"} className="relative">
              <summary className={onWay ? pillMenu : "btn-primary btn-sm cursor-pointer list-none [&::-webkit-details-marker]:hidden"}>
                {onWay ? "New time" : "On my way"}
                <Caret />
              </summary>
              <div className={`${menu} left-0 w-[232px] p-3 sm:left-auto`}>
                <p className="mb-2 text-[13px] text-muted">Text the customer: about how long?</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[...ETA_MINUTES, null].map((m) => (
                    <form key={m ?? "none"} action={onMyWayAction.bind(null, appt.id, m)}>
                      <SubmitButton pending="…" className="num h-9 w-full rounded-full text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-ink hover:text-white">
                        {m ? `${m} min` : "No time"}
                      </SubmitButton>
                    </form>
                  ))}
                </div>
              </div>
            </details>
          ) : null}
          <details className="relative">
            <summary className={pillMenu}>
              Move
              <Caret />
            </summary>
            <form action={moveAppointmentAction.bind(null, appt.id)} className={`${menu} w-[260px] space-y-2.5 p-3`}>
              <input name="date" type="date" required defaultValue={dayKey(appt.starts_at, tz)} aria-label="Day" className="input num w-full" />
              <div className="grid grid-cols-2 gap-1.5">
                {WINDOWS.map((w) => (
                  <button key={w.label} type="submit" name="window" value={`${w.start}-${w.end}`} className="num h-8 rounded-full text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-ink hover:text-white">
                    {w.label}
                  </button>
                ))}
              </div>
            </form>
          </details>
          <details className="relative">
            <summary className={pillMenu} aria-label="Visit outcome">
              {overdue ? <span className="text-ink" style={{ fontWeight: 500 }}>Outcome</span> : "Outcome"}
              <Caret />
            </summary>
            <div className={menu}>
              {(
                [
                  ["completed", "Done"],
                  ["no_show", "No one home"],
                  ["cancelled", "Cancel visit"],
                ] as const
              ).map(([s, label]) => (
                <form key={s} action={appointmentStatusAction.bind(null, appt.id, s)}>
                  <button type="submit" className={`${menuItem} ${s === "cancelled" ? "hover:text-negative" : ""}`}>
                    {label}
                  </button>
                </form>
              ))}
            </div>
          </details>
          <form action={reassignAppointmentAction.bind(null, appt.id)} className="w-[196px]">
            <Select name="tech" submitOnChange aria-label="Technician" defaultValue={appt.technician_id ?? ""} options={techOptions} />
          </form>
        </div>
      ) : (
        <AssigneeAvatar person={appt.technician_id ? people[appt.technician_id] : null} size={24} showEmpty />
      )}
    </li>
  );
}
