import { redirect } from "next/navigation";
import { requireUser, myOrgs } from "@/lib/auth";
import { userDb } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";
import { AuthFrame, NextSteps } from "@/components/auth-aside";

const ZONES: Array<[string, string]> = [
  ["America/New_York", "Eastern (New York)"],
  ["America/Chicago", "Central (Chicago)"],
  ["America/Denver", "Mountain (Denver)"],
  ["America/Phoenix", "Mountain, no DST (Phoenix)"],
  ["America/Los_Angeles", "Pacific (Los Angeles)"],
  ["America/Anchorage", "Alaska (Anchorage)"],
  ["Pacific/Honolulu", "Hawaii (Honolulu)"],
];

const STEPS = ["Name your business", "Hours", "Team"];

async function createOrg(formData: FormData) {
  "use server";
  await requireUser();
  const db = await userDb();
  const { error } = await db.rpc("create_organization", {
    p_name: String(formData.get("name") ?? "").trim() || "My HVAC company",
    p_timezone: String(formData.get("timezone") ?? "America/New_York"),
  });
  if (error) throw new Error(error.message);
  redirect("/settings");
}

export default async function Onboarding() {
  await requireUser();
  if ((await myOrgs()).length) redirect("/leads");
  return (
    <AuthFrame aside={<NextSteps />}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px]" aria-label="Setup steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2" aria-current={i === 0 ? "step" : undefined}>
            <span
              className={`num flex h-6 w-6 items-center justify-center rounded-full text-[12px] ${i === 0 ? "bg-ink text-white" : "text-faint ring-1 ring-control ring-inset"}`}
              style={{ fontWeight: 500 }}
            >
              {i + 1}
            </span>
            <span className={i === 0 ? "text-ink" : "text-faint"} style={{ fontWeight: i === 0 ? 500 : 400 }}>{s}</span>
            {i < STEPS.length - 1 ? <span className="mx-1 h-px w-5 bg-control" aria-hidden /> : null}
          </li>
        ))}
      </ol>

      <h1 className="mt-8 text-[40px] leading-[1.02] tracking-[-0.02em] text-ink sm:text-[48px]" style={{ fontWeight: 500 }}>
        Set up your business
      </h1>
      <p className="mt-5 text-[17px] leading-[1.55] text-muted sm:text-[18px]">
        Name it and pick its time zone. Hours, numbers and your team come next, in Settings.
      </p>

      <form action={createOrg} className="panel mt-10 overflow-hidden">
        <div className="space-y-5 p-5 sm:p-6">
          <div>
            <label className="label" htmlFor="name">Business name</label>
            <input id="name" name="name" required autoComplete="organization" className="input h-12 text-[16px]" placeholder="Rivera Heating & Air" />
          </div>
          <div>
            <label className="label" htmlFor="timezone">Time zone</label>
            <Select id="timezone" name="timezone" size="lg" defaultValue="America/New_York" options={ZONES.map(([z, l]) => ({ value: z, label: l }))} />
            <p className="mt-1.5 text-[13px] text-faint">Used for business hours, quiet hours and every time on screen.</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line bg-paper px-5 py-3 sm:px-6">
          <span className="text-[13px] text-faint">Step 1 of 3</span>
          <SubmitButton className="btn-primary h-11 px-5" pending="Creating…">Create business</SubmitButton>
        </div>
      </form>
    </AuthFrame>
  );
}
