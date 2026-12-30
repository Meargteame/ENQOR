"use client";
import { useState } from "react";
import { renderTemplate } from "@/lib/workflows/rules";

type Item =
  | { kind: "sms"; key: string; label: string; audience: "customer" | "team" }
  | { kind: "email"; subject: string; body: string; label: string };

type Group = { id: string; title: string; note: string; items: Item[] };

const GROUPS: Group[] = [
  {
    id: "replies",
    title: "Replies to customers",
    note: "Sent straight away when someone calls, texts or fills in a form.",
    items: [
      { kind: "sms", key: "ack_sms_open", label: "Text reply, during business hours", audience: "customer" },
      { kind: "sms", key: "ack_sms_closed", label: "Text reply, after hours", audience: "customer" },
      { kind: "sms", key: "ack_sms_emergency", label: "Text reply, urgent (no heat, no cooling, gas)", audience: "customer" },
      { kind: "sms", key: "missed_call_sms", label: "Missed-call text-back", audience: "customer" },
      { kind: "email", subject: "ack_email_subject", body: "ack_email_body", label: "Email reply" },
      { kind: "sms", key: "quote_link_sms", label: "Your quote is ready, by text", audience: "customer" },
      { kind: "email", subject: "quote_link_email_subject", body: "quote_link_email_body", label: "Your quote is ready, by email" },
      { kind: "sms", key: "review_sms", label: "Review request, by text", audience: "customer" },
      { kind: "email", subject: "review_email_subject", body: "review_email_body", label: "Review request, by email" },
    ],
  },
  {
    id: "alerts",
    title: "Alerts to your team",
    note: "Sent to the people on your team who have alerts switched on.",
    items: [
      { kind: "sms", key: "staff_new_lead", label: "New enquiry", audience: "team" },
      { kind: "sms", key: "staff_missed_call", label: "Missed call", audience: "team" },
      { kind: "sms", key: "staff_voicemail", label: "Voicemail left", audience: "team" },
      { kind: "sms", key: "staff_unanswered", label: "Not contacted yet", audience: "team" },
      { kind: "sms", key: "staff_escalation", label: "Escalation to the owner", audience: "team" },
      { kind: "sms", key: "staff_customer_reply", label: "Customer replied", audience: "team" },
      { kind: "sms", key: "staff_intake", label: "Answers to the questions by text", audience: "team" },
      { kind: "sms", key: "staff_visit_booked", label: "Visit booked by the customer", audience: "team" },
      { kind: "sms", key: "staff_visit_moved", label: "Visit moved by text", audience: "team" },
      { kind: "sms", key: "staff_quote_accepted", label: "Quote accepted online", audience: "team" },
      { kind: "sms", key: "staff_quote_declined", label: "Quote turned down online", audience: "team" },
      { kind: "sms", key: "staff_opted_out", label: "Customer asked not to be texted", audience: "team" },
      { kind: "sms", key: "staff_undelivered", label: "A text wasn't delivered", audience: "team" },
      { kind: "sms", key: "staff_automation_failed", label: "A message failed", audience: "team" },
    ],
  },
];

/**
 * Message templates, grouped, each with a live preview rendered from sample values.
 * Field names stay `tpl_<key>`; hidden groups remain in the form so every template is posted.
 */
