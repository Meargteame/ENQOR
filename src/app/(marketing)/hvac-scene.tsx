/**
 * An American street drawn like an engraving, in the brand blue: hills of trees, houses with their AC
 * condensers, a shop with units on the roof, power lines and a service van. Built from SVG shapes and
 * line patterns, not a photo. Decorative only.
 */

const W = 1600;
const H = 520;
const GROUND = 430;

/** Fixed pseudo-random numbers, so every render draws the same street. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const f = (n: number) => n.toFixed(1);

function Patterns() {
  return (
    <defs>
      <pattern id="hv-siding" width="8" height="5" patternUnits="userSpaceOnUse">
        <path d="M0 4.5H8" stroke="currentColor" strokeWidth="0.55" opacity="0.75" />
      </pattern>
      <pattern id="hv-shingle" width="12" height="10" patternUnits="userSpaceOnUse">
        <path d="M0 5H12M0 10H12M3 0V5M9 5V10" stroke="currentColor" strokeWidth="0.7" />
      </pattern>
      <pattern id="hv-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M0 0V4" stroke="currentColor" strokeWidth="0.8" />
      </pattern>
      <pattern id="hv-hatch-d" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M0 0V2.6" stroke="currentColor" strokeWidth="0.9" />
      </pattern>
      <pattern id="hv-leaf" width="11" height="9" patternUnits="userSpaceOnUse">
        <path d="M1 7q2.2-4.5 4.4 0M6.5 3q2.2-4.5 4.4 0" fill="none" stroke="currentColor" strokeWidth="0.8" />
      </pattern>
      <pattern id="hv-leaf-d" width="8" height="7" patternUnits="userSpaceOnUse">
        <path d="M0.5 5.5q1.8-3.6 3.6 0M4.5 2q1.8-3.6 3.6 0" fill="none" stroke="currentColor" strokeWidth="0.9" />
        <circle cx="2.3" cy="6.3" r="0.6" fill="currentColor" />
      </pattern>
      <pattern id="hv-stipple" width="6" height="6" patternUnits="userSpaceOnUse">
        <circle cx="1.5" cy="1.5" r="0.7" fill="currentColor" />
        <circle cx="4.5" cy="4.5" r="0.55" fill="currentColor" />
      </pattern>
      <pattern id="hv-grille" width="2.6" height="10" patternUnits="userSpaceOnUse">
        <path d="M1.3 0V10" stroke="currentColor" strokeWidth="0.6" />
      </pattern>
      <pattern id="hv-glass" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
        <rect width="5" height="5" fill="var(--hv-glass)" />
        <path d="M0 0V5" stroke="currentColor" strokeWidth="0.45" opacity="0.6" />
      </pattern>
      <pattern id="hv-road" width="7" height="3" patternUnits="userSpaceOnUse">
        <path d="M0 2.5H7" stroke="currentColor" strokeWidth="0.5" opacity="0.55" />
      </pattern>
    </defs>
  );
}

/** A tree crown: a cluster of scalloped circles filled with leaf strokes, darker underneath. */
function Tree({ x, y, r, seed, dense }: { x: number; y: number; r: number; seed: number; dense?: boolean }) {
  const rand = rng(seed);
  const blobs = Array.from({ length: 7 }, () => ({
    cx: x + (rand() - 0.5) * r * 1.3,
    cy: y + (rand() - 0.6) * r * 1.1,
    rr: r * (0.45 + rand() * 0.35),
  }));
  return (
    <g>
      <path d={`M${f(x)} ${f(y + r * 0.4)}V${f(y + r * 1.5)}`} stroke="currentColor" strokeWidth="2" />
      {blobs.map((b, i) => (
        <circle key={i} cx={b.cx} cy={b.cy} r={b.rr} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="0.7" />
      ))}
      {blobs.map((b, i) => (
        <circle key={`l${i}`} cx={b.cx} cy={b.cy} r={b.rr} fill={dense || i % 3 === 0 ? "url(#hv-leaf-d)" : "url(#hv-leaf)"} opacity="0.75" />
      ))}
    </g>
  );
}

