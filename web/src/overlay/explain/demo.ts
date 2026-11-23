// The browser demo (`?explain=f35`, `pi`, `chart`, `flow`, `f35-still`; `&retry` builds the exploded
// F-35B after the first one). It streams a canned scene into the store the way the backend does:
// start, one line at a time, done, then speak. Dev only.

import { CANNED } from "./canned";
import type { ExplainStore } from "./store";

export function playExplainDemo(store: ExplainStore, name: string, opts: { gap?: number; retry?: boolean; step?: number } = {}): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const gap = opts.gap ?? 120;
  const run = (key: string, id: string, at: number): number => {
    const lines = (CANNED[key] ?? CANNED.f35)();
    timers.push(setTimeout(() => store.handle({ type: "companion.explain.start", id }), at));
    lines.forEach((line, i) => timers.push(setTimeout(() => store.handle({ type: "companion.explain.line", id, line }), at + 50 + i * gap)));
    const end = at + 50 + lines.length * gap;
    timers.push(setTimeout(() => store.handle({ type: "companion.explain.done", id, cut: null, dropped: 0 }), end));
    timers.push(setTimeout(() => store.handle({ type: "companion.explain.speak", id }), end + 20));
    // &step=4 (the draw-call check) goes straight to a step instead of waiting for the voice.
    if (opts.step) timers.push(setTimeout(() => store.goStep(opts.step!), end + 40));
    return end;
  };
  const end = run(name, "demo1", 0);
  if (opts.retry) run("f35-exploded", "demo2", end + 4000);
  return () => timers.forEach(clearTimeout);
}
