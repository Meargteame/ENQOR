"use client";
import { startTransition, useActionState, useEffect, useState } from "react";
import { Select } from "@/components/select";
import { Badge } from "@/components/ui";
import type { CompanyProfile, Day, Window } from "@/lib/settings";
import { JOBS, TEAM_SIZES, TRADES } from "@/lib/setup";
import { leaveSetup, saveCompany, saveHours, savePhones, saveTeam, saveYou, type StepState } from "../actions";
import { ZONES } from "../zones";
import { Glyph, tileOf, type IconName } from "./icons";
import { Art, useDraft } from "./panel";

type Action = (s: StepState, f: FormData) => Promise<StepState>;
const opts = (list: Array<[string, string]>) => list.map(([value, label]) => ({ value, label }));
const QUIET = "cursor-pointer text-[13px] text-muted underline decoration-control underline-offset-4 hover:text-ink";

/** One step's form. What was typed stays put when something needs fixing. */
function Step({
  action,
  orgId,
  next = "Continue",
  skip,
  foot,
  children,
}: {
  action: Action;
  orgId?: string;
  next?: string;
  skip?: string;
  foot?: React.ReactNode;
  children: React.ReactNode | ((s: StepState) => React.ReactNode);
}) {
  const [state, run, busy] = useActionState(action, {});
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => run(data));
      }}
    >
      {orgId ? <input type="hidden" name="org" value={orgId} /> : null}
      <div className="space-y-5">
        {typeof children === "function" ? children(state) : children}
        {state.error ? <p role="alert" className="rounded-[12px] bg-negative-bg px-4 py-3 text-[14px] text-negative">{state.error}</p> : null}
      </div>
      <div className="mt-7 flex flex-col items-center gap-3">
        <button type="submit" disabled={busy} aria-busy={busy} className="btn-primary h-11 min-w-[200px] px-6 text-[15px]">{busy ? "Saving…" : next}</button>
        {skip ? <button type="submit" name="skip" value="1" formNoValidate disabled={busy} className="btn-secondary h-11 min-w-[200px] px-6 text-[15px]">{skip}</button> : null}
      </div>
      {foot ? <Foot>{foot}</Foot> : null}
    </form>
  );
}

const Foot = ({ children }: { children: React.ReactNode }) => (
  <p className="mx-auto mt-6 max-w-[440px] text-center text-[13px] leading-[1.55] text-balance text-muted [&_b]:font-semibold [&_b]:text-ink">{children}</p>
);

function Text({ label, name, hint, optional, ...input }: { label: string; name: string; hint?: string; optional?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}{optional ? " (optional)" : null}</label>
      <input id={name} name={name} className="input h-12 text-[16px]" aria-describedby={hint ? `${name}-hint` : undefined} {...input} />
      {hint ? <p id={`${name}-hint`} className="mt-2 text-[13px] leading-[1.45] text-faint">{hint}</p> : null}
    </div>
  );
}

function Pick({ label, name, options, value, onChange }: { label: string; name: string; options: Array<[string, string]>; value?: string | null; onChange?: (v: string) => void }) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <Select id={name} name={name} size="lg" defaultValue={value ?? options[0][0]} options={opts(options)} onChange={onChange} />
    </div>
  );
}

export function YouStep({ orgId, isNew, name, phone, job }: { orgId?: string; isNew: boolean; name: string; phone: string; job: string }) {
  const { set } = useDraft();
  return (
    <Step action={saveYou} orgId={orgId} foot={<><b>You’ll be the owner.</b> You can invite your team in step 5.</>}>
      {isNew ? <input type="hidden" name="new" value="1" /> : null}
      <Text label="Your name" name="full_name" required maxLength={80} autoComplete="name" defaultValue={name} onChange={(e) => set({ name: e.target.value })} />
      <Text label="Your mobile" optional name="phone" type="tel" autoComplete="tel" placeholder="(512) 555-0100" defaultValue={phone} hint="Where ENQOR alerts you about missed calls." />
      <Pick label="Your role" name="job" options={JOBS} value={job} onChange={(job) => set({ job })} />
    </Step>
  );
}

export function CompanyStep({ orgId, isNew, name, timezone, profile }: { orgId?: string; isNew: boolean; name: string; timezone?: string; profile: CompanyProfile }) {
  const { set } = useDraft();
  // A new company starts on the time zone of the computer it's made on, when that's one we offer.
  const [zone, setZone] = useState(timezone ?? ZONES[0][0]);
  useEffect(() => {
    if (timezone) return;
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (ZONES.some(([z]) => z === here)) setZone(here);
  }, [timezone]);
  useEffect(() => set({ zone }), [zone]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Step action={saveCompany} orgId={orgId} next={orgId ? "Continue" : "Create company"} foot={<><b>Why the website and address?</b> Phone companies ask for them before they allow texting.</>}>
      {isNew ? <input type="hidden" name="new" value="1" /> : null}
      <Text label="Company name" name="name" required maxLength={80} autoComplete="organization" placeholder="e.g. Rivera Heating & Air" defaultValue={name} onChange={(e) => set({ company: e.target.value })} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <Pick label="What you do" name="trade" options={TRADES} value={profile.trade} />
        <Pick label="Team size" name="team_size" options={TEAM_SIZES} value={profile.teamSize ?? "2-5"} />
      </div>
      <Pick key={zone} label="Time zone" name="timezone" options={ZONES} value={zone} onChange={(zone) => set({ zone })} />
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <Text label="Website" optional name="website" autoComplete="url" inputMode="url" placeholder="riverahvac.com" defaultValue={profile.website ?? ""} />
        <Text label="Address" optional name="address" maxLength={200} autoComplete="street-address" placeholder="Street, city, state" defaultValue={profile.address ?? ""} />
      </div>
    </Step>
  );
}

