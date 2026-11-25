// The bowling lane in its own frame (spec game-room-server): x across the lane (0 on its centre
// line, + to the bowler's right), y down the lane from the foul line (metres). Pure numbers, read
// by the shared roll and by the Game Room floor (interior/gameRoom.ts), which places the frame.
//
// Regulation throughout: 60 ft (18.29 m) from the foul line to the head pin, the width, gutters,
// pins and ball, and a 15 ft approach (the Game Room is on the HQ's widest plate, Plate_0).

export const LANE = {
  /** Foul line to the head pin's centre (60 ft). */
  length: 18.29,
  /** Lane surface between the gutters. */
  width: 1.05,
  /** Each gutter's width. */
  gutter: 0.24,
  /** The approach in front of the foul line (15 ft). */
  approach: 4.57,
  /** Centre to centre between neighbouring pins (12 in). */
  pinSpacing: 0.3048,
  pinHeight: 0.38,
  /** At the pin's widest point (belly, 4.77 in across). */
  pinRadius: 0.0605,
  /** An 8.5 in ball. */
  ballRadius: 0.109,
} as const;

/** Row spacing of the pin triangle: spacing times sqrt(3)/2. */
const ROW = LANE.pinSpacing * 0.8660254037844386;
const H = LANE.pinSpacing / 2;

/**
 * The ten pin spots, [x, y] in the lane frame, numbered as bowlers do: 1 the head pin, 2 and 3
 * behind it (2 on the left), 4 to 6, then 7 to 10 in the back row (7 on the left).
 */
export const PIN_SPOTS: readonly (readonly [number, number])[] = [
  [0, LANE.length],
  [-H, LANE.length + ROW],
  [H, LANE.length + ROW],
  [-2 * H, LANE.length + 2 * ROW],
  [0, LANE.length + 2 * ROW],
  [2 * H, LANE.length + 2 * ROW],
  [-3 * H, LANE.length + 3 * ROW],
  [-H, LANE.length + 3 * ROW],
  [H, LANE.length + 3 * ROW],
  [3 * H, LANE.length + 3 * ROW],
];

/** All ten pins standing, as a 10-bit mask (bit i is pin i + 1). */
export const FULL_RACK = 0x3ff;
