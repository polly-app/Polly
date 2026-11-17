// The Map tab's keyboard handler, registered by the tab while it is mounted. The tablet's key
// handler owns every key while the tablet is open, so arrows and Enter reach the map through here.

import type { MapKeyAction } from "./mapKeys";

type NavAction = Extract<MapKeyAction, { kind: "move" | "go" }>;

let handler: ((action: NavAction) => void) | null = null;

export const mapNav = {
  /** Called by the Map tab on mount; returns the function that takes it away again. */
  attach(next: (action: NavAction) => void): () => void {
    handler = next;
    return () => {
      if (handler === next) handler = null;
    };
  },
  handle(action: NavAction): void {
    handler?.(action);
  },
};

/** The `data-nav` of an element: "row:col". Row 0 is the island, then one row per floor, top first. */
export function parseNav(value: string | null | undefined): { row: number; col: number } | null {
  const m = /^(\d+):(\d+)$/.exec(value ?? "");
  return m ? { row: Number(m[1]), col: Number(m[2]) } : null;
}

/**
 * Where the focus goes for a move. `rows` is each row's number of stops (rows with none are
 * skipped). Left and right stay inside the row; up and down go to the next row that has a stop,
 * keeping the column where it can. With no current stop, the move lands on `start`.
 */
export function moveFocus(
  current: { row: number; col: number } | null,
  move: { dx: number; dy: number },
  rows: readonly number[],
  start: { row: number; col: number },
): { row: number; col: number } | null {
  const has = (row: number) => row >= 0 && row < rows.length && rows[row] > 0;
  if (!current || !has(current.row)) {
    if (has(start.row)) return { row: start.row, col: Math.min(start.col, rows[start.row] - 1) };
    const first = rows.findIndex((n) => n > 0);
    return first < 0 ? null : { row: first, col: 0 };
  }
  if (move.dx !== 0) {
    const col = Math.min(Math.max(current.col + move.dx, 0), rows[current.row] - 1);
    return { row: current.row, col };
  }
  for (let row = current.row + move.dy; row >= 0 && row < rows.length; row += move.dy) {
    if (has(row)) return { row, col: Math.min(current.col, rows[row] - 1) };
  }
  return current;
}