const WEEK: Array<[Day, string]> = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];

export function HoursStep({ orgId, hours, onCall }: { orgId: string; hours: Record<Day, Window[]>; onCall: boolean }) {
  const { set } = useDraft();
  const [week, setWeek] = useState(hours);
  const change = (patch: Partial<Record<Day, Window[]>>) => {
    const next = { ...week, ...patch };
    setWeek(next);
    set({ hours: next });
  };
  const first = week.mon[0];
  return (
    <Step action={saveHours} orgId={orgId} skip="Skip for now">
      <fieldset>
        <legend className="label">Opening hours</legend>
        <ul className="divide-y divide-line rounded-[12px] border border-line bg-white px-4">
          {WEEK.map(([d, label]) => {
            const [from, to] = week[d][0] ?? ["", ""];
            const open = week[d].length > 0;
            const edit = (w: Window) => change({ [d]: [w, ...week[d].slice(1)] });
            return (
              <li key={d} className="flex min-h-[50px] items-center gap-2 py-1.5">
                {/* A second shift set in Settings is kept, though only the first is shown here. */}
                <input type="hidden" name={`hours_${d}`} value={week[d].map(([a, b]) => `${a}-${b}`).join(", ")} />
                <label className="flex flex-none cursor-pointer items-center gap-3 text-[14px]" style={{ fontWeight: 500 }}>
                  <input type="checkbox" className="h-4 w-4" checked={open} onChange={() => change({ [d]: open ? [] : [first ?? ["08:00", "17:00"]] })} />
                  <span className="sm:hidden" aria-hidden>{label.slice(0, 3)}</span>
                  <span className="sr-only sm:not-sr-only">{label}</span>
                </label>
                {open ? (
                  <div className="ml-auto flex items-center gap-2 text-[13px] text-faint">
                    <input type="time" required className="input num su-time" aria-label={`${label} opens`} value={from} onChange={(e) => edit([e.target.value, to])} />
                    to
                    <input type="time" required className="input num su-time" aria-label={`${label} closes`} value={to} onChange={(e) => edit([from, e.target.value])} />
                  </div>
                ) : (
                  <span className="ml-auto text-[14px] text-faint">Closed</span>
                )}
              </li>
            );
          })}
        </ul>
        {first ? (
          <button type="button" className={`mt-3 ${QUIET}`} onClick={() => change({ tue: week.mon, wed: week.mon, thu: week.mon, fri: week.mon })}>
            Use Monday’s hours for Tuesday to Friday
          </button>
        ) : null}
      </fieldset>
      {/* The same switch as in Settings. */}
      <label className="flex cursor-pointer items-center justify-between gap-6 rounded-[12px] border border-line bg-white px-4 py-3.5">
        <span>
          <span className="block text-[14px] text-ink" style={{ fontWeight: 500 }}>Alert me about urgent calls after hours</span>
          <span className="block text-[13px] leading-[1.45] text-muted">Like no heat at night. You can set a weekly schedule later.</span>
        </span>
        <span className="relative inline-flex flex-none">
          <input type="checkbox" name="on_call" defaultChecked={onCall} className="peer sr-only" />
          <span className="h-5 w-9 rounded-full bg-control transition-colors peer-checked:bg-data peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-data" aria-hidden />
          <span className="pointer-events-none absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" aria-hidden />
        </span>
      </label>
    </Step>
  );
}

/** One of two choices: the same card as "What do you need?" on the enquiry form. */
function Choice({ name, value, icon, title, note, badge, checked, onChange }: { name: string; value: string; icon: IconName; title: string; note: string; badge?: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="group relative flex min-h-[112px] cursor-pointer flex-col rounded-[14px] border border-control bg-white p-3.5 transition-colors hover:border-ink/50 has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-checked:ring-inset has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-data">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="sr-only" />
      <span className="flex items-start justify-between gap-2">
        <span className={`grid h-9 w-9 flex-none place-items-center rounded-[10px] ${tileOf(icon)}`}><Glyph name={icon} size={18} /></span>
        <span className="flex items-start gap-2">
          {badge ? <Badge tone="positive">{badge}</Badge> : null}
          <span className="mt-1 h-4 w-4 flex-none rounded-full border border-control bg-white group-has-checked:border-[5px] group-has-checked:border-ink" aria-hidden />
        </span>
      </span>
      <span className="mt-3 text-[15px] leading-5 text-ink" style={{ fontWeight: 500 }}>{title}</span>
      <span className="mt-0.5 text-[13px] leading-[1.35] text-muted">{note}</span>
    </label>
  );
}

