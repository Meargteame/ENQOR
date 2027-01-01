/**
 * How ENQOR handles one missed call, as an exploded stack: four slabs, each a step, labelled at the side.
 * Pure SVG and CSS, no client code. The slab that texts back is the lit one.
 */
const W = 400;
const H = 600;
const CX = W / 2;
const HW = 128; // half the width of a slab's top
const HH = 64; // half its depth (2:1 isometric)
const T = 20; // thickness
const GAP = 132;
const TOP = 86;

export const STEPS = [
  { tag: "01 · Catch", text: "A call you can't pick up is forwarded to ENQOR. Voicemails are written out.", side: "left" },
  { tag: "02 · Text back", text: "Callers on mobiles get a text from your company name within seconds.", side: "right" },
  { tag: "03 · Sort", text: "No heat, no cooling and gas smell go to the top, with a clock on every callback.", side: "left" },
  { tag: "04 · Book", text: "Your team calls back and books the job. Monday's email shows what it brought in.", side: "right" },
] as const;

const yOf = (i: number) => TOP + i * GAP;
const pts = (p: Array<[number, number]>) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/** A diamond centred on (x, y) with half sizes (w, h). */
const diamond = (x: number, y: number, w: number, h: number) => pts([[x, y - h], [x + w, y], [x, y + h], [x - w, y]]);

function Slab({ y, lit, children }: { y: number; lit?: boolean; children?: React.ReactNode }) {
  const edge = lit ? "#ffffff" : "#5a5a5a";
  return (
    <g>
      <polygon points={pts([[CX - HW, y], [CX, y + HH], [CX, y + HH + T], [CX - HW, y + T]])} fill={lit ? "#cfd8f5" : "#1b1b1b"} stroke={edge} strokeWidth="1" />
      <polygon points={pts([[CX + HW, y], [CX, y + HH], [CX, y + HH + T], [CX + HW, y + T]])} fill={lit ? "#a9b9ee" : "#151515"} stroke={edge} strokeWidth="1" />
      <polygon points={diamond(CX, y, HW, HH)} fill={lit ? "#f4f6fd" : "#202020"} stroke={edge} strokeWidth="1" />
      <polygon points={diamond(CX, y, HW - 18, HH - 9)} fill="none" stroke={lit ? "#1450e6" : "#3c3c3c"} strokeWidth="1" />
      {children}
      {[[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy], k) => (
        <circle key={k} cx={CX + dx * (HW - 30)} cy={y + dy * (HH - 15)} r="1.6" fill={lit ? "#1450e6" : "#8a8a8a"} />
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
    <g>
      <polygon points={pts([[x - w, cy], [x, cy + h], [x, cy + h + t], [x - w, cy + t]])} fill={hot ? "#8e1a24" : "#262626"} stroke="#5a5a5a" strokeWidth="0.8" />
      <polygon points={pts([[x + w, cy], [x, cy + h], [x, cy + h + t], [x + w, cy + t]])} fill={hot ? "#6e141c" : "#1e1e1e"} stroke="#5a5a5a" strokeWidth="0.8" />
      <polygon points={diamond(x, cy, w, h)} fill={hot ? "#c4232f" : "#2e2e2e"} stroke={hot ? "#ff8a93" : "#6a6a6a"} strokeWidth="0.8" />
    </g>
  );
}

export function Stack() {
  const ys = STEPS.map((_, i) => yOf(i));
  return (
    <div className="gs-stack">
      <svg viewBox={`0 0 ${W} ${H}`} className="gs-svg" role="img" aria-label="Four steps: catch the call, text back, sort by urgency, book the job">
        {/* guides between the slabs */}
        {[-HW, HW].map((dx) => (
          <line key={dx} x1={CX + dx} y1={ys[0]! + T} x2={CX + dx} y2={ys[3]!} stroke="#3a3a3a" strokeDasharray="3 4" />
        ))}
        <line x1={CX} y1={ys[0]! + HH + T} x2={CX} y2={ys[3]! + HH} stroke="#3a3a3a" strokeDasharray="3 4" />
        {/* leaders out to the labels */}
        {STEPS.map((s, i) => {
          const left = s.side === "left";
          const x = left ? CX - HW : CX + HW;
          return (
            <g key={s.tag}>
              <line x1={left ? 0 : W} y1={ys[i]} x2={x} y2={ys[i]} stroke="#4a4a4a" />
              <circle cx={x} cy={ys[i]} r="3" fill="#d9d9d9" />
            </g>
          );
        })}
        {/* bottom first, so each slab sits over the one below */}
        {[3, 2, 1, 0].map((i) => (
          <g key={i} className="gs-layer" style={{ animationDelay: `${i * -1.1}s` }}>
            <Slab y={ys[i]!} lit={i === 1}>
              {i === 0 ? <polygon points={diamond(CX, ys[0]!, 34, 17)} fill="#2a2a2a" stroke="#6a6a6a" /> : null}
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
        <div key={s.tag} className={`gs-label gs-label-${s.side}`} style={{ top: `${(ys[i]! / H) * 100}%` }}>
          <p className="gs-tag">{s.tag}</p>
          <p className="gs-text">{s.text}</p>
        </div>
      ))}
    </div>
  );
}
