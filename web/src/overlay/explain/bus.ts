// Explainer messages from the backend arrive on the Live socket (`companion.explain.*`), which
// `live/register.ts` owns. It hands them here; `explain/register.ts` listens. Nothing else.

export type ExplainMessage = { type: string; [key: string]: unknown };

const listeners = new Set<(m: ExplainMessage) => void>();

export const onExplainMessage = (l: (m: ExplainMessage) => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Passes a Live event on when it is an explainer message. Returns true when it was one. Polly's
 * words and an interruption are passed on too (the lesson follows her voice) but go on to the notch. */
export function emitExplainMessage(e: { type: string }): boolean {
  if (e.type === "companion.live.narrated" || e.type === "companion.live.hushed") {
    listeners.forEach((l) => l(e as ExplainMessage));
    return true;
  }
  if (e.type === "companion.live.transcript" || e.type === "companion.live.interrupted") {
    listeners.forEach((l) => l(e as ExplainMessage));
    return false;
  }
  if (!/^companion\.explain\./.test(e.type)) return false;
  listeners.forEach((l) => l(e as ExplainMessage));
  return true;
}
