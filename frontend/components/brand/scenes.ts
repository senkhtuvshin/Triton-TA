import type { SceneBit } from "./PixelScene";

/** Chat: outside King Triton's underwater castle. Bits sit in the side margins, above the input bar. */
export const CASTLE_SCENE: SceneBit[] = [
  { sprite: "castle",   at: { right: "3%", bottom: "8.5rem" }, cell: 8 },
  { sprite: "kelp",     at: { right: "19%", bottom: "8.5rem" }, cell: 7 },
  { sprite: "bubbles",  at: { right: "9%", bottom: "23rem" }, cell: 7 },
  { sprite: "fishGold", at: { right: "12%", top: "22%" }, cell: 6, flip: true },
  { sprite: "kelp",     at: { left: "3%", bottom: "8.5rem" }, cell: 8 },
  { sprite: "kelp",     at: { left: "8%", bottom: "8.5rem" }, cell: 6, flip: true },
  { sprite: "coral",    at: { left: "12%", bottom: "8.5rem" }, cell: 7 },
  { sprite: "fish",     at: { left: "6%", top: "28%" }, cell: 6 },
  { sprite: "bubbles",  at: { left: "13%", top: "16%" }, cell: 6, opacity: 0.8 },
];

/** Calendar: Sun God's shoreline, in the gap between the speech bubble and the buttons. */
export const SHORE_SCENE: SceneBit[] = [
  { sprite: "sun",   at: { left: "64%", top: "3.75rem" }, cell: 6 },
  { sprite: "cloud", at: { left: "56%", top: "6.5rem" }, cell: 6 },
  { sprite: "gull",  at: { left: "72%", top: "5.5rem" }, cell: 5, opacity: 0.75 },
  { sprite: "gull",  at: { left: "77%", top: "8rem" }, cell: 4, opacity: 0.6 },
];

/** Progress: Warren Bear's eucalyptus grove and boulders, in the bottom corners. */
export const GROVE_SCENE: SceneBit[] = [
  { sprite: "eucalyptus", at: { right: "4%", bottom: "1.5rem" }, cell: 10 },
  { sprite: "eucalyptus", at: { right: "10%", bottom: "1.5rem" }, cell: 7, flip: true },
  { sprite: "boulders",   at: { right: "14.5%", bottom: "1.5rem" }, cell: 8 },
  { sprite: "boulders",   at: { left: "3%", bottom: "1.5rem" }, cell: 9 },
  { sprite: "eucalyptus", at: { left: "8%", bottom: "1.5rem" }, cell: 6 },
  { sprite: "gull",       at: { right: "8%", top: "6rem" }, cell: 4, opacity: 0.6 },
];

/** Upload: Fallen Star's night sky, scattered down the side margins. */
export const NIGHT_SCENE: SceneBit[] = [
  { sprite: "moon",    at: { right: "7%", top: "6rem" }, cell: 8 },
  { sprite: "twinkle", at: { right: "13%", top: "13rem" }, cell: 5 },
  { sprite: "star",    at: { right: "5%", top: "22rem" }, cell: 6, rotate: 12 },
  { sprite: "twinkle", at: { right: "11%", top: "33rem" }, cell: 4, opacity: 0.8 },
  { sprite: "twinkle", at: { left: "6%", top: "9rem" }, cell: 5 },
  { sprite: "star",    at: { left: "10%", top: "19rem" }, cell: 5, rotate: -10 },
  { sprite: "twinkle", at: { left: "4%", top: "29rem" }, cell: 4, opacity: 0.8 },
  { sprite: "twinkle", at: { left: "12%", top: "38rem" }, cell: 5 },
];
