import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { env, isSimulated } from "@/lib/env";
import type { Organization } from "@/lib/types";
import { listApiKeys } from "./api-keys";
import { listEndpoints } from "./webhooks";
import { listSummaries, type CredentialSummary } from "./credentials";

/**
 * Module 7.4 — one entry per connection, with a status computed from real data.
 * "in" = how enquiries reach ENQOR; "out" = where ENQOR sends things.
 */

export type ConnectionState = "on" | "demo" | "attention" | "off" | "soon";
export type Connection = {
  id: "calls" | "form" | "email_in" | "api" | "texts_out" | "email_out" | "webhooks" | "crm";
  lane: "in" | "out";
  name: string;
  what: string;                     // one line: what it does
  state: ConnectionState;
  status: string;                   // one line: the current fact
  figure?: { value: number; label: string };
  href?: string;                    // where to manage it
  action: string;
};

const DAYS = 30;

export async function loadConnections(org: Organization): Promise<Connection[]> {
  const db = adminDb();
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const day = new Date(Date.now() - 864e5).toISOString();

  const leadCount = (source: string) =>
    db.from("leads").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("source", source).gte("created_at", since);
  const msgCount = (channel: string, direction: string) =>
    db.from("messages").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("channel", channel).eq("direction", direction).gte("created_at", since);

  const [webForm, missed, smsLeads, inEmail, outSms, outEmail, keys, endpoints, recent, creds] = await Promise.all([
    leadCount("web_form"),
    leadCount("missed_call"),
    leadCount("sms"),
    msgCount("email", "inbound"),
    msgCount("sms", "outbound"),
    msgCount("email", "outbound"),
    listApiKeys(org.id),
    listEndpoints(org.id),
    db.from("webhook_deliveries").select("status").eq("org_id", org.id).gte("created_at", day),
    listSummaries(org.id),
  ]);
  const cred = (p: string) => (creds as CredentialSummary[]).find((c) => c.provider === p) ?? null;
  const twilio = cred("twilio");
  const resend = cred("resend");
  /** A saved account that failed its check needs attention; otherwise say it's saved. */
  const account = (c: CredentialSummary | null, name: string, fallback: { state: ConnectionState; status: string }) =>
    c?.status === "failed"
      ? { state: "attention" as const, status: `${name} check failed` }
      : c
        ? { state: fallback.state, status: fallback.state === "demo" ? `Demo mode · your ${name} account is saved` : `${fallback.status} · your ${name} account` }
        : fallback;

  const demo = isSimulated();
  const emailDemo = env.emailProvider() === "simulated";
  const activeKeys = keys.filter((k) => !k.revoked_at);
  const lastUsed = activeKeys.map((k) => k.last_used_at).filter(Boolean).sort().pop() ?? null;
  const on = endpoints.filter((e) => e.enabled);
  const rows = (recent.data ?? []) as Array<{ status: string }>;
  const failed = rows.filter((r) => r.status === "failed").length;
  const retrying = rows.filter((r) => r.status === "pending").length;
  const inboundReady = Boolean(process.env.INBOUND_EMAIL_SECRET);
  const n = (r: { count: number | null }) => r.count ?? 0;
  const s = (v: number, one: string, many = `${one}s`) => `${v} ${v === 1 ? one : many}`;
  const per = (v: number, one: string, many = `${one}s`) => `${v === 1 ? one : many} · ${DAYS} days`;

  return [
    {
      id: "calls", lane: "in", name: "Calls and texts", what: "Missed calls and texts to your business number become leads",
      ...account(twilio, "Twilio", {
        state: demo ? "demo" : org.sms_number ? "on" : "off",
        status: demo ? "Demo mode: calls and texts are simulated" : org.sms_number ? `Number ${org.sms_number}` : "No business number yet",
      }),
      figure: { value: n(missed) + n(smsLeads), label: per(n(missed) + n(smsLeads), "lead") },
      href: "/integrations/accounts/twilio", action: twilio ? "Manage" : "Add your account",
    },
    {
      id: "form", lane: "in", name: "Web form", what: "Your hosted enquiry page and the form on your website",
      state: "on", status: `${env.baseUrl().replace(/^https?:\/\//, "")}/f/${org.public_key.slice(0, 8)}…`,
      figure: { value: n(webForm), label: per(n(webForm), "enquiry", "enquiries") },
      href: `/f/${org.public_key}`, action: "Open form",
    },
    {
      id: "email_in", lane: "in", name: "Email replies", what: "Customer replies by email land on the lead",
      state: inboundReady ? (emailDemo ? "demo" : "on") : n(inEmail) && demo ? "demo" : "off",
      status: inboundReady
        ? n(inEmail) ? "Receiving" : "Ready, nothing received yet"
        : n(inEmail) && demo ? "Demo mode: simulated replies only" : "Needs an inbound email provider",
      figure: { value: n(inEmail), label: per(n(inEmail), "email") },
      href: "/settings", action: "Settings",
    },
    {
      id: "api", lane: "in", name: "API keys", what: "Your own systems send enquiries straight in",
      state: activeKeys.length ? "on" : "off",
      status: activeKeys.length ? (lastUsed ? "In use" : "Not used yet") : "No keys yet",
      figure: { value: activeKeys.length, label: activeKeys.length === 1 ? "active key" : "active keys" },
      href: "/integrations/api-keys", action: activeKeys.length ? "Manage" : "Create a key",
    },
    {
      id: "texts_out", lane: "out", name: "Texts to customers", what: "Instant replies, follow-ups and reminders by text",
      ...account(twilio, "Twilio", { state: demo ? "demo" : "on", status: demo ? "Demo mode: logged on each lead, not sent" : "Sending through Twilio" }),
      figure: { value: n(outSms), label: per(n(outSms), "text") },
      href: "/integrations/accounts/twilio", action: twilio ? "Manage" : "Add your account",
    },
    {
      id: "email_out", lane: "out", name: "Emails", what: "Customer emails and staff alerts",
      ...account(resend, "Resend", { state: emailDemo ? "demo" : "on", status: emailDemo ? "Demo mode: logged on each lead, not sent" : "Sending through Resend" }),
      figure: { value: n(outEmail), label: per(n(outEmail), "email") },
      href: "/integrations/accounts/resend", action: resend ? "Manage" : "Add your account",
    },
    {
      id: "webhooks", lane: "out", name: "Webhooks", what: "Push events to any system the moment they happen",
      state: !on.length ? "off" : failed || retrying ? "attention" : "on",
      status: !on.length
        ? endpoints.length ? "All endpoints turned off" : "No endpoints yet"
        : failed ? `${s(failed, "delivery", "deliveries")} failed in 24 h` : retrying ? `${s(retrying, "delivery", "deliveries")} retrying` : "Delivering",
      figure: { value: on.length, label: on.length === 1 ? "endpoint on" : "endpoints on" },
      href: "/integrations/webhooks", action: endpoints.length ? "Manage" : "Add endpoint",
    },
    crmConnection(on),
  ];
}

