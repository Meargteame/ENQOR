/** Which ad brought a lead: pure rules, shared by the server, the pages and the tests. */
export type Campaign = { name: string; source: string | null; medium: string | null; campaign: string | null };

const clean = (v: string | null, max: number) => v?.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null;
const titled = (s: string) => s.replace(/[_-]+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * Reads the campaign tags on a website link (utm_source, utm_medium, utm_campaign), or the click ID that
 * Google, Microsoft and Facebook add by themselves. Null when the link carries none.
 */
export function campaignFrom(url: string | null | undefined): Campaign | null {
  let q: URLSearchParams;
  try {
    q = new URL(url ?? "").searchParams;
  } catch {
    return null;
  }
  const source = clean(q.get("utm_source"), 80);
  const medium = clean(q.get("utm_medium"), 80);
  const campaign = clean(q.get("utm_campaign"), 80);
  const s = source?.toLowerCase() ?? "";
  const paid = /cpc|ppc|paid|\bads?\b/i.test(medium ?? "");
  const has = (...keys: string[]) => keys.some((k) => q.get(k));
  const channel =
    has("gclid", "gbraid", "wbraid") || (/^(google|adwords)/.test(s) && paid) ? "Google Ads"
    : has("msclkid") || (/^(bing|microsoft)/.test(s) && paid) ? "Microsoft Ads"
    : /^(facebook|fb|instagram|ig|meta)\b/.test(s) || (!s && has("fbclid")) ? "Facebook / Instagram"
    : source ? titled(source)
    : null;
  if (!channel && !campaign) return null;
  const label = campaign ? campaign.replace(/[_+-]+/g, " ").trim() : "";
  return { name: [channel ?? "Website link", label].filter(Boolean).join(": "), source, medium, campaign };
}

export type AdNumber = { id: string; phone: string; name: string; monthly_cost: number | null; created_at: string };
export type Origin = { lead_id: string; number_id: string | null; name: string };
type LeadIn = { id: string; status: string; value: number };
type CallIn = { to_number: string; missed: boolean };

export type AdRow = {
  key: string;
  name: string;
  phone: string | null;
  calls: number | null;
  leads: number;
  booked: number;
  value: number;
  /** What the ad cost in the period, from its monthly cost. */
  cost: number | null;
  perJob: number | null;
};

/** One row per ad for a period of `days`. An ad number shows even with no calls: that's worth knowing too. */
export function adRows(numbers: AdNumber[], origins: Origin[], leads: LeadIn[], calls: CallIn[], days: number, now = Date.now()): AdRow[] {
  const byLead = new Map(origins.map((o) => [o.lead_id, o]));
  const rows = new Map<string, AdRow>();
  for (const n of numbers) {
    // An ad added last week hasn't cost a whole month yet.
    const live = Math.min(days, Math.max(1, Math.ceil((now - new Date(n.created_at).getTime()) / 86_400_000)));
    const cost = n.monthly_cost == null ? null : (Number(n.monthly_cost) * live) / 30;
    rows.set(n.id, { key: n.id, name: n.name, phone: n.phone, calls: calls.filter((c) => c.to_number === n.phone).length, leads: 0, booked: 0, value: 0, cost, perJob: null });
  }
  for (const l of leads) {
    const o = byLead.get(l.id);
    if (!o) continue;
    const key = o.number_id && rows.has(o.number_id) ? o.number_id : `name:${o.name.toLowerCase()}`;
    const row = rows.get(key) ?? { key, name: o.name, phone: null, calls: null, leads: 0, booked: 0, value: 0, cost: null, perJob: null };
    row.leads++;
    if (l.status === "booked") {
      row.booked++;
      row.value += l.value;
    }
    rows.set(key, row);
  }
  for (const r of rows.values()) r.perJob = r.cost != null && r.booked ? r.cost / r.booked : null;
  return [...rows.values()].sort((a, b) => b.value - a.value || b.booked - a.booked || b.leads - a.leads || (b.calls ?? 0) - (a.calls ?? 0) || a.name.localeCompare(b.name));
}

/** A website link with campaign tags, for an ad or a QR code. */
export function taggedLink(base: string, source: string, campaign: string): string {
  const u = new URL(base);
  u.searchParams.set("utm_source", source);
  if (source === "google") u.searchParams.set("utm_medium", "cpc");
  const c = campaign.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (c) u.searchParams.set("utm_campaign", c);
  return u.toString();
}