/** A tall narrow evergreen, in stacked tiers. */
function Pine({ x, base, h }: { x: number; base: number; h: number }) {
  const tiers = 5;
  return (
    <g>
      {Array.from({ length: tiers }, (_, i) => {
        const top = base - h + (i * h) / (tiers + 1);
        const half = 6 + i * 3.2;
        return <path key={i} d={`M${f(x)} ${f(top)}L${f(x + half)} ${f(top + h / 3)}H${f(x - half)}Z`} fill="url(#hv-leaf-d)" stroke="currentColor" strokeWidth="0.8" />;
      })}
      <path d={`M${f(x)} ${f(base - 8)}V${f(base)}`} stroke="currentColor" strokeWidth="1.6" />
    </g>
  );
}

/** An outdoor AC condenser: a louvred box with the fan on top and the copper lines into the wall. */
function Condenser({ x, w = 34, h = 28, wallX }: { x: number; w?: number; h?: number; wallX?: number }) {
  const top = GROUND - h;
  return (
    <g>
      {wallX !== undefined ? <path d={`M${f(x + 4)} ${f(top + 8)}H${f(wallX)}M${f(x + 4)} ${f(top + 12)}H${f(wallX)}`} stroke="currentColor" strokeWidth="1" fill="none" /> : null}
      <rect x={x} y={top} width={w} height={h} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="1.1" />
      <rect x={x + 3} y={top + 5} width={w - 6} height={h - 8} fill="url(#hv-grille)" stroke="currentColor" strokeWidth="0.6" />
      <ellipse cx={x + w / 2} cy={top} rx={w / 2 - 3} ry="3.4" fill="var(--hv-ground)" stroke="currentColor" strokeWidth="0.9" />
      <path d={`M${f(x + w / 2 - 8)} ${f(top)}H${f(x + w / 2 + 8)}M${f(x + w / 2)} ${f(top - 2.6)}V${f(top + 2.6)}`} stroke="currentColor" strokeWidth="0.7" />
      <rect x={x - 2} y={GROUND - 1} width={w + 4} height="3" fill="currentColor" />
    </g>
  );
}

function Window({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="url(#hv-glass)" stroke="currentColor" strokeWidth="1" />
      <path d={`M${f(x + w / 2)} ${f(y)}V${f(y + h)}M${f(x)} ${f(y + h / 2)}H${f(x + w)}`} stroke="currentColor" strokeWidth="0.8" />
      <rect x={x - 2} y={y + h} width={w + 4} height="2.4" fill="currentColor" />
    </g>
  );
}

