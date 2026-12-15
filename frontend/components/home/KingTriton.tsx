"use client";
import { forwardRef, useImperativeHandle, useRef } from "react";

/**
 * King Triton, redrawn as flat vector art from the student's own class
 * drawing (only a screenshot survived). Drawn on a 380 × 500 canvas.
 *
 * Two parts move: the raised arm with the trident swings from the shoulder,
 * and the whole figure can hop. Both use the Web Animations API, so they can
 * be triggered from outside (hover, click, after he rises) without re-rendering.
 */
export const KING_TRITON_SIZE = { width: 380, height: 500 };
/** Where the water should meet him: just above the knees. */
export const KING_TRITON_WATERLINE = 380;

const C = {
  navy: "#283077",
  navyLight: "#3B4A9C",
  navyDark: "#1D2360",
  skirtUnder: "#4E7DB5",
  gold: "#F3C969",
  goldDark: "#D6A443",
  goldLight: "#FBE3A6",
  skin: "#ECCDA5",
  skinShade: "#D8B185",
  skinDeep: "#C49A6C",
  blush: "#E8A98A",
  hair: "#E8E8EC",
  hairShade: "#BFC1CA",
  ink: "#2A2733",
  lip: "#6B4636",
  shaft: "#222228",
};

/** The head is drawn a little larger than life, scaled about the neck. */
const HEAD = "translate(196 186) scale(1.16) translate(-196 -186)";

export interface KingTritonHandle {
  /** Swing the trident a few times. */
  shake: () => void;
  /** A small hop. */
  hop: () => void;
}

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const line = (color: string, width: number, extra: React.SVGProps<SVGPathElement> = {}) => ({
  stroke: color, strokeWidth: width, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, ...extra,
});

/**
 * One lock of hair as a closed path: it starts `width` wide at (x, y), flows
 * `length` along `angle` (degrees, 90 = straight down) in a gentle S-curve of
 * `sway`, and tapers to a soft point. Smooth sides, no bumps.
 */
function lock(x: number, y: number, length: number, width: number, sway: number, angle = 90, waves = 1.2): string {
  const a = (angle * Math.PI) / 180;
  const dir = [Math.cos(a), Math.sin(a)];
  const normal = [-dir[1], dir[0]];
  const left: string[] = [];
  const right: string[] = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const off = Math.sin(t * Math.PI * 2 * waves) * sway * t;     // the wave grows toward the tip
    const cx = x + dir[0] * length * t + normal[0] * off;
    const cy = y + dir[1] * length * t + normal[1] * off;
    const half = (width / 2) * Math.pow(1 - t, 0.75);
    left.push(`${(cx + normal[0] * half).toFixed(1)} ${(cy + normal[1] * half).toFixed(1)}`);
    right.unshift(`${(cx - normal[0] * half).toFixed(1)} ${(cy - normal[1] * half).toFixed(1)}`);
  }
  return `M${left.join(" L")} L${right.join(" L")} Z`;
}

