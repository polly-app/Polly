// Guide messages from the backend arrive on the Live socket (`companion.guide`, `.next`, `.clear`),
// which `live/register.ts` owns. It hands them here; `guide/register.ts` listens. Nothing else.

export type GuideMessage = { type: string; [key: string]: unknown };

const listeners = new Set<(m: GuideMessage) => void>();

export const onGuideMessage = (l: (m: GuideMessage) => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Passes a Live event on when it is a guide message. Returns true when it was one. */
export function emitGuideMessage(e: { type: string }): boolean {
  if (!/^companion\.guide(\.|$)/.test(e.type)) return false;
  listeners.forEach((l) => l(e as GuideMessage));
  return true;
}
