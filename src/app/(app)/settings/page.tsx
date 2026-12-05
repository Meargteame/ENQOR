import type { Metadata } from "next";
import { Select } from "@/components/select";
import { requireMember } from "@/lib/auth";
import { adminDb } from "@/lib/supabase/admin";
import { env, isSimulated } from "@/lib/env";
import { DEFAULT_SETTINGS, resolveSettings, type Day, type Sequence } from "@/lib/settings";
import type { Membership } from "@/lib/types";
import { userDb } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { ORG_COOKIE } from "@/lib/auth";
import { SubmitButton } from "@/components/submit-button";
import { Badge, PageHeader, fmtPhone } from "@/components/ui";
import {
  inviteMember,
  removeMember,
  saveBusinessSettings,
  saveMember,
  saveEscalation,
  saveSequences,
  saveTemplates,
  saveUrgentWords,
  simulateInboundEmail,
  simulateInboundSms,
  simulateMissedCall,
  toggleEmergencyStop,
} from "../actions";
import { SettingsNav, type NavItem } from "./_components/settings-nav";
import { HoursEditor } from "./_components/hours-editor";
import { TemplateEditor } from "./_components/template-editor";
import { TeamTable, type TeamRow } from "./_components/team-table";
import { CopyButton } from "./_components/copy-button";
import { SequenceEditor, type EditStep } from "./_components/sequence-editor";
import { UrgentWords } from "./_components/urgent-words";
import { EscalationLadder, OnCallSchedule } from "./_components/escalation-editor";
import { AssigneeAvatar, toPeople } from "../leads/_components/shared";
import { onCallDay, scheduledOnCall } from "@/lib/workflows/rules";

export const metadata: Metadata = { title: "Settings" };

const DAYS: Array<[Day, string]> = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];

const TIME_ZONES = [
  ["America/New_York", "Eastern (New York)"],
  ["America/Chicago", "Central (Chicago)"],
  ["America/Denver", "Mountain (Denver)"],
  ["America/Phoenix", "Mountain, no DST (Phoenix)"],
  ["America/Los_Angeles", "Pacific (Los Angeles)"],
  ["America/Anchorage", "Alaska (Anchorage)"],
  ["Pacific/Honolulu", "Hawaii (Honolulu)"],
  ["America/Toronto", "Eastern (Toronto)"],
  ["America/Vancouver", "Pacific (Vancouver)"],
] as const;