export function PhonesStep({ orgId, office, mode }: { orgId: string; office: string; mode: string }) {
  const { set } = useDraft();
  const [picked, setPicked] = useState(mode);
  const pick = (mode: string) => () => {
    setPicked(mode);
    set({ mode });
  };
  return (
    <Step action={savePhones} orgId={orgId} skip="Skip for now" foot={<><b>Nothing changes on your phones yet.</b> Your setup list shows the exact code to dial once your ENQOR number is connected.</>}>
      <Text label="Office phone" name="office_phone" type="tel" required autoComplete="tel" placeholder="(512) 555-0100" defaultValue={office} onChange={(e) => set({ office: e.target.value })} />
      <fieldset>
        <legend className="label">How calls reach ENQOR</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice name="call_mode" value="forwarded" icon="missed" title="Customers keep calling my number" note="Your phone company passes on the calls you miss." badge="Recommended" checked={picked === "forwarded"} onChange={pick("forwarded")} />
          <Choice name="call_mode" value="ring_office" icon="ring" title="Customers call a new ENQOR number" note="ENQOR rings your office first, and steps in if nobody answers." checked={picked === "ring_office"} onChange={pick("ring_office")} />
        </div>
      </fieldset>
    </Step>
  );
}

export function TeamStep({ orgId, invited }: { orgId: string; invited: string[] }) {
  const { set } = useDraft();
  const [rows, setRows] = useState([0, 1]);
  const [emails, setEmails] = useState<Record<number, string>>({});
  const type = (r: number, v: string) => {
    const next = { ...emails, [r]: v };
    setEmails(next);
    set({ invited: [...new Set([...invited, ...Object.values(next).map((e) => e.trim())])].filter(Boolean) });
  };
  return (
    <Step action={saveTeam} orgId={orgId} next="Send invites" skip="Skip for now" foot={<><b>They choose to join.</b> Each person gets an email from ENQOR. Staff work with leads; admins can also change settings.</>}>
      {(state) => {
        const sent = [...new Set([...invited, ...(state.sent ?? [])])];
        return (
          <>
            {sent.length ? <p className="rounded-[12px] border border-line bg-white px-4 py-3 text-[14px] break-words text-muted">Invited: <span className="text-ink">{sent.join(", ")}</span></p> : null}
            <div className="space-y-2">
              {rows.map((r, i) => (
                <div key={r} className="grid grid-cols-[minmax(0,1fr)_116px] gap-2">
                  <div>
                    <label className={i ? "sr-only" : "label"} htmlFor={`email-${r}`}>Work email</label>
                    <input id={`email-${r}`} name="email" type="email" className="input h-12 text-[16px]" placeholder="luis@company.com" autoComplete="off" onChange={(e) => type(r, e.target.value)} />
                  </div>
                  <div>
                    <label className={i ? "sr-only" : "label"} htmlFor={`role-${r}`}>Can do</label>
                    <Select id={`role-${r}`} name="role" size="lg" defaultValue="staff" options={[{ value: "staff", label: "Staff", hint: "Works with leads" }, { value: "admin", label: "Admin", hint: "Can change settings" }]} />
                  </div>
                </div>
              ))}
            </div>
            {rows.length < 5 ? <button type="button" className={QUIET} onClick={() => setRows((x) => [...x, Math.max(...x) + 1])}>Add another person</button> : null}
          </>
        );
      }}
    </Step>
  );
}

/** Switches the picture's card between the two texts a missed caller can get. Nothing is sent. */
export function TryStep({ orgId, when }: { orgId: string; when: string }) {
  const { draft, set } = useDraft();
  return (
    <>
      <fieldset>
        <legend className="label">When the call is missed</legend>
        <div className="grid grid-cols-2 gap-2">
          <Choice name="when" value="open" icon="hours" title="While you’re open" note="They hear you’ll call back shortly." checked={!draft.late} onChange={() => set({ late: false })} />
          <Choice name="when" value="closed" icon="moon" title="After hours" note={`They hear when: ${when}.`} checked={draft.late} onChange={() => set({ late: true })} />
        </div>
      </fieldset>
      <Art scene="try" email="" className="relative mt-5 min-h-[470px] lg:hidden" />
      <form action={leaveSetup} className="mt-7 flex justify-center">
        <input type="hidden" name="org" value={orgId} />
        <button className="btn-primary h-11 min-w-[200px] px-6 text-[15px]">Open ENQOR</button>
      </form>
      <Foot><b>This is a preview.</b> We set up your ENQOR number after the first payment, and texts start once phone companies approve it. The list on your Leads page shows what’s next.</Foot>
    </>
  );
}
