"use client";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";
import { ZONES } from "../zones";


type Action = (fd: FormData) => void | Promise<void>;

/** Business name + time zone on a white card. */
function Fields({ action }: { action: Action }) {
  return (
    <form action={action} className="overflow-hidden rounded-[20px] bg-white text-left text-ink shadow-[0_24px_60px_-24px_rgb(0_0_0/0.6)]">
      <div className="space-y-5 p-5 sm:p-6">
        <div>
          <label className="label" htmlFor="name">Business name</label>
          <input
            id="name"
            name="name"
            required
            maxLength={80}
            autoComplete="organization"
            className="input h-12 text-[16px]"
            placeholder="e.g. Rivera Heating & Air"
          />
        </div>
        <div>
          <label className="label" htmlFor="timezone">Time zone</label>
          <Select id="timezone" name="timezone" size="lg" defaultValue="America/New_York" options={ZONES.map(([z, l]) => ({ value: z, label: l }))} />
          <p className="mt-1.5 text-[13px] text-faint">Used for business hours, quiet hours and every time on screen.</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line bg-paper px-5 py-3 sm:px-6">
        <span className="text-[13px] text-faint">Then Settings</span>
        <SubmitButton className="btn-primary h-11 px-5" pending="Creating…">Create business</SubmitButton>
      </div>
    </form>
  );
}

const Title = () => (
  <>
    <div className="text-[13px] text-white/50">Welcome to ENQOR</div>
    <h1 className="mt-3 text-[40px] leading-[1.02] tracking-[-0.025em] text-balance text-white sm:text-[48px]" style={{ fontWeight: 500 }}>
      Set up your business
    </h1>
    <p className="mt-4 text-[17px] leading-[1.55] text-white/65">Name it and pick its time zone. ENQOR is set up for you after the first payment, so there is little left to do here.</p>
  </>
);

/* D.7 onboarding (owner chose "checklist"): what setup involves, as a checklist on the dark side; the form on a light panel. */
const PLAN: Array<[string, string]> = [
  ["Your business", "Name and time zone"],
  ["Business hours", "So after-hours callers get the right reply"],
  ["Phone numbers", "We set these up for you after the first payment"],
  ["Team and alerts", "Who hears about new enquiries, and who's on call"],
  ["Your enquiry form", "A link to share, or connect your website"],
];

export function SetupRail({ action }: { action: Action }) {
  return (
    <div className="grid w-full gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:items-center lg:gap-16">
      <div>
        <Title />
        <ol className="relative mt-9 hidden lg:block">
          <span className="absolute top-2 bottom-2 left-[11px] w-px bg-white/12" aria-hidden />
          {PLAN.map(([t, d], i) => (
            <li key={t} className="relative grid grid-cols-[24px_1fr] gap-4 pb-5 last:pb-0">
              <span
                className={`num grid h-6 w-6 place-items-center rounded-full text-[12px] ${i === 0 ? "bg-white text-ink" : "bg-ink text-white/50 ring-1 ring-white/15"}`}
                style={{ fontWeight: 600 }}
              >
                {i + 1}
              </span>
              <div>
                <div className={`text-[15px] ${i === 0 ? "text-white" : "text-white/70"}`} style={{ fontWeight: 500 }}>{t}</div>
                <p className="text-[13px] text-white/45">{i === 0 ? "Now" : d}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 hidden text-[13px] text-white/45 lg:block">Already talked to us? Use the sign-in link in our email instead. Your account is waiting there.</p>
      </div>
      <Fields action={action} />
    </div>
  );
}
