import Link from "next/link";
import type { Metadata } from "next";
import { Select } from "@/components/select";
import { requireMember } from "@/lib/auth";
import { isOperator } from "@/lib/ops";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { pushPublicKey } from "@/lib/integrations/push";
import { env, isSimulated } from "@/lib/env";
import { backupTwiml, backupUrlFor } from "@/lib/integrations/twilio-account";
import { callbackPhone } from "@/lib/workflows/call-screening";
import { blockedNumbers } from "@/lib/workflows/spam-calls";
import { captchaSiteKey } from "@/lib/http/captcha";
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
  cancelInvitation,
  removeMember,
  saveBusinessSettings,
  saveMember,
  saveEscalation,
  saveSequences,
  saveStaffPermissions,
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
import { PhoneAlerts } from "./_components/phone-alerts";
import { TeamTable, type TeamRow } from "./_components/team-table";
import { CopyButton } from "./_components/copy-button";
import { CallForwardingGuide } from "./_components/call-forwarding";
import { SequenceEditor, type EditStep } from "./_components/sequence-editor";
import { UrgentWords } from "./_components/urgent-words";
import { BookingTimes } from "./_components/booking-fields";
import { saveBooking, saveIntake, saveReviews } from "./growth-actions";
import { findOpenSlots } from "@/lib/workflows/booking";
import { offerText, pickOffer } from "@/lib/workflows/booking-rules";
import { askText, closingText } from "@/lib/workflows/intake-rules";
import { EscalationLadder, OnCallSchedule } from "./_components/escalation-editor";
import { AssigneeAvatar, toPeople } from "../leads/_components/shared";
import { localParts, onCallDay, scheduledOnCall } from "@/lib/workflows/rules";
import { PERMISSIONS } from "@/lib/permissions";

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
  const { user, membership } = await requireMember();
  const db = await userDb();
  const { data, error } = await db.rpc("create_organization", {
    p_name: String(formData.get("name") ?? "New business"),
    p_timezone: String(formData.get("timezone") ?? "America/New_York"),
  });
  if (error) throw new Error(error.message);
  // Same person, same phone: without this their alerts for the new business are email only until they notice.
  const { full_name, phone, notify_sms, notify_email } = membership;
  await adminDb().from("memberships").update({ full_name, phone, notify_sms, notify_email }).eq("org_id", String(data)).eq("user_id", user.id);
  (await cookies()).set(ORG_COOKIE, String(data), { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/settings");
}

export default async function SettingsPage() {
  const { org, membership, user } = await requireMember();
  const s = resolveSettings(org.settings);
  const isAdmin = membership.role !== "staff";
  // The texting number decides which business gets a number's calls and texts, so only the people
  // running ENQOR can set it (FIX-LIST S-3).
  const canSetNumber = isAdmin && isOperator(user.email);
  const { data: memberRows } = await adminDb().from("memberships").select("*").eq("org_id", org.id).order("created_at");
  const members = (memberRows ?? []) as Membership[];
  // Waiting for an existing account to accept (L-7). Empty before the invitations migration runs.
  const { data: inviteRows } = await adminDb().from("invitations").select("id, email, role").eq("org_id", org.id).order("created_at");
  const invitations = (inviteRows ?? []) as Array<{ id: string; email: string; role: string }>;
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
  // With the captcha on, the API refuses form posts without a token, so websites embed the hosted form instead.
  const captchaOn = Boolean(captchaSiteKey());
  const embed = `<iframe src="${formUrl}" title="Request service" style="width:100%;height:1500px;border:0"></iframe>`;
  const webhooks = `A call comes in     POST ${base}/api/twilio/voice\nA message comes in  POST ${base}/api/twilio/sms`;

  const [returnMobile, blocked] = await Promise.all([callbackPhone(org), blockedNumbers(org.id)]);
  const backupXml = backupTwiml({ name: org.name, mode: s.calls.mode, officePhone: org.office_phone, mobile: returnMobile });

  const scheduledNow = scheduledOnCall(new Date(), org.timezone, s.onCall);
  const pushKey = pushPublicKey();
  const pushDevices = pushKey
    ? ((must(await adminDb().from("push_devices").select("id, user_id, endpoint, label, created_at").in("user_id", members.map((m) => m.user_id)).order("created_at"), "the devices") ?? []) as Array<{ id: string; user_id: string; endpoint: string; label: string; created_at: string }>)
    : [];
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
      notifyPush: pushDevices.some((d) => d.user_id === m.user_id),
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
    textback: "Text-back sent.",
    error: "the number can't receive texts",
    seconds: "24",
    visit: "Thu, Dec 3, 8-10 AM",
    visit_kind: "Repair visit",
    address: "Address: 12 Oak St, Austin.",
    summary: 'Needs: "AC is leaking".',
    quote_link: `${base}/q/example`,
    quote: "Furnace replacement",
    quote_choice: "Better at $8,900",
    quote_reason: "price",
    review_link: s.reviews.url ?? "https://g.page/r/example/review",
    transcript: "“Hi, our AC stopped blowing cold this morning, please call me back.”",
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

  // Same order as the sections on the page.
  const nav: NavItem[] = [
    { id: "business", label: "Business", group: "Your business" },
    { id: "calls", label: "Calls", group: "Your business" },
    { id: "hours", label: "Hours", group: "Your business" },
    { id: "rules", label: "Response rules", group: "Your business" },
    ...(isAdmin
      ? [
          { id: "sequences", label: "Follow-ups", group: "Automation" },
          { id: "intake", label: "Questions by text", group: "Automation" },
          { id: "booking", label: "Booking", group: "Automation" },
          { id: "reviews", label: "Reviews", group: "Automation" },
          { id: "messages", label: "Messages", group: "Automation" },
          { id: "urgent", label: "Urgent words", group: "Automation" },
          { id: "escalation", label: "On call & escalation", group: "Automation" },
          { id: "emergency", label: "Emergency stop", tone: "danger" as const, group: "Automation" },
        ]
      : []),
    { id: "team", label: "Team", group: "People" },
    { id: "permissions", label: "What staff can do", group: "People" },
    { id: "sources", label: "Enquiry sources", group: "Connect" },
    ...(isSimulated() ? [{ id: "demo", label: "Demo tools", group: "Connect" }] : []),
    { id: "businesses", label: "Businesses", group: "Connect" },
  ];

  // What a customer would get right now, from the real schedule, so the owner can check it before turning it on.
  const nextTimes = isAdmin ? pickOffer(await findOpenSlots(org), [], org.timezone) : [];
  const bookingPreview = nextTimes.length
    ? offerText({ company: org.name, slots: nextTimes, tz: org.timezone, feeNote: s.booking.feeNote, lead: "pick a visit time.", reviews: s.reviews.enabled })
    : null;
  // The whole conversation, word for word, from the same functions that write the real texts.
  const intakePreview: Array<["us" | "them", string]> = [
    ["them", "My AC is leaking"],
    ["us", askText({ company: org.name, ask: "address" })],
    ["them", "12 Oak St, Austin"],
    ["us", askText({ company: org.name, ask: "name" })],
    ["them", "Dana Whitfield"],
    ["us", closingText({ company: org.name, firstName: "Dana", when: "shortly", urgent: false, complete: true })],
  ];
  const widget = `<script src="${base}/widget.js" data-key="${org.public_key}" async></script>`;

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
          <>
            {org.automation_paused ? (
              <a href="#emergency" className="inline-flex"><Badge tone="negative">Automation stopped</Badge></a>
            ) : (
              <span className="flex items-center gap-2 text-[13px] text-muted">
                <span className="h-2 w-2 rounded-full bg-lime" aria-hidden /> Automation running
              </span>
            )}
            {isAdmin ? (
              <a href="/settings/history" className="btn-secondary btn-sm ml-2 inline-flex items-center gap-1.5">
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.4h2.4M8 5v3.2l2 1.3" />
                </svg>
                Change history
              </a>
            ) : null}
          </>
        }
      />

      <div className="lg:grid lg:grid-cols-[188px_minmax(0,1fr)] lg:gap-12">
        <aside className="lg:self-start lg:sticky lg:top-8">
          <SettingsNav items={nav} />
        </aside>

        <div className="mt-6 min-w-0 space-y-14 lg:mt-0">
          <form action={saveBusinessSettings}>
            <fieldset disabled={!isAdmin} className="min-w-0 space-y-14">
              <Section id="business" title="Business" note="Your Twilio number is the one ENQOR texts from. The office phone is your main business number.">
                <Panel footer={isAdmin ? <Footer note={saveNote}><SubmitButton>Save settings</SubmitButton></Footer> : null}>
                  <div className="grid gap-x-5 gap-y-4 p-5 md:grid-cols-2">
                    <Field label="Business name" name="name" defaultValue={org.name} required />
                    <div>
                      <label className="label" htmlFor="timezone">Time zone</label>
                      <Select id="timezone" name="timezone" defaultValue={org.timezone} options={zones.map(([z, l]) => ({ value: z, label: l }))} />
                    </div>
                    <Field label="Office phone (your main business number)" name="office_phone" type="tel" defaultValue={fmtPhone(org.office_phone)} placeholder="(512) 555-0100" />
                    <Field
                      label="Twilio number"
                      name="sms_number"
                      type="tel"
                      defaultValue={fmtPhone(org.sms_number)}
                      placeholder={canSetNumber ? "(512) 555-0199" : "Not connected yet"}
                      readOnly={!canSetNumber}
                      hint={canSetNumber ? undefined : "Set automatically when you connect your Twilio account (Integrations → Twilio)."}
                    />
                    <div className="md:col-span-2">
                      <Field
                        label="Customer emails come from"
                        name="email_from"
                        defaultValue={org.email_from ?? ""}
                        placeholder={canSetNumber ? "Rivera Heating & Air <hello@riverahvac.com>" : `${org.name} (ENQOR's address)`}
                        readOnly={!canSetNumber}
                        hint={canSetNumber ? undefined : "Want emails to come from your own address? Contact us and we'll set it up."}
                      />
                    </div>
                  </div>
                </Panel>
              </Section>

              <Section id="calls" title="Calls" note="Keep your existing business number: your phone company forwards the calls you miss to ENQOR, and ENQOR texts the caller back.">
                <Panel footer={isAdmin ? <Footer note={saveNote}><SubmitButton>Save settings</SubmitButton></Footer> : null}>
                  <div className="divide-y divide-line">
                    <RuleRow id="call_mode" title="How calls reach ENQOR" hint="Pick the second option if customers keep calling your usual number and only missed calls are forwarded to ENQOR.">
                      <Select
                        id="call_mode"
                        name="call_mode"
                        defaultValue={s.calls.mode}
                        className="w-[300px]"
                        options={[
                          { value: "ring_office", label: "Customers call the ENQOR number", hint: "ENQOR rings your office phone first" },
                          { value: "forwarded", label: "My number forwards missed calls to ENQOR", hint: "Every forwarded call gets a text back" },
                        ]}
                      />
                    </RuleRow>
                    <div className="bg-white px-5 pt-4 pb-5">
                      <Toggle
                        name="texting_live"
                        defaultChecked={s.texting.live}
                        title="Texting is approved (A2P registration done)"
                        hint="Turn on once Twilio shows your A2P campaign as approved. Until then ENQOR still catches missed calls and voicemails and alerts your team by email, but doesn't text callers, because carriers would block the texts."
                      />
                    </div>
                    <div className="bg-white px-5 pt-4 pb-5">
                      <Toggle
                        name="voicemail"
                        defaultChecked={s.calls.voicemail}
                        title="Let missed callers leave a voicemail"
                        hint="After the apology they hear a beep and can talk for up to 2 minutes. ENQOR adds the recording and a written transcript to the lead and alerts your team. Twilio charges a few cents per voicemail for the recording and transcript."
                      />
                    </div>
                    <div className="space-y-4 bg-white px-5 pt-4 pb-5">
                      <Toggle
                        name="callback_ring"
                        defaultChecked={s.calls.callbackRing}
                        title="Ring a mobile when a customer calls the texting number back"
                        hint="Only used when your number forwards missed calls to ENQOR. Customers you've texted in the last two weeks sometimes ring that number: ENQOR rings this mobile, whoever answers presses 1, and if nobody does the caller can leave a message."
                      />
                      <div className="max-w-[300px]">
                        <Field
                          label="Mobile to ring"
                          name="callback_phone"
                          type="tel"
                          defaultValue={s.calls.callbackPhone ? fmtPhone(s.calls.callbackPhone) : ""}
                          placeholder={returnMobile && !s.calls.callbackPhone ? fmtPhone(returnMobile) : "(512) 555-0147"}
                          hint={
                            s.calls.callbackPhone || returnMobile
                              ? "Leave empty to ring the owner's mobile from Team. Not your office phone, and not a phone that forwards to ENQOR."
                              : "No owner has a mobile in Team yet, so returned calls go to voicemail until you enter one."
                          }
                        />
                      </div>
                    </div>
                    <div className="bg-white px-5 pt-4 pb-5">
                      <Field
                        label="Your other phone lines"
                        name="own_numbers"
                        defaultValue={(s.calls.ownNumbers ?? []).map((n) => fmtPhone(n)).join(", ")}
                        placeholder="(512) 555-0111, (512) 555-0112"
                        hint="Some phone systems forward a call showing one of your own lines instead of the caller's number. List them, separated by commas, and ENQOR won't text them. Your office phone is already covered."
                      />
                    </div>
                    {blocked ? (
                      <div className="space-y-3 bg-white px-5 pt-4 pb-5">
                        <Toggle
                          name="key_check"
                          defaultChecked={s.calls.keyCheck}
                          title="Ask new callers to press a key"
                          hint="Stops most recorded calls. Callers you don't know hear “press any key” before the call goes on; customers and earlier leads don't. Someone who hangs up still counts as a missed call. Someone who stays on without pressing is stopped, and listed so you can check."
                        />
                        <p className="text-[13px] text-muted">
                          {blocked.length ? <span className="num">{blocked.length} {blocked.length === 1 ? "number" : "numbers"} blocked. </span> : null}
                          <Link href="/settings/blocked" className="link">Blocked callers and stopped calls</Link>
                        </p>
                      </div>
                    ) : null}
                    <RuleRow id="quiet_days" title="Warn when calls stop for" hint="Working days without a single call, in case your phone company dropped the forwarding. ENQOR support is told, and it shows on Activity. 0 turns it off.">
                      <UnitInput id="quiet_days" name="quiet_days" min={0} defaultValue={s.calls.quietDays ?? 0} unit="days" />
                    </RuleRow>
                    <div className="space-y-4 bg-white px-5 pt-4 pb-5">
                      <Field
                        label="Backup if ENQOR can't be reached"
                        name="backup_url"
                        type="url"
                        defaultValue={s.calls.backupUrl ?? ""}
                        placeholder="https://handler.twilio.com/twiml/…"
                        hint={`An address Twilio reads instead, so callers still reach a person. ${backupUrlFor(org.settings) ? "" : "None is set: if ENQOR is down, callers hear an error. "}In Twilio, create a TwiML Bin with the text below, then paste its address here. If your office phone or the mobile above changes, update the bin too.`}
                      />
                      <div className="flex items-start gap-3">
                        <pre className="num min-w-0 flex-1 overflow-x-auto rounded-lg border border-line bg-paper px-4 py-3 font-sans text-[13px] leading-6 whitespace-pre-wrap text-ink">{backupXml}</pre>
                        <CopyButton text={backupXml} />
                      </div>
                    </div>
                    <div className="p-5">
                      <p className="mb-3 text-[13px] font-medium text-ink">Set up forwarding from your existing number</p>
                      <CallForwardingGuide enqorNumber={org.sms_number} mode={s.calls.mode} />
                    </div>
                  </div>
                </Panel>
              </Section>

              <Section id="hours" title="Business hours" note="Used for response targets and for what the after-hours reply says. Add a second shift for split days.">
                <Panel footer={isAdmin ? <Footer note={saveNote}><SubmitButton>Save settings</SubmitButton></Footer> : null}>
                  <HoursEditor days={DAYS.map(([key, label]) => ({ key, label, windows: s.businessHours[key] }))} quiet={s.quietHours} now={localParts(new Date(), org.timezone)} />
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
                      trigger="Starts when a quote is marked sent. A revised quote starts it again."
                      stops={["they reply", "they say yes or no", "the quote expires", "STOP"]}
                      initial={editSteps(s.sequences.quoteSent)}
                      sample={sample}
                    />
                    <RuleRow id="quote_valid_days" title="Quotes are valid for" hint="The usual expiry for a new quote (it can be changed per quote). Expired quotes stop their follow-ups.">
                      <UnitInput id="quote_valid_days" name="quote_valid_days" min={1} defaultValue={s.quotes.validDays} unit="days" />
                    </RuleRow>
                    <RuleRow id="quote_nudge_days" title="Flag a quote that's gone quiet after" hint="No reply from the customer and no call or text from the team. It shows as “Needs a nudge” on the lead and on Quotes.">
                      <UnitInput id="quote_nudge_days" name="quote_nudge_days" min={1} defaultValue={s.quotes.nudgeDays} unit="days" />
                    </RuleRow>
                  </div>
                </Panel>
              </form>
            </Section>
          ) : null}

          {isAdmin ? (
            <Section id="intake" title="Questions by text" note="When a missed caller writes back, ENQOR asks what's wrong, the address and the name, one at a time. Your team gets the answers in one alert before calling.">
              <form action={saveIntake}>
                <Panel footer={<Footer note="Only new conversations use the change."><SubmitButton>Save questions</SubmitButton></Footer>}>
                  <div className="divide-y divide-line">
                    <div className="px-5 py-4">
                      <Toggle
                        name="intake_on"
                        defaultChecked={s.intake.enabled}
                        title="Ask callers for details by text"
                        hint="ENQOR skips anything it already knows and stops as soon as someone on your team replies, or the customer asks for a person. No heat and no cooling alert your team at once. Gas and carbon monoxide get the safety line and no questions."
                      />
                    </div>
                    <div className="px-5 py-4">
                      <div className="label">An example</div>
                      <div className="flex max-w-[34rem] flex-col gap-2">
                        {intakePreview.map(([who, line]) => (
                          <p key={line} className={`px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap text-ink ${who === "us" ? "mr-8 self-start rounded-[18px] rounded-bl-md bg-[#eaf0fd]" : "ml-8 self-end rounded-[18px] rounded-br-md bg-paper"}`}>
                            <span className="sr-only">{who === "us" ? "ENQOR: " : "Customer: "}</span>
                            {line}
                          </p>
                        ))}
                      </div>
                      <p className="mt-2 text-[13px] text-muted">If they stop answering, your team gets what they said after 5 minutes. The callback clock keeps running throughout.</p>
                      {s.texting.live ? null : <p className="mt-2 text-[13px] text-muted">Starts working once texting is approved for your number (Calls, above).</p>}
                    </div>
                  </div>
                </Panel>
              </form>
            </Section>
          ) : null}

          {isAdmin ? (
            <Section id="booking" title="Booking" note="Customers pick one of your open times themselves, by text or on your booking page. The visit goes on your Schedule and your team is alerted, day or night.">
              <form action={saveBooking}>
                <Panel footer={<Footer note="Customers see the change right away."><SubmitButton>Save booking</SubmitButton></Footer>}>
                  <div className="divide-y divide-line">
                    <div className="px-5 py-4">
                      <Toggle
                        name="booking_on"
                        defaultChecked={s.booking.enabled}
                        title="Let customers book a visit by text"
                        hint="A missed caller replies BOOK, gets up to three open times and picks one with a number."
                      />
                    </div>
                    <div className="px-5 py-4">
                      <Toggle
                        name="booking_online"
                        defaultChecked={s.booking.online}
                        title="Let customers book a visit online"
                        hint="A page with your open times. Your enquiry form and the button on your website link to it."
                      />
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <div className="num flex h-9 min-w-0 flex-1 items-center rounded-[8px] border border-control bg-paper px-3 text-[14px] text-ink"><span className="truncate">{`${formUrl}/book`}</span></div>
                        <div className="flex gap-2">
                          <CopyButton text={`${formUrl}/book`} />
                          {s.booking.online ? <a href={`/f/${org.public_key}/book`} target="_blank" rel="noopener" className="btn-secondary btn-sm">Open</a> : null}
                        </div>
                      </div>
                    </div>
                    <p className="px-5 py-3 text-[13px] text-muted">ENQOR can&apos;t see other calendars, so set aside times you keep free for these visits. Gas and carbon monoxide messages never get a booking, only the safety line and your team&apos;s alert.</p>
                    <BookingTimes booking={s.booking} />
                    <RuleRow id="booking_per" title="Visits per window" hint="How many visits one window can hold. Visits your team adds to the Schedule count too.">
                      <UnitInput id="booking_per" name="booking_per" min={1} defaultValue={s.booking.perWindow} unit="visits" />
                    </RuleRow>
                    <RuleRow id="booking_notice" title="Shortest notice" hint="Nobody can pick a window that starts sooner than this.">
                      <UnitInput id="booking_notice" name="booking_notice" min={0} defaultValue={s.booking.noticeHours} unit="hours" />
                    </RuleRow>
                    <RuleRow id="booking_ahead" title="How far ahead" hint="The last day customers can pick.">
                      <UnitInput id="booking_ahead" name="booking_ahead" min={1} defaultValue={s.booking.daysAhead} unit="days" />
                    </RuleRow>
                    <div className="grid gap-x-5 gap-y-4 px-5 py-4 md:grid-cols-2">
                      <Field label="Price line (optional)" name="booking_fee" defaultValue={s.booking.feeNote ?? ""} placeholder="The visit is $89" hint="Shown with the times in your words, so nobody is surprised at the door." />
                      <Field label="Days off (optional)" name="booking_off" defaultValue={s.booking.daysOff.map((d) => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$2/$3/$1")).join(", ")} placeholder="12/25/2026, 01/01/2027" hint="Holidays and days you're closed, separated by commas." />
                    </div>
                    <div className="px-5 py-4">
                      <div className="label">What a customer would get by text right now</div>
                      {bookingPreview ? (
                        <p className="max-w-[34rem] rounded-[18px] rounded-bl-md bg-[#eaf0fd] px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap text-ink">{bookingPreview}</p>
                      ) : (
                        <p className="text-[13px] text-negative">No open times with these settings, so nobody is offered one. Add a window or allow more visits per window.</p>
                      )}
                      {s.texting.live ? null : <p className="mt-2 text-[13px] text-muted">Starts working once texting is approved for your number (Calls, above).</p>}
                    </div>
                  </div>
                </Panel>
              </form>
            </Section>
          ) : null}

          {isAdmin ? (
            <Section id="reviews" title="Reviews" note="When a visit is marked done, the customer gets one message with your review link. Repeat customers are asked at most once in six months.">
              <form action={saveReviews}>
                <Panel footer={<Footer><SubmitButton>Save reviews</SubmitButton></Footer>}>
                  <div className="divide-y divide-line">
                    <div className="px-5 py-4">
                      <Toggle
                        name="reviews_on"
                        defaultChecked={s.reviews.enabled}
                        title="Ask for a review after a visit"
                        hint="Every customer gets the same message. Google bars asking only the happy ones or offering a reward. It goes by text when they agreed to texts, otherwise by email, never at night or on a Sunday."
                      />
                    </div>
                    <div className="px-5 py-4">
                      <Field label="Your review link" name="reviews_url" type="url" defaultValue={s.reviews.url ?? ""} placeholder="https://g.page/r/…/review" hint="In your Google Business Profile, choose Ask for reviews and copy the link. Paste the full link, because phone companies block shortened ones." />
                    </div>
                    <RuleRow id="reviews_delay" title="Send it after" hint="Hours after the visit is marked done. Estimate visits aren't asked about.">
                      <UnitInput id="reviews_delay" name="reviews_delay" min={0} defaultValue={s.reviews.delayHours} unit="hours" />
                    </RuleRow>
                  </div>
                </Panel>
              </form>
            </Section>
          ) : null}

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

          <Section id="team" title="Team and alerts" note="In business hours everyone with alerts on is told. After hours, urgent enquiries go to whoever is on call. Escalations go to owners and admins.">
            <Panel
              footer={
                isAdmin ? (
                  <>
                  {invitations.length ? (
                    <ul className="divide-y divide-line border-t border-line">
                      {invitations.map((inv) => (
                        <li key={inv.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                          <span className="text-ink">{inv.email}</span>
                          <span className="text-muted">Invited as {inv.role === "admin" ? "admin" : "staff"}, waiting for them to accept</span>
                          <form action={cancelInvitation.bind(null, inv.id)} className="ml-auto">
                            <SubmitButton className="btn-secondary btn-sm" pending="…">Cancel invite</SubmitButton>
                          </form>
                        </li>
                      ))}
                    </ul>
                  ) : null}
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
                  </>
                ) : null
              }
            >
              {pushKey ? (
                <PhoneAlerts
                  publicKey={pushKey}
                  devices={pushDevices
                    .filter((d) => d.user_id === user.id)
                    .map((d) => ({ id: d.id, endpoint: d.endpoint, label: d.label, added: new Date(d.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: org.timezone }) }))}
                />
              ) : null}
              <TeamTable rows={teamRows} orgName={org.name} />
            </Panel>
          </Section>

          <Section
            id="permissions"
            title="What staff can do"
            note={
              isAdmin
                ? "Owners and admins can always do everything. These apply to everyone with the Staff role."
                : "Set by the owners and admins of this business."
            }
          >
            <form action={saveStaffPermissions}>
              <fieldset disabled={!isAdmin} className="min-w-0">
                <Panel footer={isAdmin ? <Footer note="Takes effect straight away, also for people signed in now."><SubmitButton>Save</SubmitButton></Footer> : null}>
                  <div className="divide-y divide-line">
                    {PERMISSIONS.map((p) => (
                      <div key={p.key} className="px-5 py-4">
                        <Toggle name={`perm_${p.key}`} defaultChecked={s.staff[p.key]} title={p.label} hint={p.hint} />
                      </div>
                    ))}
                  </div>
                </Panel>
              </fieldset>
            </form>
          </Section>

          <Section id="sources" title="Enquiry sources" note="Share the hosted form, post enquiries from your own website, and connect your Twilio number.">
            <Panel>
              <div className="divide-y divide-line">
                <div className="p-5">
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <div className="label mb-0">Text us button for your website</div>
                    <CopyButton text={widget} />
                  </div>
                  <CodeBlock code={widget} />
                  <p className="mt-2 text-[13px] text-faint">
                    Paste this line before the closing body tag of your website. Visitors get a small “Text us” button, leave their number and what&apos;s wrong, and hear back by text. Add data-label=&quot;Get help&quot; or data-color=&quot;#0b5cff&quot; to change the words or the color.
                  </p>
                </div>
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
                    <div className="label mb-0">{captchaOn ? "On your own website (embed the form)" : "From your own website form (POST JSON or form data)"}</div>
                    <CopyButton text={captchaOn ? embed : snippet} />
                  </div>
                  <CodeBlock code={captchaOn ? embed : snippet} />
                  {captchaOn ? (
                    <p className="mt-2 text-[13px] text-faint">The spam check is on, so website forms that post straight to ENQOR are refused. Embed this form instead, or send enquiries from your server with an API key.</p>
                  ) : null}
                </div>
                <div className="p-5">
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <div className="label mb-0">Your Twilio number</div>
                    <Link href="/integrations/accounts/twilio" className="btn-secondary btn-sm">{org.sms_number ? "Manage" : "Connect Twilio"}</Link>
                  </div>
                  <p className="text-[13px] text-muted">
                    Connecting your Twilio account points your number here automatically. Only if you set it up by hand in Twilio, use these:
                  </p>
                  <div className="mt-2 flex items-start gap-3">
                    <div className="min-w-0 flex-1"><CodeBlock code={webhooks} /></div>
                    <CopyButton text={webhooks} />
                  </div>
                </div>
              </div>
            </Panel>
          </Section>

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
                      <label className="flex items-center gap-2.5 text-[14px] text-ink"><input type="checkbox" name="photo" className="h-4 w-4 accent-black" /> With a photo</label>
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

/** Heading tiles use the same category colours as the lead page and Reports. */
const ICON: Record<string, { tile: string; d: string }> = {
  business: { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M2.5 13.5h11M3.5 13.5V6l4.5-3.5L12.5 6v7.5M6.5 13.5v-4h3v4" },
  hours: { tile: "bg-[#d9f1ef] text-[#0f6e66]", d: "M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z" },
  rules: { tile: "bg-[#efe9fb] text-[#5b3cc4]", d: "M3 4.5h10M3 8h6M3 11.5h8M12 8.5v5M9.5 11l2.5 2.5 2.5-2.5" },
  sequences: { tile: "bg-[#efe9fb] text-[#5b3cc4]", d: "M9 1.8 3.5 9h4L7 14.2 12.5 7h-4Z" },
  intake: { tile: "bg-[#efe9fb] text-[#5b3cc4]", d: "M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H6.5l-3 2.5V11H4a1.5 1.5 0 0 1-1.5-1.5ZM6.6 5.4a1.4 1.4 0 1 1 1.9 1.3c-.4.2-.5.4-.5.8M8 9v.1" },
  booking: { tile: "bg-[#d9f1ef] text-[#0f6e66]", d: "M3.6 3h8.8A1.6 1.6 0 0 1 14 4.6v7.8a1.6 1.6 0 0 1-1.6 1.6H3.6A1.6 1.6 0 0 1 2 12.4V4.6A1.6 1.6 0 0 1 3.6 3ZM2 6.5h12M5.2 1.8v2.4M10.8 1.8v2.4M5.6 10l1.6 1.6 3.2-3.2" },
  reviews: { tile: "bg-[#ecf3d2] text-[#557200]", d: "m8 2 1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1L2 6.3l4.2-.5Z" },
  messages: { tile: "bg-[#efe9fb] text-[#5b3cc4]", d: "M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H6.5l-3 2.5V11H4a1.5 1.5 0 0 1-1.5-1.5Z" },
  urgent: { tile: "bg-[#fbeedd] text-[#9a5b00]", d: "M8 2.5 14 13H2Zm0 4v3m0 1.8v.2" },
  escalation: { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M4 7a4 4 0 0 1 8 0c0 3 1.5 4.5 1.5 4.5h-11S4 10 4 7Zm2.5 6.5a1.6 1.6 0 0 0 3 0" },
  emergency: { tile: "bg-negative-bg text-negative", d: "M5.5 2h5L14 5.5v5L10.5 14h-5L2 10.5v-5ZM6.2 6.2h3.6v3.6H6.2Z" },
  team: { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M6 2.8a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6ZM1.8 13.5c.5-2.3 2.2-3.7 4.2-3.7s3.7 1.4 4.2 3.7M10.8 3a2.2 2.2 0 0 1 0 4.3M12.2 9.9c1 .6 1.8 1.9 2 3.6" },
  permissions: { tile: "bg-[#dbe6fb] text-[#1246cc]", d: "M4 7.5h8a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1Zm1.5 0V5a2.5 2.5 0 0 1 5 0v2.5" },
  sources: { tile: "bg-[#fbeedd] text-[#9a5b00]", d: "M2 9.5h3.2l1 1.8h3.6l1-1.8H14M2.6 9.5 4.3 3.6c.1-.4.5-.6.9-.6h5.6c.4 0 .8.2.9.6l1.7 5.9V12a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z" },
  demo: { tile: "bg-paper text-muted", d: "M5 3v10l8-5Z" },
  businesses: { tile: "bg-paper text-muted", d: "M8 3v10M3 8h10" },
};

/** A settings section: heading with its icon tile, one-line description, then its panel. */
function Section({ id, title, note, children }: { id: string; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-28 lg:scroll-mt-8">
      <div className="flex items-center gap-3">
        {ICON[id] ? (
          <span aria-hidden className={`grid h-8 w-8 flex-none place-items-center rounded-full ${ICON[id].tile}`}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d={ICON[id].d} />
            </svg>
          </span>
        ) : null}
        <h2 id={`${id}-h`} className="text-[18px] leading-tight tracking-[-0.015em] text-ink" style={{ fontWeight: 500 }}>{title}</h2>
      </div>
      {note ? <p className={`mt-1.5 max-w-[68ch] text-[14px] leading-6 text-muted ${ICON[id] ? "sm:pl-11" : ""}`}>{note}</p> : null}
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
  readOnly?: boolean;
  hint?: string;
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
        readOnly={props.readOnly}
        aria-describedby={props.hint ? `${id}-hint` : undefined}
        defaultValue={props.defaultValue}
        placeholder={props.placeholder}
        className={`input ${props.type === "tel" ? "num" : ""} ${props.readOnly ? "cursor-default opacity-70" : ""}`}
      />
      {props.hint ? <p id={`${id}-hint`} className="mt-1.5 text-[12px] text-ink/60">{props.hint}</p> : null}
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
