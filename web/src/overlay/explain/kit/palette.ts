import { brand } from "../../../shared/brand";

// The lesson kit's colours: Polly's palette, made strong enough to read on the paper-white stage
// (the brand's lime and yellow are for fills on ink; here they are deepened). No pink.

export const PALETTE: Record<string, string> = {
  purple: brand.purple,
  blue: "#2f6bff",
  sky: "#38a3f0",
  teal: "#0fa89a",
  green: "#16a34a",
  lime: "#7cc414",
  yellow: "#f2b300",
  orange: "#f2701c",
  red: "#e5484d",
  ink: brand.ink,
  grey: "#8a8799",
  white: "#ffffff",
};

/** The paper behind the drawing (also the snapshot's background). */
export const PAPER = "#fbfaff";

/** A palette name, or any CSS colour as given; purple when nothing usable came. */
export function colour(c: unknown): string {
  if (typeof c !== "string" || !c.trim()) return PALETTE.purple;
  return PALETTE[c.trim().toLowerCase()] ?? c.trim();
}
