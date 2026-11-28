// What the notch shows of the Live conversation: a few caption lines and one error line.
// Pure: events from `/companion/live` in, a new state out.

export type LiveEvent =
  | { type: "companion.live.state"; state: "listening" | "thinking" | "speaking" | "working" | "idle" }
  | { type: "companion.live.transcript"; role: "user" | "voice"; text: string }
  | { type: "companion.live.step"; text: string }
  | { type: "companion.live.interrupted" }
  | { type: "companion.live.closed" }
  | { type: "companion.live.error"; code: string; message: string };

export type CaptionLine = { role: "user" | "polly" | "step"; text: string };

export type Captions = {
  lines: CaptionLine[];
  /** One plain line when the talk layer failed (no key, no network). Empty when all is well. */
  error: string;
  /** False once the session is closed (idle, error); the notch folds. */
  open: boolean;
};

export const MAX_LINES = 4;

export const emptyCaptions: Captions = { lines: [], error: "", open: false };

function push(lines: CaptionLine[], role: CaptionLine["role"], text: string, merge: boolean) {
  const last = lines[lines.length - 1];
  // Speech arrives in fragments: the same speaker's next fragment joins the line.
  if (merge && last && last.role === role) {
    return [...lines.slice(0, -1), { role, text: last.text + text }];
  }
  return [...lines, { role, text }].slice(-MAX_LINES);
}

export function reduceCaptions(state: Captions, event: LiveEvent): Captions {
  switch (event.type) {
    case "companion.live.state":
      // A new turn starts clean; the previous question and answer are not carried over.
      return event.state === "listening" && !state.open ? { lines: [], error: "", open: true } : { ...state, open: true };
    case "companion.live.transcript":
      return { ...state, open: true, error: "", lines: push(state.lines, event.role === "user" ? "user" : "polly", event.text, true) };
    case "companion.live.step":
      return { ...state, lines: push(state.lines, "step", event.text, false) };
    case "companion.live.interrupted":
      return state;
    case "companion.live.closed":
      return { ...state, open: false };
    case "companion.live.error":
      return { lines: [], error: event.message, open: false };
  }
}