/** A house: clapboard walls, a shingled gable roof shaded on one side, a chimney and windows. */
function House({ x, w, floors, seed, condenser = "right" }: { x: number; w: number; floors: 1 | 2; seed: number; condenser?: "left" | "right" | "none" }) {
  const rand = rng(seed);
  const h = floors === 2 ? 112 : 66;
  const roofH = w * (0.32 + rand() * 0.1);
  const top = GROUND - h;
  const peak = top - roofH;
  const cx = x + w / 2;
  const chimX = x + w * (rand() > 0.5 ? 0.22 : 0.68);
  const rows = floors === 2 ? [top + 16, top + 66] : [top + 14];
  const cols = w > 130 ? [0.16, 0.42, 0.7] : [0.18, 0.62];
  const doorCol = cols.length === 3 ? 0.42 : 0.62;
  return (
    <g>
      <rect x={chimX} y={peak + roofH * 0.2} width="12" height={roofH * 0.6} fill="url(#hv-hatch)" stroke="currentColor" strokeWidth="1" />
      <rect x={x} y={top} width={w} height={h} fill="var(--hv-ground)" />
      <rect x={x} y={top} width={w} height={h} fill="url(#hv-siding)" stroke="currentColor" strokeWidth="1.2" />
      <polygon points={`${f(x - 9)},${f(top)} ${f(cx)},${f(peak)} ${f(x + w + 9)},${f(top)}`} fill="var(--hv-ground)" />
      <polygon points={`${f(x - 9)},${f(top)} ${f(cx)},${f(peak)} ${f(x + w + 9)},${f(top)}`} fill="url(#hv-shingle)" stroke="currentColor" strokeWidth="1.2" />
      <polygon points={`${f(cx)},${f(peak)} ${f(x + w + 9)},${f(top)} ${f(cx)},${f(top)}`} fill="url(#hv-hatch)" opacity="0.55" />
      <path d={`M${f(x - 9)} ${f(top)}H${f(x + w + 9)}`} stroke="currentColor" strokeWidth="2" />
      {rows.flatMap((ry, r) =>
        cols.map((c) => {
          const isDoor = r === rows.length - 1 && c === doorCol;
          if (isDoor) {
            const dw = 20, dh = 40;
            return (
              <g key={`${r}-${c}`}>
                <rect x={x + w * c} y={GROUND - dh} width={dw} height={dh} fill="url(#hv-hatch-d)" stroke="currentColor" strokeWidth="1" />
                <rect x={x + w * c + 5} y={GROUND - dh + 6} width={10} height={10} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="0.7" />
                <path d={`M${f(x + w * c - 6)} ${f(GROUND - dh - 4)}H${f(x + w * c + dw + 6)}`} stroke="currentColor" strokeWidth="2" />
              </g>
            );
          }
          return <Window key={`${r}-${c}`} x={x + w * c} y={ry} w={20} h={26} />;
        }),
      )}
      {floors === 2 ? <circle cx={cx} cy={top - roofH * 0.38} r="6" fill="url(#hv-glass)" stroke="currentColor" strokeWidth="0.9" /> : null}
      {condenser === "right" ? <Condenser x={x + w + 8} wallX={x + w} /> : condenser === "left" ? <Condenser x={x - 42} wallX={x} /> : null}
    </g>
  );
}

/** A rooftop unit: a box with a fan circle and a duct going down into the roof. */
function RooftopUnit({ x, roof, w = 46 }: { x: number; roof: number; w?: number }) {
  const h = 22;
  return (
    <g>
      <rect x={x} y={roof - h} width={w} height={h} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="1.1" />
      <rect x={x + 4} y={roof - h + 5} width={w * 0.45} height={h - 9} fill="url(#hv-grille)" stroke="currentColor" strokeWidth="0.6" />
      <ellipse cx={x + w * 0.74} cy={roof - h} rx={w * 0.18} ry="2.6" fill="url(#hv-hatch-d)" stroke="currentColor" strokeWidth="0.8" />
      <path d={`M${f(x + w * 0.74)} ${f(roof - h)}V${f(roof - h - 8)}h6`} stroke="currentColor" strokeWidth="1" fill="none" />
    </g>
  );
}

