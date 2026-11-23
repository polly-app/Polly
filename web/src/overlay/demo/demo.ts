// A scripted turn for a browser with no backend and no app: `overlay.html?demo`. It plays the same
// events the app and the Live socket send, so the real reducer and view are what you watch.
// `?demo&at=thinking` holds one moment instead (used for the screenshots).

import { initialNotch, reduceNotch, type NotchEvent, type NotchState } from "../notch/reducer";

export type DemoStep = { at: number; event: NotchEvent };

const level = (at: number, v: number): DemoStep => ({ at, event: { type: "companion.level", level: v } });

/** One turn: hold, ask, think (with steps), answer, close. Times in ms. */
export const DEMO_TURN: readonly DemoStep[] = [
  { at: 0, event: { type: "companion.ptt", action: "down" } },
  { at: 50, event: { type: "companion.live.state", state: "listening" } },
  level(200, 0.2),
  level(450, 0.55),
  level(700, 0.8),
  level(950, 0.4),
  level(1200, 0.7),
  level(1450, 0.3),
  { at: 1500, event: { type: "companion.live.transcript", role: "user", text: "What does the red light on my EQ mean?" } },
  { at: 1700, event: { type: "companion.ptt", action: "up" } },
  { at: 1800, event: { type: "companion.live.state", state: "thinking" } },
  { at: 2300, event: { type: "companion.live.step", text: "Looking at the window" } },
  { at: 3100, event: { type: "companion.live.step", text: "Reading the EQ section" } },
  { at: 3900, event: { type: "companion.live.state", state: "speaking" } },
  { at: 4000, event: { type: "companion.live.transcript", role: "voice", text: "The red light is the input clipping. " } },
  { at: 4900, event: { type: "companion.live.transcript", role: "voice", text: "Lower the gain knob until it stays dark." } },
  { at: 7600, event: { type: "companion.live.closed" } },
];

/** The moments the screenshots use: each is the events up to that point, applied at once. */
export const DEMO_MOMENTS: Record<string, number> = { listening: 1300, thinking: 3200, speaking: 5000, closed: 8000 };

export function stateAt(ms: number): NotchState {
  return DEMO_TURN.filter((s) => s.at <= ms).reduce((s, step) => reduceNotch(s, step.event), initialNotch);
}

/** Plays the turn through `dispatch`. `timers` is injectable for tests. Returns a cancel. */
export function playDemo(
  dispatch: (e: NotchEvent) => void,
  timers: { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void } = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  },
): () => void {
  const ids = DEMO_TURN.map((s) => timers.set(() => dispatch(s.event), s.at));
  return () => ids.forEach((id) => timers.clear(id));
}
