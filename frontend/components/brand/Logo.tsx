/**
 * Triton TA logo: a gold pixel trident rising out of a pixel wave on a navy
 * block (the same blocks as the home page tide), next to the wordmark with
 * "TA" as a tilted gold tag. Hovering the logo makes the trident bob.
 */

// 16 × 16 mark. G gold, g dark gold, B royal blue, b light blue, . navy background.
export const LOGO_MARK = [
  "................",
  "...g...gg...g...",
  "...GG..GG..GG...",
  "...GG..GG..GG...",
  "...GG..GG..GG...",
  "...GGGGGGGGGG...",
  "....gGGGGGGg....",
  ".......GG.......",
  ".......GG.......",
  ".......GG.......",
  ".......GG.......",
  "..b....GG....b..",
  ".bBb..bGGb..bBb.",
  "BBBBBBBBBBBBBBBB",
  "BBbBBBBBbBBBBBbB",
  "BBBBBBBBBBBBBBBB",
];

const COLOURS: Record<string, string> = {
  G: "#FFCD00",
  g: "#C69214",
  B: "#1F4FD1",
  b: "#8EB1EA",
};

/** Rows 0–12 hold the trident, which bobs on hover; the wave below stays put. */
const TRIDENT_ROWS = 12;

export function LogoMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={className} aria-hidden="true" shapeRendering="crispEdges">
      <rect width="16" height="16" fill="#182B49" />
      <g className="logo-trident">
        {LOGO_MARK.slice(0, TRIDENT_ROWS).flatMap((row, y) =>
          [...row].map((c, x) => (COLOURS[c] ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={COLOURS[c]} /> : null)),
        )}
      </g>
      {LOGO_MARK.slice(TRIDENT_ROWS).flatMap((row, i) =>
        [...row].map((c, x) =>
          COLOURS[c] ? <rect key={`w${x}-${i}`} x={x} y={TRIDENT_ROWS + i} width="1" height="1" fill={COLOURS[c]} /> : null,
        ),
      )}
    </svg>
  );
}

/** Mark plus wordmark. `tone` picks text colours for light or navy backgrounds. */
export default function Logo({ size = 32, tone = "light" }: { size?: number; tone?: "light" | "dark" }) {
  return (
    <span className="group/logo inline-flex items-center gap-2.5" aria-label="Triton TA">
      <LogoMark size={size} className="shrink-0 outline outline-2 outline-[#182B49]" />
      <span
        aria-hidden="true"
        className={`flex items-center gap-1.5 font-bold leading-none ${tone === "light" ? "text-[#182B49]" : "text-white"}`}
        style={{ fontFamily: "var(--font-display)", fontSize: size * 0.55 }}
      >
        Triton
        <span
          className="inline-block -rotate-6 bg-[#FFCD00] px-1.5 py-1 text-[#182B49] transition-transform duration-200 group-hover/logo:rotate-3"
          style={{ fontSize: "0.8em" }}
        >
          TA
        </span>
      </span>
    </span>
  );
}