async function addBusiness(formData: FormData) {
  "use server";
  const db = await userDb();
  const { data, error } = await db.rpc("create_organization", {
    p_name: String(formData.get("name") ?? "New business"),
    p_timezone: String(formData.get("timezone") ?? "America/New_York"),
  });
  if (error) throw new Error(error.message);
  (await cookies()).set(ORG_COOKIE, String(data), { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/settings");
}

export default async function SettingsPage() {
  const { org, membership, user } = await requireMember();
  const s = resolveSettings(org.settings);
  const isAdmin = membership.role !== "staff";
  const { data: memberRows } = await adminDb().from("memberships").select("*").eq("org_id", org.id).order("created_at");
  const members = (memberRows ?? []) as Membership[];
  const base = env.baseUrl();
  const formUrl = `${base}/f/${org.public_key}`;
  const zones = TIME_ZONES.some(([z]) => z === org.timezone) ? TIME_ZONES : [[org.timezone, org.timezone] as const, ...TIME_ZONES];
  const zoneLabel = zones.find(([z]) => z === org.timezone)?.[1];
  const snippet = `fetch("${base}/api/enquiries", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    key: "${org.public_key}",
    name, phone, email, message,
    sms_consent: true, // only if they ticked the box
    consent_text: "<the exact wording shown>",
    page_url: location.href
  })
});`;
  const webhooks = `A call comes in     POST ${base}/api/twilio/voice\nA message comes in  POST ${base}/api/twilio/sms`;

  const scheduledNow = scheduledOnCall(new Date(), org.timezone, s.onCall);
  const teamRows: TeamRow[] = members.map((m) => {
    const isYou = m.user_id === user.id;
    return {
      id: m.user_id,
      name: m.full_name ?? "",
      email: m.email ?? "",
      phone: fmtPhone(m.phone),
      role: m.role,
      notifySms: m.notify_sms,
      notifyEmail: m.notify_email,
      // With the weekly schedule on, the per-person switch is ignored: show who the schedule says instead.
      onCall: s.onCall.useSchedule ? scheduledNow === m.user_id : m.on_call,
      onCallSwitch: m.on_call,
      inRotation: m.in_rotation,
      isYou,
      editable: isAdmin || isYou,
      canChangeRole: isAdmin && !isYou,
      canRemove: isAdmin && !isYou,
      save: saveMember.bind(null, m.user_id),
      remove: removeMember.bind(null, m.user_id),
    };
  });

  const sample: Record<string, string> = {
    first_name: "Dana",
    name: "Dana Whitfield",
    company: org.name,
    service: "No cooling",
    phone: "(512) 555-0147",
    when: "within the hour",
    next_open: "tomorrow at 8:00 AM",
    link: `${base}/leads/example`,
    urgency_word: "urgent ",
    source: "website form",
    minutes: String(s.slaMinutes),
    reply: "Tomorrow morning works",
    name_suffix: " (Dana Whitfield)",
    error: "the number can't receive texts",
  };

  const editSteps = (seq: Sequence): { enabled: boolean; steps: EditStep[] } => ({
    enabled: seq.enabled,
    steps: seq.steps.map((st) => ({
      afterHours: st.afterHours,
      channel: st.channel,
      text: st.channel === "sms" ? (s.templates[st.template] ?? "") : (s.templates[`${st.template}_body`] ?? ""),
      subject: st.channel === "email" ? (s.templates[`${st.template}_subject`] ?? "") : "",
    })),
  });

  const peopleById = toPeople(members);
  const personOptions = members.map((m) => ({
    value: m.user_id,
    label: peopleById[m.user_id]?.name ?? "Teammate",
    icon: <AssigneeAvatar person={peopleById[m.user_id]} size={20} />,
  }));
  const escTargets = [
    { value: "assignee", label: "Whoever has the lead", hint: "Or everyone if nobody does" },
    { value: "team", label: "Everyone with alerts on" },
    { value: "on_call", label: "Whoever is on call" },
    { value: "admins", label: "Owners and admins" },
    ...personOptions.map((p) => ({ ...p, value: `person:${p.value}` })),
  ];

  const nav: NavItem[] = [
    { id: "business", label: "Business" },
    { id: "hours", label: "Hours" },
    { id: "rules", label: "Response rules" },
    ...(isAdmin ? [{ id: "sequences", label: "Follow-ups" }, { id: "urgent", label: "Urgent words" }, { id: "escalation", label: "On call & escalation" }] : []),
    { id: "team", label: "Team" },
    { id: "sources", label: "Enquiry sources" },
    ...(isAdmin ? [{ id: "messages", label: "Messages" }, { id: "emergency", label: "Emergency stop", tone: "danger" as const }] : []),
    ...(isSimulated() ? [{ id: "demo", label: "Demo tools" }] : []),
    { id: "businesses", label: "Businesses" },
  ];

  const saveNote = "Saves business, hours and response rules together.";

  return (
    <div>
      <PageHeader
        title="Settings"
        finding={
          <>
            {org.name} · {zoneLabel}
            {isAdmin ? null : <> · only owners and admins can change business settings</>}
          </>
        }
        actions={
          org.automation_paused ? (
            <a href="#emergency" className="inline-flex"><Badge tone="negative">Automation stopped</Badge></a>
          ) : (
            <span className="flex items-center gap-2 text-[13px] text-muted">
              <span className="h-2 w-2 rounded-full bg-lime" aria-hidden /> Automation running
            </span>
          )
        }
      />

      <div className="lg:grid lg:grid-cols-[188px_minmax(0,1fr)] lg:gap-12">
        <aside className="lg:self-start lg:sticky lg:top-8">
          <SettingsNav items={nav} />
        </aside>

        <div className="mt-6 min-w-0 space-y-14 lg:mt-0">
          <form action={saveBusinessSettings}>
            <fieldset disabled={!isAdmin} className="min-w-0 space-y-14">
              <Section id="business" title="Business" note="Your Twilio number is the one customers call and text. Calls ring through to the office phone.">
                <Panel footer={isAdmin ? <Footer note={saveNote}><SubmitButton>Save settings</SubmitButton></Footer> : null}>
                  <div className="grid gap-x-5 gap-y-4 p-5 md:grid-cols-2">
                    <Field label="Business name" name="name" defaultValue={org.name} required />
                    <div>
                      <label className="label" htmlFor="timezone">Time zone</label>
                      <Select id="timezone" name="timezone" defaultValue={org.timezone} options={zones.map(([z, l]) => ({ value: z, label: l }))} />
                    </div>
                    <Field label="Office phone (calls ring here)" name="office_phone" type="tel" defaultValue={fmtPhone(org.office_phone)} placeholder="(512) 555-0100" />
                    <Field label="Twilio number" name="sms_number" type="tel" defaultValue={fmtPhone(org.sms_number)} placeholder="(512) 555-0199" />
                    <div className="md:col-span-2">
                      <Field label="Customer emails come from" name="email_from" defaultValue={org.email_from ?? ""} placeholder="Rivera Heating & Air <hello@riverahvac.com>" />
                    </div>
                  </div>
                </Panel>
              </Section>

              <Section id="hours" title="Business hours" note="Used for response targets and for what the after-hours reply says. Add a second shift for split days.">
                <Panel footer={isAdmin ? <Footer note={saveNote}><SubmitButton>Save settings</SubmitButton></Footer> : null}>
                  <HoursEditor days={DAYS.map(([key, label]) => ({ key, label, windows: s.businessHours[key] }))} />
                </Panel>
              </Section>

              <Section id="rules" title="Response rules" note="Quiet hours hold follow-ups overnight. An instant reply to someone who just called or wrote still goes out.">
                <Panel footer={isAdmin ? <Footer note={saveNote}><SubmitButton>Save settings</SubmitButton></Footer> : null}>
                  <div className="divide-y divide-line">
                    <RuleRow id="assignment_mode" title="Assign new leads" hint="Share evenly gives each new lead to the teammate in the rotation with the fewest open leads. Urgent leads after hours go to whoever is on call.">
                      <Select
                        id="assignment_mode"
                        name="assignment_mode"
                        defaultValue={s.assignment.mode}
                        className="w-[220px]"
                        options={[
                          { value: "off", label: "Off", hint: "Nobody until someone claims or assigns" },
                          { value: "balanced", label: "Share evenly", hint: "Fewest open leads gets the next one" },
                        ]}
                      />
                    </RuleRow>
                    <RuleRow id="sla_minutes" title="Alert the team" hint="If nobody has contacted a new lead within this many minutes of business hours.">
                      <UnitInput id="sla_minutes" name="sla_minutes" min={1} defaultValue={s.slaMinutes} unit="min" />
                    </RuleRow>
                    <RuleRow id="max_sms_day" title="Follow-up texts per lead" hint="Most automatic follow-up texts one lead gets in a day. Replies to them don't count.">
                      <UnitInput id="max_sms_day" name="max_sms_day" min={0} defaultValue={s.maxFollowupSmsPerDay} unit="per day" />
                    </RuleRow>
                    <RuleRow id="quiet_start" title="Quiet hours" hint="No follow-ups between these times, in the business's time zone.">
                      <div className="flex items-center gap-2">
                        <input id="quiet_start" name="quiet_start" type="time" defaultValue={s.quietHours.start} aria-label="Quiet hours start" className="input num w-[132px]" />
                        <span className="text-[13px] text-faint">to</span>
                        <input name="quiet_end" type="time" defaultValue={s.quietHours.end} aria-label="Quiet hours end" className="input num w-[132px]" />
                      </div>
                    </RuleRow>
                  </div>
                  <div className="border-t border-line bg-white px-5 pt-4 pb-5">
                    <Toggle name="no_sunday" defaultChecked={s.noSundayFollowups} title="No follow-ups on Sundays" hint="Steps that land on a Sunday wait until Monday morning." />
                  </div>
                </Panel>
              </Section>
            </fieldset>
          </form>

          {isAdmin ? (
            <Section id="sequences" title="Follow-ups" note="Automatic messages to customers who haven't been reached, or haven't answered a quote. Times count from the start; quiet hours and the daily text limit still apply.">
              <form action={saveSequences}>
                <Panel footer={<Footer note="New steps apply to leads that come in after you save."><SubmitButton>Save follow-ups</SubmitButton></Footer>}>
                  <div className="divide-y divide-line">
                    <SequenceEditor
                      name="newLead"
                      title="New enquiries nobody has reached"
                      trigger="Starts when an enquiry arrives."
                      stops={["they reply", "someone calls or takes it", "booked or lost", "STOP"]}
                      initial={editSteps(s.sequences.newLead)}
                      sample={sample}
                    />
                    <SequenceEditor
                      name="quoteSent"
                      title="Quotes waiting for an answer"
                      trigger="Starts when a lead is marked Quote sent."
                      stops={["they reply", "booked or lost", "STOP"]}
                      initial={editSteps(s.sequences.quoteSent)}
                      sample={sample}
                    />
                  </div>
                </Panel>
              </form>
            </Section>
          ) : null}

          {isAdmin ? (
            <Section id="urgent" title="Urgent words" note="Enquiries and replies containing these get the urgent reply, the 10-minute target and an URGENT alert (after hours, to whoever is on call).">
              <form action={saveUrgentWords}>
                <Panel footer={<Footer><SubmitButton>Save urgent words</SubmitButton></Footer>}>
                  <UrgentWords initial={s.emergencyKeywords} defaults={DEFAULT_SETTINGS.emergencyKeywords} />
                </Panel>
              </form>
            </Section>
          ) : null}

          {isAdmin ? (
            <Section id="escalation" title="On call & escalation" note="Who hears about a lead nobody has reached, in what order, and who covers nights. Urgent enquiries after hours go to whoever is on call.">
              <form action={saveEscalation}>
                <Panel footer={<Footer><SubmitButton>Save on call &amp; escalation</SubmitButton></Footer>}>
                  <div className="divide-y divide-line">
                    <OnCallSchedule
                      initial={s.onCall}
                      tonight={onCallDay(new Date(), org.timezone) as "mon"}
                      people={[{ value: "", label: "Nobody", icon: <AssigneeAvatar person={null} size={20} showEmpty /> }, ...personOptions]}
                    />
                    <EscalationLadder initial={s.escalation} targets={escTargets} targetMinutes={s.slaMinutes} />
                  </div>
                </Panel>
              </form>
            </Section>
          ) : null}

          <Section id="team" title="Team and alerts" note="In business hours everyone with alerts on is told. After hours, urgent enquiries go to whoever is on call. Escalations go to owners and admins.">
            <Panel
              footer={
                isAdmin ? (
                  <form action={inviteMember} className="grid items-end gap-3 border-t border-line bg-paper px-5 pt-4 pb-5 md:grid-cols-[1.3fr_1fr_0.7fr_auto]">
                    <Field label="Invite by email" name="email" type="email" required placeholder="tech@riverahvac.com" />
                    <Field label="Name" name="full_name" />
                    <div>
                      <label className="label" htmlFor="invite-role">Role</label>
                      <Select
                        id="invite-role"
                        name="role"
                        defaultValue="staff"
                        options={[
                          { value: "staff", label: "Staff", hint: "Works leads, can’t change settings" },
                          { value: "admin", label: "Admin", hint: "Can also change settings and the team" },
                        ]}
                      />
                    </div>
                    <SubmitButton pending="Sending…">Send invite</SubmitButton>
                  </form>
                ) : null
              }
            >
              <TeamTable rows={teamRows} orgName={org.name} />
            </Panel>
          </Section>

          <Section id="sources" title="Enquiry sources" note="Share the hosted form, post enquiries from your own website, and point your Twilio number here.">
            <Panel>
              <div className="divide-y divide-line">
                <div className="p-5">
                  <div className="label">Hosted enquiry form</div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="num flex h-9 min-w-0 flex-1 items-center rounded-[8px] border border-control bg-paper px-3 text-[14px] text-ink">
                      <span className="truncate">{formUrl}</span>
                    </div>
                    <div className="flex gap-2">
                      <CopyButton text={formUrl} label="Copy link" className="btn-secondary" />
                      <a href={formUrl} target="_blank" rel="noreferrer" className="btn border border-line bg-white text-ink hover:bg-paper">
                        Open ↗
                      </a>
                    </div>
                  </div>
                  <p className="mt-2 text-[13px] text-faint">Link it from your website, Google Business Profile or Facebook page.</p>
                </div>
                <div className="p-5">
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <div className="label mb-0">From your own website form (POST JSON or form data)</div>
                    <CopyButton text={snippet} />
                  </div>
                  <CodeBlock code={snippet} />
                </div>
                <div className="p-5">
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <div className="label mb-0">Twilio number webhooks</div>
                    <CopyButton text={webhooks} />
                  </div>
                  <CodeBlock code={webhooks} />
                </div>
              </div>
            </Panel>
          </Section>

          {isAdmin ? (
            <Section id="messages" title="Messages" note="What ENQOR sends for you. Placeholders like {{first_name}} and {{company}} are filled in for each lead.">
              <form action={saveTemplates}>
                <Panel
                  footer={
                    <Footer note={<>Placeholders: <span className="text-muted">{"{{first_name}} {{name}} {{company}} {{service}} {{phone}} {{when}} {{next_open}} {{link}}"}</span></>}>
                      <SubmitButton>Save messages</SubmitButton>
                    </Footer>
                  }
                >
                  <TemplateEditor templates={s.templates} sample={sample} />
                </Panel>
              </form>
            </Section>
          ) : null}

          {isAdmin ? (
            <Section id="emergency" title="Emergency stop" note="Holds every automatic customer message for this business right away. Staff alerts keep working.">
              <div className={`overflow-hidden rounded-lg border ${org.automation_paused ? "border-negative bg-negative-bg" : "border-negative/50 bg-white"}`}>
                <div className="flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className={`mt-1.5 h-2.5 w-2.5 flex-none rounded-full ${org.automation_paused ? "bg-negative" : "bg-lime"}`} aria-hidden />
                    <div>
                      <div className="text-[17px] text-ink" style={{ fontWeight: 500 }}>
                        {org.automation_paused ? "Stopped. No automatic texts or emails are going to customers." : "Automation is running."}
                      </div>
                      <p className="mt-1 text-[14px] text-muted">
                        {org.automation_paused
                          ? "Messages that were due are held. Resume when you're ready and they go out again."
                          : "Use this if a message is wrong or going to the wrong people. You can resume at any time."}
                      </p>
                    </div>
                  </div>
                  <form action={toggleEmergencyStop}>
                    <SubmitButton
                      className={org.automation_paused ? "btn-primary" : "btn bg-negative text-white hover:bg-[#a51d27] active:translate-y-px"}
                      pending="…"
                    >
                      {org.automation_paused ? "Resume automation" : "Stop all automation"}
                    </SubmitButton>
                  </form>
                </div>
              </div>
            </Section>
          ) : null}

          {isSimulated() ? (
            <Section id="demo" title="Demo tools" note="Only in demo mode. Nothing is sent; everything is logged on the lead.">
              <Panel>
                <div className="grid md:grid-cols-2">
                  <form action={simulateMissedCall} className="flex flex-col">
                    <div className="flex-1 space-y-4 p-5">
                      <Field label="Missed call from" name="from" type="tel" defaultValue="(512) 555-0100" />
                    </div>
                    <Footer>
                      <SubmitButton className="btn-secondary" pending="Simulating…">Simulate a missed call</SubmitButton>
                    </Footer>
                  </form>
                  <form action={simulateInboundSms} className="flex flex-col border-t border-line md:border-t-0 md:border-l">
                    <div className="flex-1 space-y-4 p-5">
                      <Field label="Text from" name="from" type="tel" defaultValue="(512) 555-0100" />
                      <Field label="Message" name="body" defaultValue="Hi, our AC stopped working, can someone come today?" />
                    </div>
                    <Footer>
                      <SubmitButton className="btn-secondary" pending="Simulating…">Simulate an inbound text</SubmitButton>
                    </Footer>
                  </form>
                  <form action={simulateInboundEmail} className="flex flex-col border-t border-line md:col-span-2">
                    <div className="grid flex-1 gap-4 p-5 md:grid-cols-2">
                      <Field label="Email from" name="from" defaultValue="Dana Whitfield <dana@example.com>" />
                      <Field label="Subject" name="subject" defaultValue="Re: We've received your request" />
                      <div className="md:col-span-2">
                        <Field label="What they wrote" name="body" defaultValue="Thanks. Actually it's getting worse, there's a gas smell near the furnace now." />
                      </div>
                    </div>
                    <Footer note="Arrives as if your email provider forwarded it. Quoted earlier messages are stripped.">
                      <SubmitButton className="btn-secondary" pending="Simulating…">Simulate an inbound email</SubmitButton>
                    </Footer>
                  </form>
                </div>
              </Panel>
            </Section>
          ) : null}

          <Section id="businesses" title="Another business" note="For agencies running ENQOR for several clients. You'll switch to it straight away.">
            <form action={addBusiness}>
              <Panel footer={<Footer><SubmitButton className="btn-secondary" pending="Creating…">Create and switch</SubmitButton></Footer>}>
                <div className="grid gap-x-5 gap-y-4 p-5 md:grid-cols-2">
                  <Field label="Business name" name="name" required />
                  <div>
                    <label className="label" htmlFor="new-tz">Time zone</label>
                    <Select id="new-tz" name="timezone" defaultValue="America/New_York" options={TIME_ZONES.map(([z, l]) => ({ value: z, label: l }))} />
                  </div>
                </div>
              </Panel>
            </form>
          </Section>
        </div>
      </div>
    </div>
  );
}

/** A settings section: heading, one-line description, then its panel. */
function Section({ id, title, note, children }: { id: string; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-28 lg:scroll-mt-8">
      <h2 id={`${id}-h`} className="text-[18px] leading-tight tracking-[-0.015em] text-ink" style={{ fontWeight: 500 }}>{title}</h2>
      {note ? <p className="mt-1.5 max-w-[68ch] text-[14px] leading-6 text-muted">{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** 8px bordered panel; `footer` is usually a <Footer> bar. */
function Panel({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    // No overflow-hidden here: dropdown menus inside must be able to spill out of the panel.
    <div className="panel">
      {children}
      {footer}
    </div>
  );
}

/** Footer content: optional note on the left, actions right. */
function Footer({ note, children }: { note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-[11px] border-t border-line bg-paper px-5 py-3">
      <div className="min-w-0 text-[13px] text-faint">{note}</div>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}

function RuleRow({ id, title, hint, children }: { id: string; title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-8">
      <div>
        <label htmlFor={id} className="text-[14px] text-ink" style={{ fontWeight: 500 }}>{title}</label>
        <p className="mt-0.5 text-[13px] leading-5 text-muted">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function UnitInput({ id, name, min, defaultValue, unit }: { id: string; name: string; min: number; defaultValue: number; unit: string }) {
  return (
    <div className="flex h-9 w-max items-stretch overflow-hidden rounded-[8px] border border-control bg-white transition-colors focus-within:border-ink hover:border-ink/40">
      <input id={id} name={name} type="number" min={min} defaultValue={String(defaultValue)} className="num w-[76px] bg-white px-3 text-right text-[15px] text-ink focus:outline-none disabled:bg-raised disabled:text-faint" />
      <span className="flex items-center border-l border-line bg-paper px-3 text-[13px] whitespace-nowrap text-muted">{unit}</span>
    </div>
  );
}

/** Round switch over a real checkbox (posts "on" when checked, like before). */
function Toggle({ name, defaultChecked, title, hint }: { name: string; defaultChecked?: boolean; title: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-6">
      <span>
        <span className="block text-[14px] text-ink">{title}</span>
        {hint ? <span className="block text-[13px] text-muted">{hint}</span> : null}
      </span>
      <span className="relative mt-0.5 inline-flex flex-none">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
        <span className="h-5 w-9 rounded-full bg-control transition-colors peer-checked:bg-data peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-data peer-disabled:opacity-50" aria-hidden />
        <span className="pointer-events-none absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" aria-hidden />
      </span>
    </label>
  );
}

function Field(props: {
  label: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  type?: string;
  required?: boolean;
}) {
  const id = `f-${props.name}-${props.label.length}`;
  return (
    <div>
      <label className="label" htmlFor={id}>{props.label}</label>
      <input
        id={id}
        name={props.name}
        type={props.type ?? "text"}
        required={props.required}
        defaultValue={props.defaultValue}
        placeholder={props.placeholder}
        className={`input ${props.type === "tel" ? "num" : ""}`}
      />
    </div>
  );
}

/** Code with a line-number gutter, in the mono face. */
function CodeBlock({ code }: { code: string }) {
  return (
    <pre className="num overflow-x-auto rounded-lg border border-line bg-paper py-3 font-sans text-[13px] leading-6">
      <code className="grid grid-cols-[auto_1fr]">
        {code.split("\n").map((line, i) => (
          <span key={i} className="contents">
            <span className="pr-4 pl-4 text-right text-faint/70 select-none">{i + 1}</span>
            <span className="pr-4 whitespace-pre text-ink">{line || " "}</span>
          </span>
        ))}
      </code>
    </pre>
  );
}
