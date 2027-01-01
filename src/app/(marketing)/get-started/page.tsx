import type { Metadata } from "next";
import Link from "next/link";
import { FROM_LINE } from "@/lib/offer";
import { StartForm } from "../live";
import "../home.css";
import "./gs.css";

export const metadata: Metadata = {
  title: { absolute: "Get started · ENQOR" },
  description: `Tell us where to reach you and we set ENQOR up for your heating and cooling company. ${FROM_LINE}, no setup fee and no contract.`,
};

/** The pixel mark from the brand: a small grid, some squares lit. */
const MARK = [
  [0, 1, 1, 0, 0],
  [1, 0, 0, 1, 0],
  [1, 0, 0, 1, 0],
  [0, 1, 1, 0, 1],
];

/** The field of squares over the side: brightness from a fixed formula, so every render matches. */
const FIELD = Array.from({ length: 24 * 14 }, (_, i) => {
  const n = Math.sin(i * 12.9898) * 43758.5453;
  const r = n - Math.floor(n);
  return r > 0.96 ? -1 : r > 0.85 ? 0.35 : r > 0.55 ? 0.16 : 0.07;
});

const WHY: Array<{ tone: string; title: string; text: string }> = [
  { tone: "blue", title: "Set up for you", text: "Your number, hours, team, urgent words and the texting registration. You fill in one form." },
  { tone: "green", title: "Texted back in seconds", text: "Callers on mobiles hear from your company name before they ring the next one." },
  { tone: "amber", title: "No contract, no setup fee", text: `${FROM_LINE}, month to month. Calls and texts included.` },
];

export default function GetStartedPage() {
  return (
    <section className="gs" aria-labelledby="gs-h">
      <div className="gs-card">
        <div className="gs-form">
          <div className="gs-mark" aria-hidden>
            {MARK.flatMap((row, r) => row.map((on, c) => <i key={`${r}-${c}`} className={on ? "on" : undefined} />))}
          </div>
          <h1 id="gs-h" className="gs-h">Welcome to ENQOR.</h1>
          <p className="gs-sub">Missed-call text-back for heating and cooling companies.</p>
          <div className="gs-fields">
            <StartForm />
          </div>
          <p className="gs-foot">
            A person emails you within a day. Nothing starts and nothing is charged before you say so. Already with us? <Link href="/login">Log in</Link>
          </p>
        </div>
        <div className="gs-side">
          <div className="gs-pix" aria-hidden>
            {FIELD.map((o, i) => (
              <i key={i} className={o < 0 ? "lit" : undefined} style={o < 0 ? undefined : { opacity: o }} />
            ))}
          </div>
          <ul className="gs-why">
            {WHY.map((w) => (
              <li key={w.title}>
                <i className={`gs-ic gs-ic-${w.tone}`} aria-hidden />
                <div>
                  <p className="gs-why-t">{w.title}</p>
                  <p className="gs-why-s">{w.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