/** A low commercial building with a flat roof, a sign band and three units on top. */
function Shop({ x, w }: { x: number; w: number }) {
  const h = 128;
  const top = GROUND - h;
  return (
    <g>
      {[0.12, 0.42, 0.72].map((p) => (
        <RooftopUnit key={p} x={x + w * p} roof={top} />
      ))}
      <path d={`M${f(x + w * 0.2)} ${f(top - 14)}H${f(x + w * 0.42)}`} stroke="currentColor" strokeWidth="3" />
      <rect x={x} y={top} width={w} height={h} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="1.2" />
      <rect x={x} y={top} width={w} height={h} fill="url(#hv-stipple)" opacity="0.45" />
      <rect x={x - 4} y={top - 6} width={w + 8} height="8" fill="url(#hv-hatch-d)" stroke="currentColor" strokeWidth="1" />
      <rect x={x + 14} y={top + 14} width={w - 28} height="18" fill="var(--hv-ground)" stroke="currentColor" strokeWidth="1" />
      <text x={x + w / 2} y={top + 27} textAnchor="middle" fill="currentColor" fontSize="10.5" letterSpacing="2.2" fontFamily="ui-monospace, Menlo, monospace">
        HEATING &amp; COOLING
      </text>
      {Array.from({ length: 4 }, (_, i) => (
        <rect key={i} x={x + 14 + i * ((w - 28) / 4)} y={top + 46} width={(w - 28) / 4 - 8} height="40" fill="url(#hv-glass)" stroke="currentColor" strokeWidth="1" />
      ))}
      <rect x={x + w - 58} y={GROUND - 36} width="32" height="36" fill="url(#hv-hatch-d)" stroke="currentColor" strokeWidth="1" />
      <Condenser x={x - 44} w={38} h={30} wallX={x} />
    </g>
  );
}

/** The service van, ladder on the roof, parked on the street. */
function Van({ x, base }: { x: number; base: number }) {
  const w = 150;
  const h = 62;
  const top = base - h;
  return (
    <g>
      <path d={`M${f(x)} ${f(base - 10)}V${f(top + 6)}q0-6 6-6H${f(x + w - 44)}l26 22q12 4 12 14V${f(base - 10)}Z`} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="1.3" />
      <path d={`M${f(x)} ${f(base - 30)}H${f(x + w)}`} stroke="currentColor" strokeWidth="0.8" />
      <rect x={x} y={base - 30} width={w - 6} height="20" fill="url(#hv-hatch)" opacity="0.5" />
      <path d={`M${f(x + w - 40)} ${f(top + 4)}l20 17H${f(x + w - 40)}Z`} fill="url(#hv-glass)" stroke="currentColor" strokeWidth="0.9" />
      <path d={`M${f(x + w - 46)} ${f(top)}V${f(base - 10)}`} stroke="currentColor" strokeWidth="0.8" />
      <text x={x + 52} y={top + 26} textAnchor="middle" fill="currentColor" fontSize="9" letterSpacing="1.4" fontFamily="ui-monospace, Menlo, monospace">
        HEAT · AIR
      </text>
      <text x={x + 52} y={top + 38} textAnchor="middle" fill="currentColor" fontSize="7" letterSpacing="1.2" fontFamily="ui-monospace, Menlo, monospace">
        24/7 SERVICE
      </text>
      {/* ladder */}
      <path d={`M${f(x + 8)} ${f(top - 6)}H${f(x + w - 56)}M${f(x + 8)} ${f(top - 2)}H${f(x + w - 56)}`} stroke="currentColor" strokeWidth="1" />
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={`M${f(x + 12 + i * 10)} ${f(top - 6)}V${f(top - 2)}`} stroke="currentColor" strokeWidth="0.8" />
      ))}
      <path d={`M${f(x + 14)} ${f(top - 2)}V${f(top)}M${f(x + w - 60)} ${f(top - 2)}V${f(top)}`} stroke="currentColor" strokeWidth="1" />
      {[x + 28, x + w - 30].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy={base - 8} r="11" fill="url(#hv-hatch-d)" stroke="currentColor" strokeWidth="1.2" />
          <circle cx={cx} cy={base - 8} r="4.5" fill="var(--hv-ground)" stroke="currentColor" strokeWidth="0.9" />
        </g>
      ))}
    </g>
  );
}

