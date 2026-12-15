import PixelScene, { type SceneBit } from "@/components/brand/PixelScene";

/** Home: open water. A few bits in the empty parts of the page, clear of the text. */
const BITS: SceneBit[] = [
  { sprite: "gull",    at: { left: "50%", top: "3.25rem" }, cell: 5, opacity: 0.7 },
  { sprite: "sparkle", at: { left: "60%", top: "11rem" },   cell: 6 },
  { sprite: "star",    at: { left: "55%", top: "25rem" },   cell: 6, rotate: -14 },
  { sprite: "foam",    at: { left: "40%", top: "31.5rem" }, cell: 7 },
  { sprite: "sparkle", at: { left: "26%", top: "32.5rem" }, cell: 5, opacity: 0.8 },
  { sprite: "fish",    at: { left: "88%", top: "49rem" },   cell: 5, opacity: 0.85 },
  { sprite: "foam",    at: { left: "92%", top: "62rem" },   cell: 6 },
];

export default function HomeBackdrop() {
  return <PixelScene bits={BITS} showFrom="lg" />;
}
