// The HQ's floors as a stack, top floor first, narrowing toward the top like the tower itself.
// Each floor is a strip seen from above: the lift at the top edge, the front windows at the
// bottom. An agent's dot sits where the agent is on that floor; a team's marker is on its floor.

import { levelBadge } from "../interior/specialFloors";
import { memo } from "react";
import { Face } from "../hub/Face";
import { type Other, OtherMarker, YouArrow } from "./IslandMap";
import { type Dot, type FloorRow, floorPlaceId, type MapPoint, STATE_SIGN } from "./mapModel";
import { StateSign } from "./StateSign";

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

export type DotHandlers = {
  avatar(agentId: string): string;
  onDot(dot: Dot): void;
  onHover(dot: Dot | null, el: HTMLElement | null): void;
};

/** One agent's dot: a sticker face with its state sign, or a plain state sign on a crowded floor. */
export function AgentDot({ dot, face, nav, going, lit = false, style, handlers }: { dot: Dot; face: boolean; nav: string; going: boolean; lit?: boolean; style?: React.CSSProperties; handlers: DotHandlers }) {
  const doing = (dot.ask ? `asks: ${dot.ask}` : dot.task).replace(/[.?!\s]+$/, "");
  const say = `${[dot.name, dot.role === dot.name ? "" : dot.role, STATE_SIGN[dot.state].label, doing].filter(Boolean).join(", ")}. ${dot.dimmed ? "Cannot go there." : "Go there."}`;
  return (
    <button
      type="button"
      className="map-dot"
      data-face={face || undefined}
      data-state={dot.state}
      data-dimmed={dot.dimmed || undefined}
      data-going={going || undefined}
      data-lit={lit || undefined}
      data-nav={nav}
      data-agent={dot.agentId}
      tabIndex={-1}
      aria-label={say}
      aria-disabled={dot.dimmed || undefined}
      style={style}
      onClick={() => handlers.onDot(dot)}
      onPointerEnter={(e) => handlers.onHover(dot, e.currentTarget)}
      onPointerLeave={() => handlers.onHover(null, null)}
      onFocus={(e) => handlers.onHover(dot, e.currentTarget)}
      onBlur={() => handlers.onHover(null, null)}
    >
      {face ? (
        <>
          <Face avatar={handlers.avatar(dot.agentId)} size="sm" />
          <span className="map-dot-sign">
            <StateSign state={dot.state} size={13} />
          </span>
        </>
      ) : (
        <StateSign state={dot.state} size={15} />
      )}
    </button>
  );
}

const LEVEL_NAME = (floor: FloorRow) => (floor.kind === "lobby" ? "L" : levelBadge(floor.level));

type RowProps = {
  floor: FloorRow;
  /** This row's number for the keyboard (row 0 is the island). */
  navRow: number;
  /** Where the player is on this floor, or null when it is elsewhere. */
  you: { at: MapPoint; heading: number } | null;
  /** Other people in a shared office on this floor. */
  others: readonly Other[];
  goingId: string | null;
  handlers: DotHandlers;
  onPlace(placeId: string): void;
};

const Floor = memo(function Floor({ floor, navRow, you, others, goingId, handlers, onPlace }: RowProps) {
  const people = floor.dots.length + floor.overflow;
  const summary = floor.team ? `${floor.team.count} on the team` : people ? `${people} ${people === 1 ? "person" : "people"}` : floor.kind === "office" ? "Nobody here" : "";
  return (
    <li className="map-floor" data-kind={floor.kind} data-here={you ? true : undefined}>
      <button
        type="button"
        className="map-floor-hit"
        data-nav={`${navRow}:0`}
        tabIndex={-1}
        onClick={() => onPlace(floorPlaceId(floor.level))}
        aria-label={`${floor.kind === "lobby" ? "Lobby" : floor.kind === "chief" || floor.kind === "amenity" || floor.kind === "meeting" ? floor.label : `Floor ${floor.level}, ${floor.label}`}${summary ? `, ${summary}` : ""}${you ? ". You are here." : ". Go there."}`}
      />
      <div className="map-floor-label">
        <span className="map-floor-num pf-num">{LEVEL_NAME(floor)}</span>
        <span className="map-floor-text">
          <span className="map-floor-name">{floor.label}</span>
          <span className="map-floor-meta">
            {floor.team && <StateSign state={floor.team.worstState} size={12} title />}
            {summary}
          </span>
        </span>
      </div>
      <div className="map-strip">
        <div className="map-plate" data-mode={floor.mode} style={{ width: pct(floor.width) }}>
          <span className={floor.kind === "lobby" ? "map-plate-door" : "map-plate-lift"} aria-hidden />
          {floor.dots.map((dot, i) => (
            <AgentDot key={dot.agentId} dot={dot} face={floor.mode === "face"} nav={`${navRow}:${i + 1}`} going={goingId === dot.agentId} style={{ left: pct(dot.point.x), top: pct(dot.point.y) }} handlers={handlers} />
          ))}
          {floor.overflow > 0 && <span className="map-more">+{floor.overflow}</span>}
          {others.map((o) => (
            <OtherMarker key={o.id} other={o} />
          ))}
          {you && (
            <span className="map-you" style={{ left: pct(you.at.x), top: pct(you.at.y) }} role="img" aria-label="You are here">
              <YouArrow heading={you.heading} />
            </span>
          )}
        </div>
      </div>
    </li>
  );
});

type Props = {
  floors: readonly FloorRow[];
  /** The floor the player is on, where on it, and the way it faces. */
  you: { level: number; at: MapPoint; heading: number } | null;
  others?: readonly (Other & { level: number })[];
  goingId: string | null;
  handlers: DotHandlers;
  onPlace(placeId: string): void;
};

export function FloorStack({ floors, you, others = [], goingId, handlers, onPlace }: Props) {
  return (
    <ol className="map-stack" aria-label="Floors of the HQ, top floor first">
      {floors.map((floor, i) => (
        <Floor key={floor.level} floor={floor} navRow={i + 1} you={you && you.level === floor.level ? you : null} others={others.filter((o) => o.level === floor.level)} goingId={goingId} handlers={handlers} onPlace={onPlace} />
      ))}
    </ol>
  );
}
