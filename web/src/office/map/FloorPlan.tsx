// One floor of a building (the HQ or a studio's tower) as a real plan, seen from above: the glass
// octagon, the core (lift and stairs), walls and partitions, every piece of furniture with its
// desks picked out, and on top the people where they actually are (sticker faces, a sign only when
// something is wrong), the player's arrow and anyone else sharing the office. The lift is at the
// top, the front at the bottom. Shapes come from the floor's own layout (interior/layouts.ts), so
// they match the 3D.

import { memo, type ReactNode, useMemo } from "react";
import { type Building, inBuilding, isHq } from "../interior/building";
import { layoutFor } from "../interior/layouts";
import { plateFor } from "../interior/specialFloors";
import type { Blocker } from "../interior/types";
import { AgentDot, type DotHandlers } from "./AgentDot";
import { type Other, OtherMarker, YouArrow } from "./IslandMap";
import type { Dot, MapPoint } from "./mapModel";
import { MapViewport } from "./MapViewport";

/** Room drawn around the plate, metres; the pins layer is inset by the same share. */
const PAD = 0.6;

type Props = {
  building: Building;
  level: number;
  seed: number;
  dots: readonly Dot[];
  you: { at: MapPoint; heading: number } | null;
  others: readonly Other[];
  handlers: DotHandlers;
  /** The agent picked (the bar shows them), and the one lit from the list. */
  picked?: string | null;
  lit?: string | null;
  /** A drag or zoom started. */
  onMove?(): void;
  legend?: ReactNode;
};

const safeId = (id: string) => id.replace(/[^a-z0-9-]/gi, "_");

/** The plan's drawing: computed once per building, floor and seed. */
const Drawing = memo(function Drawing({ building, level, seed }: { building: Building; level: number; seed: number }) {
  const { half, octagon, walls, core, furniture, desks } = useMemo(() => {
    const plate = inBuilding(building, () => plateFor(level));
    const h = plate.half;
    const c = plate.diag - h;
    const octagon = [
      [h, c],
      [c, h],
      [-c, h],
      [-h, c],
      [-h, -c],
      [-c, -h],
      [c, -h],
      [h, -c],
    ]
      .map(([x, z]) => `${x},${z}`)
      .join(" ");
    const layout = inBuilding(building, () => layoutFor(level, seed));
    const of = (kind: Blocker["kind"]) => layout.walkable.blockers.filter((b) => b.kind === kind);
    return { half: h, octagon, walls: of("wall"), core: of("core"), furniture: of("furniture"), desks: layout.desks };
  }, [building, level, seed]);
  const rect = (b: Blocker, i: number, cls: string) => {
    const { x0, z0, x1, z1 } = b.rect;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    return (
      <rect
        key={`${cls}${i}`}
        className={`${cls}${b.glass ? " is-glass" : ""}${b.partition ? " is-partition" : ""}`}
        x={x0}
        y={z0}
        width={x1 - x0}
        height={z1 - z0}
        rx={cls === "fp-furn" || cls === "fp-furn-shadow" ? 0.08 : 0}
        data-h={cls === "fp-furn" ? (b.height < 0.65 ? "low" : b.height < 1.3 ? "mid" : "tall") : undefined}
        transform={b.angle ? `rotate(${((-b.angle * 180) / Math.PI).toFixed(2)} ${cx} ${cz})` : undefined}
      />
    );
  };
  const span = 2 * (half + PAD);
  return (
    <svg className="fp-svg" viewBox={`${-half - PAD} ${-half - PAD} ${span} ${span}`} aria-hidden>
      <defs>
        <pattern id={`fp-grid-${safeId(building.id)}-${level}`} width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0H0V1" className="fp-grid-line" />
        </pattern>
        <pattern id={`fp-hatch-${safeId(building.id)}-${level}`} width="0.35" height="0.35" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V0.35" className="fp-hatch-line" />
        </pattern>
      </defs>
      <polygon className="fp-shadow" points={octagon} transform="translate(0.12 0.28)" />
      <polygon className="fp-floor" points={octagon} />
      <polygon className="fp-grid" points={octagon} fill={`url(#fp-grid-${safeId(building.id)}-${level})`} />
      {/* Furniture casts a small shadow, and is shaded by its height: low pieces pale, desks and tables warm, shelves and plants dark. */}
      <g className="fp-furn-shadows" transform="translate(0.06 0.1)">
        {furniture.map((b, i) => rect(b, i, "fp-furn-shadow"))}
      </g>
      <g>{furniture.map((b, i) => rect(b, i, "fp-furn"))}</g>
      <g>
        {desks.map((d) => (
          <circle key={d.id} className="fp-seat" cx={d.seat[0]} cy={d.seat[1]} r={0.26} />
        ))}
      </g>
      <g>{walls.map((b, i) => rect(b, i, "fp-wall"))}</g>
      <g>{core.map((b, i) => rect(b, i, "fp-core"))}</g>
      <g fill={`url(#fp-hatch-${safeId(building.id)}-${level})`}>{core.map((b, i) => rect(b, i, "fp-core-hatch"))}</g>
      <polygon className="fp-glass" points={octagon} />
      <polygon className="fp-mullions" points={octagon} />
    </svg>
  );
});

export function FloorPlan({ building, level, seed, dots, you, others, handlers, picked = null, lit = null, onMove, legend }: Props) {
  // A busy floor shows plain state signs; up to two dozen people get faces. The picked one is named.
  const faces = dots.length <= 24;
  const half = inBuilding(building, () => plateFor(level)).half;
  const inset = PAD / (2 * (half + PAD));
  /** A point on the plate (0..1) to the drawing's square. */
  const onPlate = (p: MapPoint): MapPoint => ({ x: inset + p.x * (1 - 2 * inset), y: inset + p.y * (1 - 2 * inset) });
  const drawing = useMemo(() => <Drawing building={building} level={level} seed={seed} />, [building, level, seed]);
  const front = level === 0 ? "Front doors" : isHq(building) ? "Windows, plaza side" : "Windows";
  return (
    <MapViewport
      className="fp"
      label={`Plan of ${building.name}, level ${level}`}
      fit={0.86}
      inset={64}
      maxZoom={4}
      metres={2 * (half + PAD)}
      art={drawing}
      resetKey={`${building.id}:${level}`}
      locate={you ? onPlate(you.at) : null}
      onMove={onMove}
      corner={legend}
      pins={(place) => (
        <>
          <span className="fp-tag" style={{ left: place({ x: 0.5, y: 0 }).left, top: place({ x: 0.5, y: inset }).top - 10 }}>
            Lift and stairs
          </span>
          <span className="fp-tag fp-tag-front" style={{ left: place({ x: 0.5, y: 1 }).left, top: place({ x: 0.5, y: 1 - inset }).top + 10 }}>
            {front}
          </span>
          {dots.map((dot) => (
            <AgentDot key={dot.agentId} dot={dot} face={faces} picked={picked === dot.agentId} lit={lit === dot.agentId} style={place(onPlate(dot.at))} handlers={handlers} />
          ))}
          {others.map((o) => (
            <OtherMarker key={o.id} other={o} style={place(onPlate(o.at))} />
          ))}
          {you && (
            <span className="map-you" style={place(onPlate(you.at))} role="img" aria-label="You are here">
              <YouArrow heading={you.heading} />
            </span>
          )}
        </>
      )}
    />
  );
}