/** A single wavy strand line following the same kind of curve. */
function strand(x: number, y: number, length: number, sway: number, angle = 90, waves = 1.2): string {
  const a = (angle * Math.PI) / 180;
  const dir = [Math.cos(a), Math.sin(a)];
  const normal = [-dir[1], dir[0]];
  const pts: string[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const off = Math.sin(t * Math.PI * 2 * waves) * sway * t;
    pts.push(`${(x + dir[0] * length * t + normal[0] * off).toFixed(1)} ${(y + dir[1] * length * t + normal[1] * off).toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
}

// Long flowing hair on his right (viewer's left), shorter on the other side.
// [x, y, length, width, sway, angle, colour]
const HAIR_LOCKS: [number, number, number, number, number, number, "hair" | "hairShade"][] = [
  [172, 124, 130, 32, 13, 118, "hairShade"],
  [168, 128, 118, 28, 12, 108, "hair"],
  [178, 126, 104, 24, 11, 126, "hair"],
  [164, 140, 96, 22, 10, 100, "hair"],
  [224, 124, 74, 22, 9, 70, "hairShade"],
  [230, 130, 64, 18, 8, 80, "hair"],
];

// Beard: a smooth base, then locks hanging from it that end in soft points.
const BEARD_LOCKS: [number, number, number, number, number, number][] = [
  [178, 182, 52, 22, 5, 96],
  [196, 186, 74, 30, 6, 90],
  [214, 182, 56, 22, 5, 84],
];

interface KingTritonProps {
  x?: number;
  y?: number;
  scale?: number;
  /** Head and shoulders only, as an avatar `size` pixels square (no trident arm). */
  bust?: boolean;
  size?: number;
}

const KingTriton = forwardRef<KingTritonHandle, KingTritonProps>(
  function KingTriton({ x = 0, y = 0, scale = 1, bust = false, size = 40 }, ref) {
    const armRef = useRef<SVGGElement>(null);
    const bodyRef = useRef<SVGGElement>(null);

    useImperativeHandle(ref, () => ({
      shake() {
        if (reduced()) return;
        armRef.current?.animate(
          [
            { transform: "rotate(0deg)" },
            { transform: "rotate(-9deg)" },
            { transform: "rotate(6deg)" },
            { transform: "rotate(-7deg)" },
            { transform: "rotate(4deg)" },
            { transform: "rotate(0deg)" },
          ],
          { duration: 1000, easing: "ease-in-out" },
        );
      },
      hop() {
        if (reduced()) return;
        bodyRef.current?.animate(
          [
            { transform: "translateY(0)" },
            { transform: "translateY(-14px)" },
            { transform: "translateY(0)" },
            { transform: "translateY(-4px)" },
            { transform: "translateY(0)" },
          ],
          { duration: 600, easing: "ease-out" },
        );
      },
    }));

    return (
      <svg
        {...(bust
          ? { width: size, height: size, viewBox: "134 68 124 124" }
          : {
              x, y,
              width: KING_TRITON_SIZE.width * scale,
              height: KING_TRITON_SIZE.height * scale,
              viewBox: `0 0 ${KING_TRITON_SIZE.width} ${KING_TRITON_SIZE.height}`,
              overflow: "visible",
            })}
        aria-hidden="true"
      >
        <g ref={bodyRef}>
          {/* ── Hair behind the head: long waves down past his shoulder ── */}
          <g transform={HEAD}>
            {/* rounded scalp under the crown, so every lock starts from hair, not from a flat edge */}
            <ellipse cx="197" cy="132" rx="38" ry="22" fill={C.hair} />
            {HAIR_LOCKS.map(([lx, ly, len, w, sway, ang, col], i) => (
              <path key={i} d={lock(lx, ly, len, w, sway, ang, 1.5)} fill={C[col]} />
            ))}
            {HAIR_LOCKS.filter(([, , , , , , col]) => col === "hair").map(([lx, ly, len, , sway, ang], i) => (
              <path key={i} d={strand(lx + 2, ly + 10, len * 0.8, sway, ang, 1.5)} {...line(C.hairShade, 1.6)} />
            ))}
          </g>

          {/* ── Legs and sandals (mostly under water) ───────────────── */}
          <path d="M156 340 L192 340 L186 448 L152 448 Z" fill={C.skin} />
          <path d="M222 340 L258 340 L268 448 L234 448 Z" fill={C.skin} />
          <path d="M162 352 Q170 380 166 420" {...line(C.skinShade, 3)} />
          <path d="M252 352 Q246 380 252 420" {...line(C.skinShade, 3)} />
          {[400, 414, 428, 442].map((yy, i) => (
            <g key={yy} stroke={C.gold} strokeWidth="4" strokeLinecap="round">
              <line x1={151 + i} y1={yy} x2={188 - i} y2={yy - 10} />
              <line x1={233 + i * 0.5} y1={yy - 10} x2={267 - i * 0.5} y2={yy} />
            </g>
          ))}
          <path d="M98 472 Q96 452 126 449 L158 446 Q168 460 160 474 Z" fill={C.skin} />
          <path d="M96 474 L162 474 L162 480 L98 480 Z" fill={C.gold} />
          <path d="M238 446 L276 448 Q314 452 320 472 L246 474 Q236 460 238 446 Z" fill={C.skin} />
          <path d="M244 474 L322 474 L320 480 L246 480 Z" fill={C.gold} />

          {/* ── Tunic skirt with pleats ─────────────────────────────── */}
          <path d="M148 326 L262 326 L272 362 L140 362 Z" fill={C.skirtUnder} />
          <path d="M154 280 L256 280 L268 350 L144 350 Z" fill={C.navy} />
          {[[172, 166], [192, 189], [214, 216], [236, 242]].map(([a, b]) => (
            <g key={a}>
              <line x1={a} y1={290} x2={b} y2={348} stroke={C.navyLight} strokeWidth="4" />
              <line x1={a + 4} y1={290} x2={b + 4} y2={348} stroke={C.navyDark} strokeWidth="2" opacity="0.6" />
            </g>
          ))}

          {/* ── Torso: bare chest and shoulder on one side, tunic over the other ── */}
          <path d="M152 206 Q204 186 252 204 L258 272 L152 272 Z" fill={C.skin} />
          <path d="M168 230 Q184 242 200 236" {...line(C.skinShade, 3)} />
          <path d="M176 246 Q182 256 178 266" {...line(C.skinShade, 2.5)} />
          <path d="M170 238 Q208 214 234 200 L254 206 L258 272 L152 272 L158 248 Z" fill={C.navy} />
          <path d="M170 238 Q208 214 234 200" {...line(C.gold, 4)} />
          <path d="M214 232 Q222 250 218 268 M236 222 Q244 244 240 268" {...line(C.navyDark, 2.5, { opacity: 0.7 })} />
          <rect x="150" y="266" width="110" height="18" fill={C.gold} />
          <rect x="150" y="266" width="110" height="4" fill={C.goldLight} />
          <rect x="150" y="280" width="110" height="4" fill={C.goldDark} />
          <rect x="196" y="263" width="16" height="24" rx="3" fill={C.goldDark} />
          <rect x="199" y="266" width="10" height="18" rx="2" fill={C.gold} />

          {/* ── His right arm: out from the body, flexed, fist up ──── */}
          <circle cx="162" cy="214" r="19" fill={C.skin} />
          <path d="M150 204 Q144 214 148 226" {...line(C.skinShade, 2.5)} />
          <path d="M150 206 Q134 222 130 248 Q128 266 140 274 Q154 274 158 260 Q166 238 176 222 Z" fill={C.skin} />
          <path d="M138 232 Q132 248 138 264" {...line(C.skinShade, 2.5)} />
          <path d="M150 224 Q160 236 156 252" {...line(C.skinDeep, 2, { opacity: 0.6 })} />
          {/* forearm up to the fist */}
          <path d="M134 274 Q124 268 124 258 L112 230 Q114 220 126 222 L148 254 Q152 268 144 276 Z" fill={C.skin} />
          <path d="M126 256 L116 234" {...line(C.skinShade, 2.5)} />
          <rect x="120" y="234" width="16" height="24" rx="2" fill={C.gold} transform="rotate(-28 128 246)" />
          <circle cx="126" cy="242" r="2" fill={C.goldDark} />
          <circle cx="130" cy="250" r="2" fill={C.goldDark} />
          {/* fist */}
          <rect x="100" y="198" width="32" height="30" rx="10" fill={C.skin} />
          <path d="M104 206 L126 206 M103 213 L127 213 M104 220 L125 220" {...line(C.skinShade, 2.5)} />
          <path d="M126 204 Q134 210 128 222" {...line(C.skinDeep, 2.5)} />

          {/* ── Head ───────────────────────────────────────────────── */}
          <g transform={HEAD}>
            <rect x="184" y="180" width="30" height="28" fill={C.skinShade} />
            <ellipse cx="196" cy="150" rx="31" ry="35" fill={C.skin} />
            {/* ear */}
            <ellipse cx="166" cy="153" rx="6" ry="8" fill={C.skin} />
            <path d="M166 148 Q162 153 166 158" {...line(C.skinDeep, 1.8)} />
            {/* cheeks, smile lines, nose */}
            <ellipse cx="178" cy="163" rx="7" ry="4" fill={C.blush} opacity="0.45" />
            <ellipse cx="215" cy="163" rx="7" ry="4" fill={C.blush} opacity="0.45" />
            <path d="M183 158 Q178 167 182 176" {...line(C.skinShade, 2)} />
            <path d="M211 158 Q216 167 212 176" {...line(C.skinShade, 2)} />
            <path d="M197 144 Q192 156 193 162 Q197 167 204 162" {...line(C.skinDeep, 2.5)} />
            <path d="M196 132 L197 140" {...line(C.skinShade, 2)} />

            {/* eyes: white, dark iris, a glint; heavy lids for the smirk */}
            <path d="M174 148 Q183 140 192 148 Q183 152 174 148 Z" fill="#FFFFFF" />
            <path d="M201 148 Q210 140 219 148 Q210 152 201 148 Z" fill="#FFFFFF" />
            <circle cx="185" cy="147" r="3.4" fill={C.ink} />
            <circle cx="211" cy="147" r="3.4" fill={C.ink} />
            <circle cx="186.2" cy="145.8" r="1.1" fill="#FFFFFF" />
            <circle cx="212.2" cy="145.8" r="1.1" fill="#FFFFFF" />
            <path d="M173 147 Q183 139 193 146" {...line(C.ink, 2.4)} />
            <path d="M200 146 Q210 139 220 147" {...line(C.ink, 2.4)} />
            <path d="M176 151 Q183 153 190 151 M203 151 Q210 153 217 151" {...line(C.skinShade, 1.5)} />

            {/* bushy, wavy brows */}
            <path d="M168 141 Q172 132 180 135 Q186 130 192 136 Q194 140 190 140 Q184 137 178 141 Q172 145 168 141 Z" fill={C.hair} />
            <path d="M200 140 Q202 132 210 134 Q218 128 226 136 Q224 141 218 139 Q212 137 206 141 Q201 143 200 140 Z" fill={C.hair} />

            {/* flowing beard: smooth base, locks that end in soft points */}
            <path
              d="M164 156 Q158 186 176 206 Q188 220 204 224 Q220 220 230 204 Q238 184 231 156
                 Q223 176 214 180 Q198 186 182 180 Q172 174 164 156 Z"
              fill={C.hair}
            />
            {BEARD_LOCKS.map(([lx, ly, len, w, sway, ang], i) => (
              <path key={i} d={lock(lx, ly, len, w, sway, ang, 1)} fill={C.hair} />
            ))}
            {[[180, 186, 44, 4, 96], [190, 190, 56, 5, 90], [202, 190, 62, 5, 90], [214, 186, 46, 4, 84]].map(
              ([lx, ly, len, sway, ang], i) => (
                <path key={i} d={strand(lx, ly, len, sway, ang, 1)} {...line(C.hairShade, 1.8)} />
              ),
            )}
            <rect x="197" y="238" width="13" height="9" rx="2" fill={C.gold} />
            <rect x="197" y="238" width="13" height="3" rx="1" fill={C.goldLight} />

            {/* curled mustache and the grin */}
            <path
              d="M197 163 Q186 159 178 166 Q172 172 165 167 Q168 177 180 175 Q190 173 197 168
                 Q204 173 214 175 Q226 177 229 167 Q222 172 216 166 Q208 159 197 163 Z"
              fill={C.hair}
            />
            <path d="M181 169 Q189 166 196 167 M199 167 Q206 166 213 169" {...line(C.hairShade, 1.5)} />
            <path d="M181 173 Q198 194 215 173 Q198 181 181 173 Z" fill="#FFFFFF" stroke={C.lip} strokeWidth="2" strokeLinejoin="round" />
            <path d="M189 177 L189 184 M197 178 L197 186 M205 177 L205 184" {...line("#D9D4CF", 1)} />

            {/* crown */}
            <path d="M165 131 L167 101 L178 116 L187 92 L196 113 L205 91 L212 113 L224 100 L227 131 Z" fill={C.gold} />
            <path d="M167 101 L178 116 L187 92 L190 100 L180 120 Z" fill={C.goldLight} opacity="0.6" />
            <rect x="164" y="122" width="64" height="11" fill={C.goldDark} />
            <circle cx="196" cy="127.5" r="3.5" fill={C.navy} />
            <circle cx="180" cy="127.5" r="2" fill={C.goldLight} />
            <circle cx="212" cy="127.5" r="2" fill={C.goldLight} />
          </g>
        </g>

        {/* ── Raised arm with the trident: swings from the shoulder ── */}
        {!bust && <g ref={armRef} style={{ transformBox: "view-box", transformOrigin: "242px 208px" }}>
          {/* trident */}
          <line x1="104" y1="62" x2="352" y2="77" stroke={C.shaft} strokeWidth="7" strokeLinecap="round" />
          <line x1="120" y1="61" x2="350" y2="74.5" stroke="#4A4A55" strokeWidth="2" strokeLinecap="round" />
          <path
            d="M112 50 L112 72 L98 74 Q76 100 46 106 L58 93 Q78 84 86 70 L40 68 L20 61 L40 54 L86 52 Q78 38 58 28 L46 15 Q76 22 98 48 Z"
            fill={C.navy}
          />
          <path d="M52 22 Q70 30 82 46 L76 46 Q66 34 52 22 Z" fill={C.gold} />
          <path d="M52 100 Q70 92 82 76 L76 76 Q66 88 52 100 Z" fill={C.gold} />
          <path d="M36 61 L84 58 L84 63 Z" fill={C.gold} />
          <rect x="108" y="54" width="8" height="16" fill={C.gold} />
          {/* shoulder, upper arm, forearm */}
          <circle cx="244" cy="206" r="19" fill={C.skin} />
          <path d="M244 210 Q250 160 232 122" stroke={C.skin} strokeWidth="32" strokeLinecap="round" fill="none" />
          <path d="M256 192 Q262 160 250 132" {...line(C.skinShade, 3)} />
          <path d="M232 188 Q236 160 226 138" {...line(C.skinShade, 2.5, { opacity: 0.7 })} />
          <path d="M252 212 Q262 202 258 190" {...line(C.skinShade, 2.5)} />
          <path d="M232 124 L202 80" stroke={C.skin} strokeWidth="26" strokeLinecap="round" />
          <path d="M238 118 L214 84" {...line(C.skinShade, 2.5)} />
          <rect x="198" y="84" width="30" height="16" rx="2" fill={C.gold} transform="rotate(52 213 92)" />
          <circle cx="208" cy="88" r="2.2" fill={C.goldDark} />
          <circle cx="216" cy="96" r="2.2" fill={C.goldDark} />
          {/* fist around the shaft */}
          <rect x="180" y="50" width="33" height="34" rx="10" fill={C.skin} />
          <path d="M187 57 L187 80 M195 55 L195 82 M203 56 L203 81" {...line(C.skinShade, 2.5)} />
          <path d="M210 58 Q216 66 210 76" {...line(C.skinDeep, 2.5)} />
        </g>}
      </svg>
    );
  },
);

export default KingTriton;
