import Link from "next/link";
import { Wordmark } from "@/components/ui";

/**
 * Two-column frame for sign-in and onboarding (Lastgap hero): form column left,
 * pastel technical canvas right (hidden on phones).
 */
export function AuthFrame({ children, aside }: { children: React.ReactNode; aside: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-h-screen flex-col px-5 sm:px-10 lg:px-14 xl:px-20">
        <header className="flex h-16 items-center sm:h-20">
          <Link href="/" aria-label="ENQOR home"><Wordmark /></Link>
        </header>
        <main className="flex flex-1 items-center py-10 sm:py-16">
          <div className="w-full max-w-[440px]">{children}</div>
        </main>
        <footer className="flex h-16 items-center text-[13px] text-faint">Missed-call text-back and lead follow-up for HVAC companies.</footer>
      </div>
      <aside className="hidden p-3 lg:block" aria-hidden>
        <div className="sticky top-3 h-[calc(100vh-24px)] min-h-[620px] overflow-hidden rounded-lg bg-paper">
          <Tiles />
          <div className="relative flex h-full items-center justify-center p-10 xl:p-16">{aside}</div>
        </div>
      </aside>
    </div>
  );
}

const PASTELS = ["#ece8df", "#dcebf7", "#f4ead8", "#e6f4d7", "#f3e4dc", "#ffffff"];
// A fixed, hand-placed pattern so the canvas reads as designed, not random.
const PATTERN = [0, 5, 3, 0, 1, 5, 5, 2, 0, 5, 3, 4, 1, 0, 5, 4, 0, 5, 5, 3, 1, 0, 5, 2];

function Tiles() {
  return (
    <div className="absolute inset-0 grid grid-cols-6 grid-rows-4 gap-1.5 p-1.5">
      {PATTERN.map((c, i) => (
        <div key={i} className="rounded-[10px]" style={{ background: PASTELS[c] }} />
      ))}
    </div>
  );
}

/** White card floating over the canvas with the halo lift (no shadow). */
export function Float({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-line bg-white shadow-[0_0_0_10px_rgb(255_255_255/0.7)] ${className}`}>{children}</div>
  );
}

/** Sign-in canvas: a missed call becoming a lead, with the text-back that went out. Labelled example. */
export function LeadStory() {
  return (
    <div className="relative w-full max-w-[460px]">
      <Float className="w-[88%] p-5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-faint">Missed call · 6:42 PM</span>
          <span className="inline-flex h-6 items-center gap-1.5 rounded-md bg-warning-bg px-2.5 text-[12px] text-warning" style={{ fontWeight: 500 }}>
            <span className="h-1.5 w-1.5 rounded-full bg-wait" /> Waiting 4 min
          </span>
        </div>
        <div className="mt-3 text-[17px] text-ink" style={{ fontWeight: 500 }}>Dana Whitfield</div>
        <div className="num text-[14px] text-muted">(512) 555-0147 · No cooling</div>
        <div className="mt-4 flex gap-2">
          <span className="inline-flex h-8 items-center rounded-[8px] bg-ink px-3 text-[13px] text-white" style={{ fontWeight: 500 }}>Call back</span>
          <span className="inline-flex h-8 items-center rounded-[8px] bg-dusk px-3 text-[13px] text-ink" style={{ fontWeight: 500 }}>Claim</span>
        </div>
      </Float>

      <Float className="mt-6 ml-auto w-[82%] p-4">
        <div className="mb-2 flex items-center gap-2 text-[12px] text-faint">
          <span className="h-1.5 w-1.5 rounded-full bg-lime" /> Text-back sent automatically
        </div>
        <p className="rounded-xl rounded-tr-sm bg-mint px-3.5 py-2.5 text-[14px] leading-[1.45] text-ink">
          Hi, this is Rivera Heating &amp; Air. Sorry we missed your call! How can we help? Reply here or we&apos;ll call you back shortly. Reply STOP to opt out.
        </p>
      </Float>

      <Float className="mt-6 w-[74%] p-4">
        <div className="mb-2 text-[12px] text-faint">Dana replied</div>
        <p className="rounded-xl rounded-tl-sm bg-paper px-3.5 py-2.5 text-[14px] leading-[1.45] text-ink">
          AC is blowing warm air. Can someone come out today?
        </p>
      </Float>

      <div className="mt-6 text-right text-[12px] text-faint">Example</div>
    </div>
  );
}

/** Onboarding canvas: what happens after the business is created. */
export function NextSteps() {
  const steps: Array<[string, string]> = [
    ["Business hours", "So after-hours callers get the right reply and response targets count working minutes only."],
    ["Phone numbers", "Your Twilio number for calls and texts, and the office phone calls ring through to."],
    ["Team and alerts", "Who gets told about new enquiries, and who is on call after hours."],
    ["Your enquiry form", "A hosted form link to share, or send enquiries from your own website."],
  ];
  return (
    <Float className="w-full max-w-[440px] p-6">
      <div className="text-[12px] text-faint">After this, in Settings</div>
      <h2 className="mt-1 text-[20px] leading-tight tracking-[-0.015em] text-ink" style={{ fontWeight: 500 }}>What comes next</h2>
      <ol className="mt-5 divide-y divide-line border-y border-line">
        {steps.map(([t, d], i) => (
          <li key={t} className="grid grid-cols-[36px_1fr] gap-2 py-3.5">
            <span className="num text-[12px] leading-6 text-faint">{String(i + 1).padStart(3, "0")}</span>
            <div>
              <div className="text-[14px] text-ink" style={{ fontWeight: 500 }}>{t}</div>
              <p className="mt-0.5 text-[13px] leading-5 text-muted">{d}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[13px] text-muted">Each step starts with a sensible default you can change later.</p>
    </Float>
  );
}