/** Wooden poles with a crossarm, and the sagging lines between them. */
function Poles({ xs }: { xs: number[] }) {
  const top = GROUND - 190;
  return (
    <g>
      {xs.map((x) => (
        <g key={x}>
          <path d={`M${f(x)} ${f(GROUND + 6)}V${f(top)}`} stroke="currentColor" strokeWidth="2.6" />
          <path d={`M${f(x - 20)} ${f(top + 12)}H${f(x + 20)}M${f(x - 14)} ${f(top + 26)}H${f(x + 14)}`} stroke="currentColor" strokeWidth="1.6" />
          <rect x={x + 3} y={top + 40} width="10" height="16" rx="2" fill="url(#hv-hatch-d)" stroke="currentColor" strokeWidth="0.8" />
        </g>
      ))}
      {xs.slice(1).flatMap((x, i) => {
        const a = xs[i]!;
        return [-18, 18, -12, 12].map((dx, k) => {
          const y = top + (k < 2 ? 12 : 26);
          const x1 = a + dx, x2 = x + dx;
          return <path key={`${i}-${k}`} d={`M${f(x1)} ${f(y)}Q${f((x1 + x2) / 2)} ${f(y + 26)} ${f(x2)} ${f(y)}`} fill="none" stroke="currentColor" strokeWidth="0.7" />;
        });
      })}
    </g>
  );
}

/** The far hills: a scalloped tree line, stippled, with a second fainter ridge behind. */
function Hills() {
  const ridge = (base: number, amp: number, step: number, seed: number) => {
    const rand = rng(seed);
    let d = `M0 ${GROUND}`;
    let x = 0;
    d += `L0 ${f(base)}`;
    while (x < W) {
      const y = base - Math.sin((x / W) * Math.PI * 1.6 + seed) * amp - rand() * 6;
      const nx = x + step + rand() * step * 0.6;
      d += `Q${f((x + nx) / 2)} ${f(y - 9 - rand() * 6)} ${f(nx)} ${f(y)}`;
      x = nx;
    }
    return `${d}L${W} ${GROUND}Z`;
  };
  return (
    <g>
      <path d={ridge(250, 42, 16, 3)} fill="url(#hv-stipple)" stroke="currentColor" strokeWidth="0.8" opacity="0.5" />
      <path d={ridge(300, 30, 20, 7)} fill="var(--hv-ground)" stroke="currentColor" strokeWidth="0.9" />
      <path d={ridge(300, 30, 20, 7)} fill="url(#hv-leaf)" opacity="0.8" />
    </g>
  );
}

export function HvacScene() {
  return (
    <svg className="hv" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" aria-hidden>
      <Patterns />
      <Hills />
      {/* trees behind the houses */}
      {[70, 300, 520, 760, 1010, 1240, 1480].map((x, i) => (
        <Tree key={x} x={x} y={GROUND - 150 - (i % 2) * 18} r={44 + (i % 3) * 8} seed={i + 11} />
      ))}
      {[180, 640, 1120, 1390].map((x) => (
        <Pine key={x} x={x} base={GROUND - 40} h={150} />
      ))}
      <Poles xs={[40, 430, 820, 1210, 1600]} />
      <House x={110} w={150} floors={2} seed={1} />
      <House x={330} w={118} floors={1} seed={2} />
      <House x={520} w={146} floors={2} seed={3} condenser="left" />
      <Shop x={760} w={250} />
      <House x={1080} w={124} floors={1} seed={5} />
      <House x={1270} w={156} floors={2} seed={6} condenser="left" />
      <House x={1470} w={120} floors={1} seed={7} />
      {/* ground: lawn, sidewalk, road */}
      <rect x="0" y={GROUND} width={W} height="14" fill="url(#hv-stipple)" />
      <path d={`M0 ${GROUND}H${W}M0 ${GROUND + 14}H${W}M0 ${GROUND + 22}H${W}`} stroke="currentColor" strokeWidth="1" />
      <rect x="0" y={GROUND + 22} width={W} height={H - GROUND - 22} fill="url(#hv-road)" />
      {Array.from({ length: 16 }, (_, i) => (
        <path key={i} d={`M${i * 110 + 20} ${GROUND + 58}h46`} stroke="currentColor" strokeWidth="2.2" />
      ))}
      <Van x={600} base={GROUND + 52} />
    </svg>
  );
}
