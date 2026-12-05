import { STATUS_LABEL, type Lead, type LeadStatus } from "@/lib/types";

/** Status colours, matching the status badges and the board columns. */
export const STATUS_DOT: Record<LeadStatus, string> = {
  new: "bg-wait",
  contacted: "bg-ink",
  qualified: "bg-seafoam",
  quote_sent: "bg-[#8b6fd6]",
  booked: "bg-positive",
  lost: "bg-control",
};

export type CustomerLead = Pick<Lead, "id" | "customer_id" | "status" | "created_at" | "job_value" | "quote_amount" | "service_type">;

/** Totals for one customer's enquiries. */
export function summarize(leads: CustomerLead[]) {
  const sorted = [...leads].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const booked = sorted.filter((l) => l.status === "booked");
  return {
    count: sorted.length,
    open: sorted.filter((l) => l.status !== "booked" && l.status !== "lost").length,
    bookedCount: booked.length,
    bookedValue: booked.reduce((s, l) => s + Number(l.job_value ?? l.quote_amount ?? 0), 0),
    first: sorted[0]?.created_at ?? null,
    last: sorted.at(-1)?.created_at ?? null,
    leads: sorted,
  };
}

/** One dot per enquiry, oldest first, coloured by where it ended up. */
export function EnquiryDots({ leads, max = 8 }: { leads: CustomerLead[]; max?: number }) {
  const shown = leads.slice(-max);
  return (
    <span className="flex items-center gap-1" aria-label={leads.map((l) => STATUS_LABEL[l.status]).join(", ")}>
      {leads.length > max ? <span className="mr-0.5 text-[12px] text-faint">+{leads.length - max}</span> : null}
      {shown.map((l) => (
        <span key={l.id} title={STATUS_LABEL[l.status]} className={`inline-block h-2.5 w-2.5 rounded-full ${STATUS_DOT[l.status]}`} />
      ))}
    </span>
  );
}

export function fmtDay(iso: string | null, tz: string) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));
}
