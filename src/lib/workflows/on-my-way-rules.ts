import type { Appointment, ApptStatus } from "@/lib/types";
import { dateToZonedInput } from "./rules";

/** Minutes the technician can pick. No minutes = "on the way" without a time. */
export const ETA_MINUTES = [10, 20, 30, 45, 60] as const;
export const etaOf = (v: unknown): number | null => ETA_MINUTES.find((m) => m === v) ?? null;

/** The last "on my way" text for a visit. */
export type OnTheWay = { at: string; eta: number | null };

/** Only on the day of a visit that's still on: a text sent for tomorrow's visit by mistake can't be taken back. */
export function isVisitToday(appt: { status: ApptStatus; starts_at: string }, now: Date, tz: string): boolean {
  const day = (d: Date) => dateToZonedInput(d, tz).slice(0, 10);
  return appt.status === "scheduled" && day(new Date(appt.starts_at)) === day(now);
}

type EventRow = { type: string; created_at: string; data: Record<string, unknown> | null };

/** The newest text per visit. A visit moved since then starts fresh: that text was about the old time. */
export function onTheWayByVisit(events: EventRow[], appts: Pick<Appointment, "id" | "starts_at">[]): Map<string, OnTheWay> {
  const starts = new Map(appts.map((a) => [a.id, new Date(a.starts_at).getTime()]));
  const out = new Map<string, OnTheWay>();
  for (const e of events) {
    const id = String(e.data?.appointment ?? "");
    if (e.type !== "on_my_way" || starts.get(id) !== new Date(String(e.data?.starts_at)).getTime()) continue;
    if ((out.get(id)?.at ?? "") < e.created_at) out.set(id, { at: e.created_at, eta: etaOf(e.data?.eta) });
  }
  return out;
}
