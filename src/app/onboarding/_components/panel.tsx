"use client";
import { createContext, useContext, useMemo, useState } from "react";
import { Mark } from "@/components/ui";
import type { Day, Window } from "@/lib/settings";
import { JOBS, type StepKey } from "@/lib/setup";
import { ZONES } from "../zones";

/** What the picture's card shows: saved answers first, then whatever is being typed. */
export type Draft = {
  name: string;
  job: string;
  company: string;
  zone: string;
  hours: Record<Day, Window[]>;
  office: string;
  mode: string;
  invited: string[];
  late: boolean;
  /** The real missed-call text, with {company} left in, for each time of day. */
  open: string;
  closed: string;
};
const Ctx = createContext<{ draft: Draft; set: (d: Partial<Draft>) => void } | null>(null);
export const useDraft = () => useContext(Ctx)!;

export function DraftProvider({ saved, scene, children }: { saved: Draft; scene: Scene; children: React.ReactNode }) {
  // Kept per step: what was typed on one step and then skipped must not show on the next.
  const [typed, setTyped] = useState<{ scene: Scene; d: Partial<Draft> }>({ scene, d: {} });
  const value = useMemo(
    () => ({
      draft: { ...saved, ...(typed.scene === scene ? typed.d : {}) },
      set: (d: Partial<Draft>) => setTyped((t) => ({ scene, d: t.scene === scene ? { ...t.d, ...d } : d })),
    }),
    [saved, scene, typed],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export type Scene = StepKey | "invited";
/** Each step looks at a different part of the same picture. */
const VIEW: Record<Scene, { objectPosition: string; transform: string }> = {
  invited: { objectPosition: "40% 0", transform: "translateY(5%) scale(1.04)" },
  you: { objectPosition: "0% 0", transform: "translateY(3%) scale(1.02)" },
  company: { objectPosition: "100% 0", transform: "translateY(8%) scale(1.12)" },
  hours: { objectPosition: "60% 0", transform: "translateY(5%) scale(1.22)" },
  phones: { objectPosition: "10% 0", transform: "translateY(9%) scale(1.06)" },
  team: { objectPosition: "100% 0", transform: "translateY(4%) scale(1.02)" },
  try: { objectPosition: "20% 0", transform: "translateY(7%) scale(1.16)" },
};
const HEAD: Record<Scene, [string, string]> = {
  invited: ["Your team is", "already here"],
  you: ["Every missed call", "gets an answer"],
  company: ["Your name", "on every text"],
  hours: ["Open or closed,", "callers hear back"],
  phones: ["Keep the number", "customers know"],
  team: ["One list for", "the whole team"],
  try: ["They hang up,", "you’ve already replied"],
};

const time = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isNaN(h) || Number.isNaN(m) ? "…" : `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const DAYS: Array<[Day, string]> = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
/** Mon–Fri 8:00 AM to 5:00 PM: neighbouring days with the same hours share a line. */
function groups(hours: Draft["hours"]) {
  const out: Array<{ days: string; at: string }> = [];
  let from = "";
  for (const [d, label] of DAYS) {
    const at = hours[d].length ? hours[d].map(([a, b]) => `${time(a)} to ${time(b)}`).join(", ") : "Closed";
    const last = out.at(-1);
    if (last?.at === at) last.days = `${from}–${label}`;
    else {
      from = label;
      out.push({ days: label, at });
    }
  }
  return out;
}

function Pill({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return <span className="su-pill"><i className={ok ? "ok" : ""} />{children}</span>;
}
function Chip({ dot, children }: { dot?: "blue" | "ok"; children: React.ReactNode }) {
  return <span className="su-chip">{dot ? <i className={dot} /> : null}{children}</span>;
}
function Card({ title, sub, badge, children, chips }: { title: string; sub: string; badge: string; children: React.ReactNode; chips: React.ReactNode }) {
  return (
    <div className="su-float">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex-none text-ink"><Mark size={28} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] leading-5" style={{ fontWeight: 600 }}>{title}</div>
          <div className="truncate text-[12px] leading-4 text-muted">{sub}</div>
        </div>
        <Chip dot="ok">{badge}</Chip>
      </div>
      <div className="mt-3 text-[13px] leading-[1.5] text-muted">{children}</div>
      <div className="mt-3.5 flex flex-wrap gap-2">{chips}</div>
    </div>
  );
}
const Line = ({ a, b }: { a: string; b: string }) => (
  <div className="flex justify-between gap-4 px-3 py-2 text-[13px]"><span className="flex-none text-muted">{a}</span><span className="num min-w-0 truncate">{b}</span></div>
);

/** The blurred picture on the left, with a card that fills in as the form does. Every card is an example of what ENQOR does. */
export function Art({ scene, email, className = "" }: { scene: Scene; email: string; className?: string }) {
  const { draft: d } = useDraft();
  const company = d.company.trim() || "Your company";
  const text = (d.late ? d.closed : d.open).replaceAll("{company}", company);
  const week = groups(d.hours);
  const openDays = DAYS.filter(([k]) => d.hours[k].length).length;
  const office = d.office.trim() || "your office number";

  let pills: [React.ReactNode, React.ReactNode];
  let card: React.ReactNode;
  if (scene === "you") {
    pills = [<Pill key="a">Missed call, 2:14 PM</Pill>, <Pill key="b" ok>Text sent</Pill>];
    card = (
      <Card title={d.name.trim() || "Your name"} sub={email} badge={JOBS.find(([k]) => k === d.job)?.[1] ?? "Owner"} chips={<><Chip>1 person</Chip><Chip dot="blue">Setting up</Chip></>}>
        You’ll know the moment a call is missed, and who’s calling back.
      </Card>
    );
  } else if (scene === "company") {
    pills = [<Pill key="a">Your name, not ours</Pill>, <Pill key="b" ok>Your own number</Pill>];
    card = (
      <Card title={company} sub="Text to a missed caller" badge="Example" chips={<><Chip>{ZONES.find(([z]) => z === d.zone)?.[1] ?? "Your time zone"}</Chip><Chip dot="blue">You can edit it</Chip></>}>
        <p className="su-lines px-3 py-2.5">{d.open.replaceAll("{company}", company)}</p>
      </Card>
    );
  } else if (scene === "hours") {
    pills = [<Pill key="a">Missed call after hours</Pill>, <Pill key="b" ok>They know when you’ll call</Pill>];
    card = (
      <Card title={company} sub="Opening hours" badge={`Open ${openDays} ${openDays === 1 ? "day" : "days"}`} chips={<><Chip dot="ok">Replies day and night</Chip><Chip>Urgent calls flagged</Chip></>}>
        <div className="su-lines">{week.slice(0, 4).map((g) => <Line key={g.days} a={g.days} b={g.at} />)}</div>
      </Card>
    );
  } else if (scene === "phones") {
    const own = d.mode !== "ring_office";
    pills = [<Pill key="a">{own ? "Your office rings first" : "ENQOR rings your office"}</Pill>, <Pill key="b" ok>Nobody picks up? We do</Pill>];
    card = (
      <Card title="Where a call goes" sub={own ? "Your number stays the same" : "Customers call your ENQOR number"} badge="Example" chips={<><Chip>1 number to know</Chip><Chip dot="ok">No new phones</Chip></>}>
        <div className="su-lines">
          <Line a="Customer calls" b={own ? office : "your ENQOR number"} />
          <Line a="No answer" b={own ? "passes to ENQOR" : `after ringing ${office}`} />
          <Line a="ENQOR" b="texts them back" />
        </div>
      </Card>
    );
  } else if (scene === "team") {
    const people = d.invited.filter(Boolean);
    pills = [<Pill key="a">2 callers waiting</Pill>, <Pill key="b" ok>Someone’s on it</Pill>];
    card = (
      <Card title={company} sub="Your team" badge={`${1 + people.length} ${people.length ? "people" : "person"}`} chips={<><Chip>Same list for everyone</Chip><Chip dot="ok">No double calls</Chip></>}>
        <div className="su-lines">
          <Line a={d.name.trim() || "You"} b="Owner" />
          {people.slice(0, 3).map((e) => (
            <div key={e} className="flex justify-between gap-4 px-3 py-2 text-[13px]"><span className="min-w-0 truncate text-muted">{e}</span><span className="flex-none">Invited</span></div>
          ))}
        </div>
      </Card>
    );
  } else if (scene === "try") {
    pills = [<Pill key="a">{d.late ? "Missed call after hours" : "Missed call just now"}</Pill>, <Pill key="b" ok>Text sent</Pill>];
    card = (
      <Card title={company} sub="Text to a missed caller" badge="Example" chips={<><Chip dot="blue">{d.late ? "After hours" : "While you’re open"}</Chip><Chip dot="ok">Team alerted</Chip></>}>
        <p className="su-lines px-3 py-2.5" aria-live="polite">{text}</p>
      </Card>
    );
  } else {
    pills = [<Pill key="a">You’re invited</Pill>, <Pill key="b" ok>Ready when you are</Pill>];
    card = (
      <Card title={company} sub="Uses ENQOR" badge="Invited you" chips={<><Chip>Shared inbox</Chip><Chip dot="ok">Missed calls in one place</Chip></>}>
        Join to see missed calls and messages, and who’s already calling back.
      </Card>
    );
  }

  return (
    <aside className={`su-art flex flex-col p-6 lg:p-8 ${className}`} aria-label="Example">
      {/* eslint-disable-next-line @next/next/no-img-element -- 27 KB, already the right size */}
      <img src="/setup/gradient.webp" alt="" style={VIEW[scene]} />
      <div className="su-grain" />
      <div className="su-dots su-dots-tr" />
      <div className="su-dots su-dots-bl" />
      <p className="text-[24px] leading-[1.15] tracking-[-0.025em] lg:text-[30px]" style={{ fontWeight: 600 }}>
        {HEAD[scene][0]}<br />{HEAD[scene][1]}
      </p>
      <div key={scene} className="flex flex-1 flex-col">
        <div className="su-in flex flex-1 flex-col justify-center gap-7 py-7 lg:gap-16">
          <div>{pills[0]}</div>
          <div className="self-end">{pills[1]}</div>
        </div>
        <div className="su-in su-in-2">{card}</div>
      </div>
    </aside>
  );
}
