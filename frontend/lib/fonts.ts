import { Atkinson_Hyperlegible, Unbounded } from "next/font/google";

/** Display face: headlines and big numbers. */
export const display = Unbounded({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-display",
  display: "swap",
});

/** Reading face: everything else. Designed for legibility, which suits study material. */
export const reading = Atkinson_Hyperlegible({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-reading",
  display: "swap",
});
