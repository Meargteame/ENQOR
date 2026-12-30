import type { Quote } from "@/lib/types";

export const QUOTE_TOKEN = /^[0-9a-f]{32}$/;

/** The exact price: a customer must never agree to a rounded one. */
export const exactPrice = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 }).format(n);

/** What the customer's page shows. Only "open" can be answered. */
export type QuotePageState = "open" | "accepted" | "declined" | "expired" | "replaced";

/**
 * Quotes on one lead are alternatives, so only the last one sent can be accepted: otherwise an old link
 * would still sell at the old price after a revised quote went out.
 */
export function quotePageState(q: Pick<Quote, "status" | "sent_at" | "expires_at" | "decline_reason">, others: Array<Pick<Quote, "status" | "sent_at">>, now: Date): QuotePageState {
  if (q.status === "accepted") return "accepted";
  if (q.decline_reason === "replaced" || others.some((o) => o.status !== "draft" && (o.sent_at ?? "") > (q.sent_at ?? ""))) return "replaced";
  if (q.status === "declined") return "declined";
  if (q.status === "expired" || (q.expires_at && new Date(q.expires_at) <= now)) return "expired";
  return "open";
}

/** The customer's own words for why not. Each is one of the reasons the team already uses. */
export const CUSTOMER_REASONS = [
  { value: "price", label: "The price" },
  { value: "went_elsewhere", label: "I chose someone else" },
  { value: "timing", label: "Not the right time" },
  { value: "other", label: "Something else" },
] as const;
