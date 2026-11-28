import { useSyncExternalStore, type CSSProperties } from "react";
import { FADE_MS, HOLD_MS, MIN_PX, smoothPath, type InkStore } from "./store";

/**
 * The user's marks, over everything but the notch: a soft lilac glow under a purple pen line, the
 * same colour the app paints into the picture Polly sees. Never clickable. The newest stroke's tip
 * carries a small pen ring while the keys are held.
 */
export function InkLayer({ store }: { store: InkStore }) {
  const { phase, strokes, length } = useSyncExternalStore(store.subscribe, store.get, store.get);
  if (phase === "off" || length < MIN_PX) return null;
  const tip = phase === "live" ? strokes.at(-1)?.at(-1) : undefined;
  return (
    <svg className={`cp-ink-layer is-${phase}`} style={{ "--ink-hold": `${HOLD_MS}ms`, "--ink-fade": `${FADE_MS}ms` } as CSSProperties} aria-hidden="true">
      {strokes.map((s, i) => {
        const d = smoothPath(s);
        return (
          d && (
            <g key={i}>
              <path className="cp-ink-glow" d={d} />
              <path className="cp-ink-pen" d={d} />
            </g>
          )
        );
      })}
      {tip && <circle className="cp-ink-tip" cx={tip.x} cy={tip.y} r={7} />}
    </svg>
  );
}
