"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { COLS_PER_WEEK, weekLabel, type Deadline, type DeadlineKind, type Tide } from "@/lib/tide";
import { FINALS_WEEK, WEEK_COUNT } from "@/lib/quarters";
import { tritonLines } from "@/lib/tritonLines";
import KingTriton, { KING_TRITON_SIZE, KING_TRITON_WATERLINE, type KingTritonHandle } from "./KingTriton";

// ── Geometry (SVG units) ──────────────────────────────────────────────────
const CELL = 10;
const PITCH = 12;
const WATER_ROWS = 10;                       // rows of water and deadline blocks
const WEEK_COLS = WEEK_COUNT * COLS_PER_WEEK;
const OPEN_COLS = 27;                        // open water past finals, where Triton lives
const COLS = WEEK_COLS + OPEN_COLS;
const OPEN_LEVEL = 4;                        // calm water level around Triton
const WIDTH = COLS * PITCH - (PITCH - CELL);
const HEIGHT = 400;
const WATER_TOP = HEIGHT - WATER_ROWS * PITCH;
const yOf = (row: number) => HEIGHT - CELL - row * PITCH;   // row 0 is the bottom

const T_SCALE = 0.84;
const T_WIDTH = KING_TRITON_SIZE.width * T_SCALE;
const T_X = WEEK_COLS * PITCH + (OPEN_COLS * PITCH - T_WIDTH) / 2 + 10;
const SURFACE_Y = yOf(OPEN_LEVEL - 1);                       // top of the water around Triton
const T_Y = SURFACE_Y - KING_TRITON_WATERLINE * T_SCALE;     // water at his knees

/** Little foam blocks around each leg (leg centres on the 380-wide drawing: 174 and 240). */
const SPLASH = [174, 240].flatMap((legX) => {
  const cx = T_X + legX * T_SCALE;
  // [dx, dy, size, colour]: a crown of spray, bigger and lighter toward the top.
  const spots: [number, number, number, string][] = [
    [-34, -8, 9, "#8EB1EA"], [-27, -22, 8, "#CFE0F7"], [-20, -11, 10, "#1F4FD1"], [-16, -30, 6, "#8EB1EA"],
    [-9, -18, 8, "#CFE0F7"], [0, -10, 9, "#8EB1EA"], [9, -20, 8, "#CFE0F7"], [16, -31, 6, "#8EB1EA"],
    [20, -11, 10, "#1F4FD1"], [27, -23, 8, "#CFE0F7"], [34, -8, 9, "#8EB1EA"], [-40, -2, 7, "#1F4FD1"],
    [40, -2, 7, "#1F4FD1"],
  ];

  return spots.map(([dx, dy, size, color]) => ({ x: cx + dx - size / 2, y: SURFACE_Y + dy - size / 2 + 4, size, color }));
});

const WEEK_BAND = "#E3EAF8";

const WATER = { surface: "#1F4FD1", deep: "#8EB1EA", shallow: "#CFE0F7" };

const BLOCK: Record<DeadlineKind, { fill: string; stroke?: string; opacity?: number; label: string }> = {
  exam: { fill: "#FFCD00", stroke: "#182B49", label: "Exam" },
  soon: { fill: "#F25C78", label: "Due in the next 3 days" },
  due:  { fill: "#182B49", label: "Due later" },
  past: { fill: "#182B49", opacity: 0.35, label: "Past" },
  done: { fill: "none", stroke: "#182B49", label: "Done" },
};

const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
const describe = (d: Deadline) =>
  `${d.courseCode}: ${d.title}, ${dayFmt.format(d.day)} (${BLOCK[d.kind].label.toLowerCase()})`;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Water heights for every column: the quarter, then calm open water easing in after finals. */
function allColumns(tide: Tide): number[] {
  const last = tide.columns[tide.columns.length - 1] ?? OPEN_LEVEL;
  const open = Array.from({ length: OPEN_COLS }, (_, i) => {
    const t = Math.min(i / 4, 1);
    const level = last * (1 - t) + OPEN_LEVEL * t;
    return i < 4 ? Math.round(level + Math.sin(i * 0.45) * 0.4) : OPEN_LEVEL;
  });
  return [...tide.columns, ...open];
}

