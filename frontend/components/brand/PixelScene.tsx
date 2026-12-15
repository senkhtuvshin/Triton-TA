/**
 * Small pixel drawings placed around the edges of a page to give each one a
 * UCSD/La Jolla scene: open water on Home, King Triton's castle on Chat, Sun
 * God's shoreline on Calendar, Warren Bear's eucalyptus grove on Progress and
 * Fallen Star's night sky on Upload.
 *
 * Purely decorative: no pointer events, hidden from screen readers, static,
 * and only shown on screens wide enough to have empty space for them.
 * Content drawn over a scene must be positioned (e.g. `relative`) to sit on top.
 */

// Each letter is a colour (see COLOURS); "." is empty.
export const SPRITES: Record<string, string[]> = {
  star: ["..G..", ".GGG.", "GGGGG", ".GGG.", ".G.G."],
  foam: ["b...", "..b.", "b.bb"],
  fish: ["..BB..B", ".BBBBBB", "BwBBBB.", ".BBBBBB", "..BB..B"],
  fishGold: ["G..GG..", "GGGGGG.", ".GGGGwG", "GGGGGG.", "G..GG.."],
  gull: ["N.....N", ".N...N.", "..NNN.."],
  sparkle: [".c.", "ccc", ".c."],
  twinkle: [".G.", "GGG", ".G."],
  bubbles: ["..b", "...", ".b.", "...", "b.."],
  castle: [
    ".........GG.........",
    ".........N..........",
    ".......N.N.N........",
    ".......NNNNNN.......",
    "N.N.N..NNsSNN..N.N.N",
    "NNNNN..NNssNN..NNNNN",
    "NNsNN..NNNNNN..NNsNN",
    "NNNNNNNNNNNNNNNNNNNN",
    "NNNNNNNNNNNNNNNNNNNN",
    "NNsNNNNNNNNNNNNNNsNN",
    "NNNNNNNNGGGGNNNNNNNN",
    "NNNNNNNGnnnnGNNNNNNN",
    "NNNNNNNGnnnnGNNNNNNN",
    "NNNNNNNGnnnnGNNNNNNN",
    "yyyyyyyyyyyyyyyyyyyy",
    ".yyyyyyyyyyyyyyyyyy.",
  ],
  kelp: [
    "..k..", ".kk..", ".k...", ".kK..", "..kk.", "...k.", "..Kk.", ".kk..",
    ".k...", ".kK..", "..kk.", "...k.", "..Kk.", ".kk..", ".k...", ".kk..",
  ],
  coral: ["c..p..c", "c.pp.cc", "cc.p.c.", ".cc.cc.", "..ccc..", "...c..."],
  sun: [
    "....g....", ".g.....g.", "...GGG...", "..GGGGG..", "g.GGGGG.g",
    "..GGGGG..", "...GGG...", ".g.....g.", "....g....",
  ],
  cloud: ["..bbb...", ".bbbbbb.", "bbbbbbbb"],
  eucalyptus: [
    "..eE...", ".eEee..", "eEeeEe.", ".eeEeee", "..eEe..", "...t...", ".eEt...",
    "eEet...", "...tEe.", "...teEe", "...t...", "...t...", "...t...", "..ttt..",
  ],
  boulders: ["..rr....", ".rRrr.rr", "rRrrrrRr", "RRRRRRRR"],
  moon: ["..GG..", ".GG...", "GG....", "GG....", ".GG...", "..GG.."],
};

const COLOURS: Record<string, string> = {
  G: "#FFCD00", g: "#C69214",
  b: "#8EB1EA", B: "#1F4FD1",
  w: "#FFFFFF",
  N: "#2C4470", n: "#182B49",
  s: "#FFCD00", S: "#FFE680",
  c: "#F25C78", p: "#F9A8D4",
  k: "#2BB3A3", K: "#1E8C7E",
  e: "#7EC8B8", E: "#2BB3A3", t: "#C9B8A3",
  r: "#A7AFBD", R: "#8D96A6",
  y: "#E9D9A6",
};

export interface SceneBit {
  sprite: keyof typeof SPRITES;
  /** CSS offsets, e.g. { left: "4%", bottom: "8rem" } */
  at: { left?: string; right?: string; top?: string; bottom?: string };
  /** Pixel size of one block. */
  cell: number;
  rotate?: number;
  opacity?: number;
  flip?: boolean;
}

export default function PixelScene({ bits, showFrom = "xl" }: { bits: SceneBit[]; showFrom?: "lg" | "xl" }) {
  return (
    <div
      className={`pointer-events-none absolute inset-0 hidden overflow-hidden ${showFrom === "lg" ? "lg:block" : "xl:block"}`}
      aria-hidden="true"
    >
      {bits.map((b, i) => {
        const rows = SPRITES[b.sprite];
        const transforms = [b.rotate ? `rotate(${b.rotate}deg)` : "", b.flip ? "scaleX(-1)" : ""].join(" ").trim();
        return (
          <svg
            key={i}
            className="absolute"
            style={{ ...b.at, opacity: b.opacity ?? 1, transform: transforms || undefined }}
            width={rows[0].length * b.cell}
            height={rows.length * b.cell}
            viewBox={`0 0 ${rows[0].length} ${rows.length}`}
            shapeRendering="crispEdges"
          >
            {rows.flatMap((row, y) =>
              [...row].map((c, x) => (COLOURS[c] ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={COLOURS[c]} /> : null)),
            )}
          </svg>
        );
      })}
    </div>
  );
}