/** CRM = an enabled webhook pointed at an automation service (Zapier, Make…) that forwards into a CRM. */
function crmConnection(on: Array<{ url: string }>): Connection {
  const via = on.map((e) => automationService(e.url)).filter((v): v is string => Boolean(v));
  const tools = [...new Set(via)].join(" and ");
  return {
    id: "crm", lane: "out", name: "CRM", what: "Send new leads and booked jobs to your CRM",
    state: via.length ? "on" : "off",
    status: via.length ? `Connected through ${tools}` : "Connect through Zapier or Make",
    figure: via.length ? { value: via.length, label: via.length === 1 ? "connection" : "connections" } : undefined,
    href: "/integrations/crm", action: via.length ? "Manage" : "Set up",
  };
}

/** The one line under the title: the fact that most needs attention. */
export function overviewFinding(items: Connection[]): string {
  const bad = items.find((c) => c.state === "attention");
  if (bad) return `${bad.name}: ${bad.status}.`;
  if (items.some((c) => c.state === "demo")) return "Demo mode is on: texts and emails are logged on each lead, not sent.";
  const live = items.filter((c) => c.state === "on").length;
  return `${live} of ${items.filter((c) => c.state !== "soon").length} connections are on.`;
}

/** Automation services that forward webhooks into CRMs. Recognised by the endpoint's address. */
const AUTOMATION_HOSTS: Array<[RegExp, string]> = [
  [/(^|\.)zapier\.com$/i, "Zapier"],
  [/(^|\.)make\.com$/i, "Make"],
  [/(^|\.)integromat\.com$/i, "Make"],
  [/(^|\.)pipedream\.net$/i, "Pipedream"],
  [/(^|\.)n8n\.cloud$/i, "n8n"],
];

export function automationService(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    return AUTOMATION_HOSTS.find(([re]) => re.test(host))?.[1] ?? null;
  } catch {
    return null;
  }
}