export default function TideChart({
  tide,
  currentWeek,
  progress,
  quarterName,
  next,
}: {
  tide: Tide;
  currentWeek: number | null;     // null between quarters
  progress: number | null;        // 0–1 position of today, null between quarters
  quarterName: string;
  next?: { courseCode: string; title: string; when: string };
}) {
  const columns = useMemo(() => allColumns(tide), [tide]);
  const svgRef = useRef<SVGSVGElement>(null);
  const colRefs = useRef<(SVGGElement | null)[]>([]);
  const lastRipple = useRef({ col: -1, at: 0 });

  const lines = useMemo(() => tritonLines(next), [next]);
  const [line, setLine] = useState<number | null>(null);
  const said = useRef(-1);

  const speak = () => {
    said.current = (said.current + 1) % lines.length;
    setLine(said.current);
  };

  // He swings the trident once after rising, and again (with a hop) on hover or click.
  const triton = useRef<KingTritonHandle>(null);
  const splashRef = useRef<SVGGElement>(null);
  const greet = () => {
    triton.current?.shake();
    triton.current?.hop();
    if (!prefersReducedMotion())
      splashRef.current?.animate(
        [{ transform: "translateY(0)" }, { transform: "translateY(-10px)" }, { transform: "translateY(0)" }],
        { duration: 520, easing: "ease-out" },
      );
  };
  useEffect(() => {
    const t = setTimeout(() => triton.current?.shake(), 1800);
    return () => clearTimeout(t);
  }, []);

  // Deadline blocks, keyed by the column they sit on.
  const blocksByCol = useMemo(() => {
    const map = new Map<number, { d: Deadline; overflow: number; row: number }>();
    for (const w of tide.weeks) {
      const first = (w.week - 1) * COLS_PER_WEEK;
      const surface = Math.max(...columns.slice(first, first + COLS_PER_WEEK));
      const shown = w.deadlines.slice(0, COLS_PER_WEEK);
      const extra = w.deadlines.length - shown.length;
      shown.forEach((d, k) =>
        map.set(first + k, { d, row: surface, overflow: extra > 0 && k === COLS_PER_WEEK - 1 ? extra + 1 : 0 }),
      );
    }
    return map;
  }, [tide, columns]);

  /** A ripple spreading out from the column under the pointer. */
  const ripple = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || prefersReducedMotion()) return;
    const box = svg.getBoundingClientRect();
    const col = Math.floor((((clientX - box.left) / box.width) * WIDTH) / PITCH);
    const now = performance.now();
    if (now - lastRipple.current.at < 90) return;
    if (col === lastRipple.current.col && now - lastRipple.current.at < 400) return;
    lastRipple.current = { col, at: now };
    for (let d = 0; d <= 9; d++) {
      for (const c of d === 0 ? [col] : [col - d, col + d]) {
        const el = colRefs.current[c];
        if (!el) continue;
        const lift = 9 * Math.exp(-(d * d) / 14);
        el.animate(
          [{ transform: "translateY(0)" }, { transform: `translateY(${-lift}px)` }, { transform: "translateY(0)" }],
          { duration: 520, delay: d * 45, easing: "ease-in-out" },
        );
      }
    }
  };

  const total = tide.weeks.reduce((n, w) => n + w.deadlines.length, 0);
  const busiest = [...tide.weeks].sort((a, b) => b.deadlines.length - a.deadlines.length)[0];
  const summary =
    total === 0
      ? `${quarterName}: nothing due yet.`
      : `${quarterName}: ${total} deadlines. Busiest is ${weekLabel(busiest.week).toLowerCase()} with ${busiest.deadlines.length}.`;
  const weekWidth = WEEK_COLS * PITCH;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <figure className="w-full">
      {/* Narrow screens scroll the chart sideways rather than shrinking it past legibility. */}
      <div className="-mx-1 overflow-x-auto px-1 lg:overflow-visible">
        <div className="relative min-w-[40rem]">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="block h-auto w-full"
            role="img"
            aria-label={summary}
            onPointerMove={(e) => ripple(e.clientX)}
          >
            <defs>
              <clipPath id="above-water">
                <rect x={0} y={0} width={WIDTH} height={SURFACE_Y} />
              </clipPath>
            </defs>

            {/* Alternate weeks get a light band, so the 11 weeks read as columns (each is 4 pixel columns wide). */}
            {Array.from({ length: WEEK_COUNT }, (_, w) =>
              w % 2 === 0 ? (
                <rect key={`band-${w}`} x={w * COLS_PER_WEEK * PITCH - 1} y={WATER_TOP - 22}
                      width={COLS_PER_WEEK * PITCH} height={HEIGHT - WATER_TOP + 22} fill={WEEK_BAND} />
              ) : null,
            )}

            {/* Triton rises out of the open water. */}
            <g clipPath="url(#above-water)">
              <g className="triton-rise">
                <KingTriton ref={triton} x={T_X} y={T_Y} scale={T_SCALE} />
              </g>
            </g>

            {columns.map((h, x) => {
              const block = blocksByCol.get(x);
              const s = block ? BLOCK[block.d.kind] : null;
              const inset = s?.stroke && !block?.overflow ? 0.75 : 0;
              return (
                <g key={x} ref={(el) => { colRefs.current[x] = el; }}>
                  <g className="tide-col" style={{ animationDelay: `${x * 14}ms` }}>
                    {Array.from({ length: h }, (_, r) => (
                      <rect
                        key={r}
                        x={x * PITCH}
                        y={yOf(r)}
                        width={CELL}
                        height={CELL}
                        fill={r === h - 1 ? WATER.surface : r < h * 0.4 ? WATER.deep : WATER.shallow}
                      />
                    ))}
                  </g>
                  {block && s && (
                    <rect
                      className="tide-block"
                      style={{ animationDelay: `${900 + x * 14}ms` }}
                      x={x * PITCH + inset}
                      y={yOf(block.row) + inset}
                      width={CELL - inset * 2}
                      height={CELL - inset * 2}
                      fill={block.overflow ? "#182B49" : s.fill}
                      fillOpacity={block.overflow ? 1 : s.opacity ?? 1}
                      stroke={block.overflow ? undefined : s.stroke}
                      strokeWidth={1.5}
                    >
                      <title>{block.overflow ? `${block.overflow} more this week` : describe(block.d)}</title>
                    </rect>
                  )}
                </g>
              );
            })}

            {/* Splash where his legs meet the water. */}
            <g ref={splashRef} className="tide-block" style={{ animationDelay: "1400ms" }} aria-hidden="true">
              {SPLASH.map((b, i) => (
                <rect key={i} x={b.x} y={b.y} width={b.size} height={b.size} fill={b.color} />
              ))}
            </g>

            {progress !== null && (
              <line x1={progress * weekWidth} x2={progress * weekWidth} y1={WATER_TOP - 6} y2={HEIGHT}
                    stroke="#182B49" strokeWidth={1.5} />
            )}
          </svg>

          {progress !== null && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full text-sm font-bold text-[#182B49]"
              style={{ left: pct(progress * weekWidth, WIDTH), top: pct(WATER_TOP - 8, HEIGHT) }}
            >
              Today
            </div>
          )}

          {/* Triton: hover, focus or click for a line. */}
          <button
            type="button"
            className="absolute cursor-pointer rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]"
            style={{
              left: pct(T_X, WIDTH),
              top: pct(Math.max(T_Y, 0), HEIGHT),
              width: pct(T_WIDTH, WIDTH),
              height: pct(SURFACE_Y - Math.max(T_Y, 0), HEIGHT),
            }}
            aria-label="King Triton. Click for a tip or a fun fact."
            onPointerEnter={() => { speak(); greet(); }}
            onFocus={speak}
            onClick={() => { speak(); greet(); }}
            onPointerLeave={() => setLine(null)}
            onBlur={() => setLine(null)}
          />
          <p
            aria-live="polite"
            className={`pointer-events-none absolute left-[var(--sm-left)] top-[var(--sm-top)] w-64 border-2 border-[#182B49] bg-white px-3 py-2 text-sm font-bold leading-snug text-[#182B49] shadow-[4px_4px_0_#FFCD00] transition duration-150 lg:bottom-[var(--lg-bottom)] lg:left-[var(--lg-left)] lg:top-auto ${
              line === null ? "translate-y-1 opacity-0" : "translate-y-0 opacity-100"
            }`}
            style={{
              // Narrow screens: beside his head, inside the scroll area. Wide screens: above it.
              ["--sm-left" as string]: `calc(${pct(T_X + T_WIDTH * 0.25, WIDTH)} - 16rem)`,
              ["--sm-top" as string]: pct(Math.max(T_Y, 0) + 30, HEIGHT),
              ["--lg-left" as string]: pct(T_X + T_WIDTH * 0.05, WIDTH),
              ["--lg-bottom" as string]: `calc(${pct(HEIGHT - Math.max(T_Y, 0), HEIGHT)} + 0.75rem)`,
            }}
          >
            {line === null ? "" : lines[line]}
          </p>
        </div>

        {/* Week labels continue the bands below the chart */}
        <div
          className="grid min-w-[40rem] text-sm font-bold text-[#182B49]/60"
          style={{ gridTemplateColumns: `repeat(${WEEK_COUNT}, ${COLS_PER_WEEK * PITCH}fr) ${OPEN_COLS * PITCH}fr` }}
        >
          {tide.weeks.map((w, i) => (
            <span
              key={w.week}
              className={`py-1.5 text-center ${w.week === currentWeek ? "text-[#182B49]" : ""}`}
              style={{ background: i % 2 === 0 ? WEEK_BAND : undefined }}
            >
              {w.week === FINALS_WEEK ? "Finals" : `Wk ${w.week}`}
            </span>
          ))}
          <span />
        </div>
      </div>

      <figcaption className="mt-5">
        <p className="max-w-[70ch] text-base text-[#182B49]/80">
          Each column is one week of the quarter. The higher the tide, the more was due that week
          (exams count double), and each block on the surface is one of your deadlines.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#182B49]/75">
        {(["exam", "soon", "due", "past", "done"] as const).map((k) => {
          const s = BLOCK[k];
          return (
            <span key={k} className="inline-flex items-center gap-1.5">
              <svg width="14" height="14" viewBox="0 0 10 10" aria-hidden="true">
                <rect x={s.stroke ? 0.75 : 0} y={s.stroke ? 0.75 : 0}
                      width={s.stroke ? 8.5 : 10} height={s.stroke ? 8.5 : 10}
                      fill={s.fill} fillOpacity={s.opacity ?? 1} stroke={s.stroke} strokeWidth={1.5} />
              </svg>
              {s.label}
            </span>
          );
        })}
        </div>
      </figcaption>
    </figure>
  );
}