export function TemplateEditor({ templates, sample }: { templates: Record<string, string>; sample: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...templates }));
  const [group, setGroup] = useState(GROUPS[0].id);
  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));
  const render = (k: string) => renderTemplate(values[k] ?? "", sample);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] border border-line bg-paper p-[3px]" role="tablist" aria-label="Message groups">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={g.id === group}
              onClick={() => setGroup(g.id)}
              className={`h-[30px] flex-none rounded-[7px] px-3.5 text-[13px] whitespace-nowrap transition-colors ${
                g.id === group ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"
              }`}
              style={{ fontWeight: 500 }}
            >
              {g.title}
              <span className={`num ml-2 ${g.id === group ? "text-white/60" : "text-faint"}`}>{g.items.length}</span>
            </button>
          ))}
        </div>
        <p className="text-[13px] text-faint">Previews use sample values.</p>
      </div>

      {GROUPS.map((g) => (
        <div key={g.id} role="tabpanel" hidden={g.id !== group}>
          <p className="border-b border-line bg-paper px-5 py-2.5 text-[13px] text-muted">{g.note}</p>
          <div className="divide-y divide-line">
            {g.items.map((it) =>
              it.kind === "sms" ? (
                <div key={it.key} className="grid gap-4 p-5 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-6">
                  <div className="min-w-0">
                    <label className="label" htmlFor={`tpl_${it.key}`}>{it.label}</label>
                    <textarea
                      id={`tpl_${it.key}`}
                      name={`tpl_${it.key}`}
                      rows={4}
                      value={values[it.key] ?? ""}
                      onChange={(e) => set(it.key, e.target.value)}
                      className="textarea text-[14px] leading-[1.55]"
                    />
                    <SmsMeta text={render(it.key)} raw={values[it.key] ?? ""} customer={it.audience === "customer"} />
                  </div>
                  <SmsPreview text={render(it.key)} to={it.audience === "customer" ? "To the customer · text" : "To your team · text"} />
                </div>
              ) : (
                <div key={it.subject} className="grid gap-4 p-5 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-6">
                  <div className="min-w-0 space-y-3">
                    <div>
                      <label className="label" htmlFor={`tpl_${it.subject}`}>{it.label} · subject</label>
                      <input
                        id={`tpl_${it.subject}`}
                        name={`tpl_${it.subject}`}
                        value={values[it.subject] ?? ""}
                        onChange={(e) => set(it.subject, e.target.value)}
                        className="input text-[14px]"
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor={`tpl_${it.body}`}>{it.label} · body</label>
                      <textarea
                        id={`tpl_${it.body}`}
                        name={`tpl_${it.body}`}
                        rows={7}
                        value={values[it.body] ?? ""}
                        onChange={(e) => set(it.body, e.target.value)}
                        className="textarea text-[14px] leading-[1.55]"
                      />
                    </div>
                  </div>
                  <EmailPreview subject={render(it.subject)} body={render(it.body)} from={sample.company} />
                </div>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function SmsMeta({ text, raw, customer }: { text: string; raw: string; customer: boolean }) {
  const parts = text.length <= 160 ? 1 : Math.ceil(text.length / 153);
  const missingStop = customer && !/\bSTOP\b/.test(raw);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-faint">
      <span className="num">
        {text.length} characters · {parts === 1 ? "1 text" : `${parts} texts`}
      </span>
      {missingStop ? <span className="text-negative">Add &ldquo;Reply STOP to opt out&rdquo; to every customer text.</span> : null}
    </div>
  );
}

function SmsPreview({ text, to }: { text: string; to: string }) {
  return (
    <div className="self-start rounded-lg bg-paper p-4">
      <div className="mb-2.5 text-[12px] text-faint">Preview · {to}</div>
      <div className="max-w-[280px] rounded-xl rounded-tl-sm bg-white px-3.5 py-2.5 text-[14px] leading-[1.45] break-words text-ink ring-1 ring-line ring-inset">
        {text || <span className="text-faint">Empty: nothing will be sent.</span>}
      </div>
    </div>
  );
}

function EmailPreview({ subject, body, from }: { subject: string; body: string; from: string }) {
  return (
    <div className="self-start rounded-lg bg-paper p-4">
      <div className="mb-2.5 text-[12px] text-faint">Preview · To the customer · email</div>
      <div className="rounded-lg bg-white ring-1 ring-line ring-inset">
        <div className="border-b border-line px-3.5 py-2.5 text-[13px]">
          <div className="truncate text-faint">From {from}</div>
          <div className="truncate text-ink" style={{ fontWeight: 500 }}>{subject || "(no subject)"}</div>
        </div>
        <div className="max-h-[220px] overflow-y-auto px-3.5 py-3 text-[13px] leading-[1.55] whitespace-pre-line text-muted">{body}</div>
      </div>
    </div>
  );
}
