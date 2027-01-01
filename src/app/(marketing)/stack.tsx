/**
 * How ENQOR handles one missed call, as an exploded stack: four slabs, each a step, labelled at the side.
 * Pure SVG; colours come from stack.css, so it has a light and a dark version. The slab that texts back is the lit one.
 */
import "./stack.css";
const W = 400;
const H = 600;
const CX = W / 2;
const HW = 128; // half the width of a slab's top
const HH = 64; // half its depth (2:1 isometric)
const T = 20; // thickness
const GAP = 132;
const TOP = 86;

export const STEPS = [
  { tag: "01 · Capture", text: "Every missed call, text and website form becomes a lead. Voicemails are written out.", side: "left" },
  { tag: "02 · Respond", text: "Callers on mobiles get a text from your company name within seconds.", side: "right" },
  { tag: "03 · Follow up", text: "Urgent jobs go to the top, and every callback has a clock. Late ones go to you.", side: "left" },
  { tag: "04 · Measure", text: "Monday's email: missed calls, how many were reached, how fast, and the jobs booked.", side: "right" },
] as const;

const yOf = (i: number) => TOP + i * GAP;
const pts = (p: Array<[number, number]>) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/** A diamond centred on (x, y) with half sizes (w, h). */
const diamond = (x: number, y: number, w: number, h: number) => pts([[x, y - h], [x + w, y], [x, y + h], [x - w, y]]);

function Slab({ y, lit, children }: { y: number; lit?: boolean; children?: React.ReactNode }) {
  return (
    <g className={lit ? "st-slab st-lit" : "st-slab"}>
      <polygon className="st-l" points={pts([[CX - HW, y], [CX, y + HH], [CX, y + HH + T], [CX - HW, y + T]])} />
      <polygon className="st-r" points={pts([[CX + HW, y], [CX, y + HH], [CX, y + HH + T], [CX + HW, y + T]])} />
      <polygon className="st-top" points={diamond(CX, y, HW, HH)} />
      <polygon className="st-in" points={diamond(CX, y, HW - 18, HH - 9)} />
      {children}
      {[[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy], k) => (
        <circle key={k} className="st-dot" cx={CX + dx * (HW - 30)} cy={y + dy * (HH - 15)} r="1.6" />
      ))}
    </g>
  );
}

/** A small block standing on a slab, at grid spot (u, v) from the centre. */
function Block({ y, u, v, hot }: { y: number; u: number; v: number; hot?: boolean }) {
  const x = CX + (u - v) * 30;
  const cy = y + (u + v) * 15 - 6;
  const w = 24, h = 12, t = 8;
  return (
    <g className={hot ? "st-block st-hot" : "st-block"}>
      <polygon className="st-l" points={pts([[x - w, cy], [x, cy + h], [x, cy + h + t], [x - w, cy + t]])} />
      <polygon className="st-r" points={pts([[x + w, cy], [x, cy + h], [x, cy + h + t], [x + w, cy + t]])} />
      <polygon className="st-top" points={diamond(x, cy, w, h)} />
    </g>
  );
}

export function Stack({ tone = "light" }: { tone?: "light" | "dark" }) {
  const ys = STEPS.map((_, i) => yOf(i));
  return (
    <div className={`st st-${tone}`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="st-svg" role="img" aria-label="Four steps: catch the call, text back, sort by urgency, book the job">
        {/* guides between the slabs */}
        {[-HW, HW].map((dx) => (
          <line key={dx} x1={CX + dx} y1={ys[0]! + T} x2={CX + dx} y2={ys[3]!} className="st-guide" />
        ))}
        <line x1={CX} y1={ys[0]! + HH + T} x2={CX} y2={ys[3]! + HH} className="st-guide" />
        {/* leaders out to the labels */}
        {STEPS.map((s, i) => {
          const left = s.side === "left";
          const x = left ? CX - HW : CX + HW;
          return (
            <g key={s.tag}>
              <line className="st-lead" x1={left ? 0 : W} y1={ys[i]} x2={x} y2={ys[i]} />
              <circle className="st-pin" cx={x} cy={ys[i]} r="3" />
            </g>
          );
        })}
        {/* bottom first, so each slab sits over the one below */}
        {[3, 2, 1, 0].map((i) => (
          <g key={i} className="st-layer" style={{ animationDelay: `${i * -1.1}s` }}>
            <Slab y={ys[i]!} lit={i === 1}>
              {i === 0 ? <polygon className="st-pad" points={diamond(CX, ys[0]!, 34, 17)} /> : null}
              {i === 2 ? (
                <>
                  <Block y={ys[2]!} u={-1} v={-1} hot />
                  <Block y={ys[2]!} u={0} v={-1} />
                  <Block y={ys[2]!} u={-1} v={0} />
                  <Block y={ys[2]!} u={1} v={0} />
                  <Block y={ys[2]!} u={0} v={1} />
                </>
              ) : null}
              {i === 3 ? <Block y={ys[3]!} u={0} v={0} /> : null}
            </Slab>
          </g>
        ))}
      </svg>
      {STEPS.map((s, i) => (
        <div key={s.tag} className={`st-label st-label-${s.side}`} style={{ top: `${(ys[i]! / H) * 100}%` }}>
          <p className="st-tag">{s.tag}</p>
          <p className="st-text">{s.text}</p>
        </div>
      ))}
    </div>
  );
}
