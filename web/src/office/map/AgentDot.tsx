// One person on a floor's plan: their sticker face with a small sign when something is wrong, or a
// plain state sign on a crowded floor. A click picks them (the bar under the map offers Go), a
// double click goes there at once.

import { Face } from "../hub/Face";
import { type Dot, STATE_SIGN } from "./mapModel";
import { StateSign } from "./StateSign";

export type DotHandlers = {
  avatar(agentId: string): string;
  onDot(dot: Dot): void;
  onGo(dot: Dot): void;
  onHover(dot: Dot | null, el: HTMLElement | null): void;
};

/** The states worth a sign on a face: the ones where something is wrong or waiting. */
const SIGNED = new Set(["needs_you", "stuck", "offline"]);

export function AgentDot({ dot, face, picked = false, lit = false, style, handlers }: { dot: Dot; face: boolean; picked?: boolean; lit?: boolean; style?: React.CSSProperties; handlers: DotHandlers }) {
  const doing = (dot.ask ? `asks: ${dot.ask}` : dot.task).replace(/[.?!\s]+$/, "");
  const say = `${[dot.name, dot.role === dot.name ? "" : dot.role, STATE_SIGN[dot.state].label, doing].filter(Boolean).join(", ")}.`;
  return (
    <button
      type="button"
      className="map-dot"
      data-face={face || undefined}
      data-state={dot.state}
      data-dimmed={dot.dimmed || undefined}
      data-picked={picked || undefined}
      data-lit={lit || undefined}
      data-agent={dot.agentId}
      tabIndex={-1}
      aria-label={say}
      aria-pressed={picked}
      style={style}
      onClick={() => handlers.onDot(dot)}
      onDoubleClick={() => !dot.dimmed && handlers.onGo(dot)}
      onPointerEnter={(e) => handlers.onHover(dot, e.currentTarget)}
      onPointerLeave={() => handlers.onHover(null, null)}
    >
      {face ? (
        <>
          <Face avatar={handlers.avatar(dot.agentId)} size="sm" />
          {SIGNED.has(dot.state) && (
            <span className="map-dot-sign">
              <StateSign state={dot.state} size={12} />
            </span>
          )}
        </>
      ) : (
        <StateSign state={dot.state} size={15} />
      )}
      {face && picked && <span className="map-dot-name">{dot.name.split(" ")[0]}</span>}
    </button>
  );
}
