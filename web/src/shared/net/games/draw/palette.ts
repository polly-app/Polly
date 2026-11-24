// The draw & guess pens, shared by every painter (the pad, the office panel, the room's screen).
// Stroke colour `c` indexes `DRAW_COLOURS`; -1 is the eraser. Widths are in the 0..1000 canvas.

export const DRAW_COLOURS: readonly string[] = ["#17151f", "#dc2626", "#ea8a1a", "#16a34a", "#2563eb", "#7c3aed"];
export const DRAW_COLOUR_NAMES: readonly string[] = ["Black", "Red", "Orange", "Green", "Blue", "Violet"];
export const DRAW_WIDTHS: readonly [number, number] = [8, 24];
export const ERASER_WIDTH = 40;
export const DRAW_PAPER = "#ffffff";
