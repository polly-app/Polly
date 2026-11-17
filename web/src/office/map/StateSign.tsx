// An agent's state as a small sign. Each state has its own shape as well as its own colour
// (map.css), so the map reads without colour: a dot is idle, a ring is working, a bell needs you,
// a triangle is stuck, a dashed circle is offline.

import { type MapState, STATE_SIGN } from "./mapModel";

export function StateSign({ state, size = 16, title = false }: { state: MapState; size?: number; title?: boolean }) {
  const { shape, label } = STATE_SIGN[state];
  return (
    <svg className="map-sign" data-state={state} viewBox="0 0 16 16" width={size} height={size} role={title ? "img" : undefined} aria-label={title ? label : undefined} aria-hidden={title ? undefined : true}>
      {shape === "dot" && <circle cx="8" cy="8" r="5" />}
      {shape === "ring" && <circle className="map-sign-line" cx="8" cy="8" r="4.4" />}
      {shape === "bell" && <path d="M8 1.6c-2.5 0-4.3 1.9-4.3 4.4v2.3L2.3 10.6c-.4.6 0 1.3.7 1.3h10c.7 0 1.1-.7.7-1.3l-1.4-2.3V6c0-2.5-1.8-4.4-4.3-4.4zM6.3 13c.2.9.9 1.5 1.7 1.5s1.5-.6 1.7-1.5z" />}
      {shape === "triangle" && <path d="M8 2.1c.5 0 .9.2 1.1.7l5 8.9c.5.9-.1 1.9-1.1 1.9H3c-1 0-1.6-1-1.1-1.9l5-8.9c.2-.5.6-.7 1.1-.7z" />}
      {shape === "hollow" && <circle className="map-sign-line map-sign-dash" cx="8" cy="8" r="4.6" />}
    </svg>
  );
}
