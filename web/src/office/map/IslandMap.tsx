// The island, drawn flat as a map: water by depth, the beach and its surf line, grass, tree
// canopy with its shade, roads with their kerbs and centre lines, the plaza, every tower with its
// roof, and the HQ in the middle. Its shapes come from the world's own data (islandArt.ts), so it
// matches the island. On top, in plain pixels so they keep their size at any zoom: the HQ's card
// (who is inside and who needs you), every studio's name tag, the spots (where the office starts,
// the plaza, the scooter), the picked building's entrance, other people and the player. A click
// picks a building or a spot (the bar under the map offers Go); a double click goes there at once.

import { memo, type ReactNode, useMemo } from "react";
import { PLOTS } from "../departments/plots";
import { Face } from "../hub/Face";
import type { BuildingEntry } from "./directory";
import { ART_SIZE, islandArt } from "./islandArt";
import { ISLAND_HALF, type MapPoint, type SpotId } from "./mapModel";
import { MapViewport } from "./MapViewport";

/** Lot index (in `islandArt().lots`) to a department's accent. */
export type Tints = Readonly<Record<number, string>>;
const NO_TINTS: Tints = {};

/** The drawing itself. It only changes when a department moves in or out. */
export const IslandArtwork = memo(function IslandArtwork({ tints = NO_TINTS }: { tints?: Tints }) {
  const art = islandArt();
  const lot = (l: (typeof art.lots)[number], shape: "points" | "roof", i: number, accent?: string) =>
    l.r !== null ? (
      <circle key={i} cx={l.cx} cy={l.cy} r={shape === "roof" ? l.r * 0.7 : l.r} data-accent={accent} />
    ) : (
      <polygon key={i} points={l[shape]} data-accent={accent} />
    );
  return (
    <svg className="map-art" viewBox={`0 0 ${ART_SIZE} ${ART_SIZE}`} overflow="visible" aria-hidden>
      <path className="map-art-shelf" d={art.shelf} />
      <path className="map-art-shallows" d={art.shallows} />
      <path className="map-art-surf" d={art.sand} />
      <path className="map-art-sand" d={art.sand} />
      <path className="map-art-grass" d={art.grass} />
      {/* Parks: the clumps drawn twice, a little larger in the edge colour first, so only their union is outlined. */}
      <g className="map-art-park-edge">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x} cy={w.y} r={w.r + 1.4} />
        ))}
      </g>
      <g className="map-art-park">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x} cy={w.y} r={w.r} />
        ))}
      </g>
      <g className="map-art-paving-edge">
        <circle cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r} />
        <circle cx={art.helipad.x} cy={art.helipad.y} r={art.helipad.r} />
        {art.pads.map((d, i) => (
          <polygon key={i} points={d} />
        ))}
      </g>
      <g className="map-art-road-edge">
        {art.roads.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.width + 3} />
        ))}
      </g>
      <g className="map-art-paving">
        <circle cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r} />
        <circle className="map-art-helipad" cx={art.helipad.x} cy={art.helipad.y} r={art.helipad.r} />
        {art.pads.map((d, i) => (
          <polygon key={i} points={d} />
        ))}
      </g>
      <g className="map-art-road">
        {art.roads.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.width} data-main={r.main || undefined} />
        ))}
      </g>
      <circle className="map-art-ring" cx={art.plaza.x} cy={art.plaza.y} r={(art.ring.r0 + art.ring.r1) / 2} strokeWidth={art.ring.r1 - art.ring.r0} />
      <g className="map-art-beds">
        {art.beds.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g className="map-art-helipad-marks">
        <circle cx={art.helipad.x} cy={art.helipad.y} r={art.helipad.r * 0.88} />
        <path d={art.helipad.mark} />
      </g>
      <g className="map-art-fountains">
        {art.fountains.map((f, i) => (
          <circle key={i} cx={f.x} cy={f.y} r={f.r} />
        ))}
      </g>
      <g className="map-art-trees">
        {art.trees.map((t, i) => (
          <circle key={i} cx={t.x} cy={t.y} r={t.r} />
        ))}
      </g>
      {/* Shadows as one layer, so where two overlap they do not darken twice. */}
      <g className="map-art-shadows">
        {art.lots.map((l, i) => (
          <polygon key={i} points={l.shadow} />
        ))}
        <polygon points={art.hq.shadow} />
      </g>
      <g className="map-art-lots">{art.lots.map((l, i) => lot(l, "points", i, tints[i]))}</g>
      <g className="map-art-roofs">{art.lots.map((l, i) => lot(l, "roof", i, tints[i]))}</g>
      <polygon className="map-art-hq" points={art.hq.points} />
      <polygon className="map-art-hq-roof" points={art.hq.roof} />
      <circle className="map-art-door" cx={art.hq.door.x} cy={art.hq.door.y} r="3.2" />
    </svg>
  );
});

export type You = {
  /** The building the player is inside ("hq" or a plot id); null outdoors. */
  building: string | null;
  /** On the island drawing. */
  island: MapPoint;
  /** The way the player faces on the island drawing, degrees clockwise from up. */
  heading: number;
};

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/** Another person in a shared office, on a drawing. */
export type Other = { id: string; name: string; initial: string; at: MapPoint };

/** A hollow ring with the person's initial: a person, not an agent and not the player's arrow. */
export function OtherMarker({ other, style }: { other: Other; style?: React.CSSProperties }) {
  return (
    <span className="map-peer" style={style ?? { left: pct(other.at.x), top: pct(other.at.y) }} role="img" aria-label={other.name} title={other.name}>
      {other.initial}
    </span>
  );
}

/** A spot on the island the player can be taken to (the spawn, the plaza, the scooter). */
export type SpotPin = { id: SpotId; label: string; detail: string; at: MapPoint };

/** What a click on the island picks. */
export type IslandPick = { kind: "building"; id: string } | { kind: "spot"; id: SpotId };

type Props = {
  you: You;
  others?: readonly Other[];
  buildings: readonly BuildingEntry[];
  spots: readonly SpotPin[];
  /** What is picked: its building gets a ring and its entrance a pin. */
  picked: IslandPick | null;
  /** Where the view glides when the pick changes. */
  focus: { key: string; at: MapPoint | null; zoom: number } | null;
  /** The faces on the HQ's card. */
  hqFaces: readonly string[];
  onPick(pick: IslandPick): void;
  /** A double click: go there at once. */
  onGo(placeId: string): void;
  /** A drag or zoom started. */
  onMove?(): void;
  /** The legend, under the tools. */
  legend?: ReactNode;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function IslandMap({ you, others = [], buildings, spots, picked, focus, hqFaces, onPick, onGo, onMove, legend }: Props) {
  const tints = useMemo(() => {
    const out: Record<number, string> = {};
    for (const b of buildings) {
      if (b.kind !== "studio" || !b.accent) continue;
      const i = PLOTS.findIndex((p) => p.id === b.id);
      if (i >= 0) out[i] = b.accent;
    }
    return out;
  }, [buildings]);
  const drawing = useMemo(() => <IslandArtwork tints={tints} />, [tints]);
  const pickedBuilding = picked?.kind === "building" ? picked.id : null;
  const pickedSpot = picked?.kind === "spot" ? picked.id : null;
  const hq = buildings.find((b) => b.kind === "hq");
  const locate = you.building === null ? you.island : (buildings.find((b) => b.id === you.building)?.at ?? you.island);

  return (
    <MapViewport
      className="map-island"
      label="The island"
      fit={1.04}
      maxZoom={6}
      metres={2 * ISLAND_HALF}
      art={drawing}
      locate={locate}
      focus={focus}
      onMove={onMove}
      corner={legend}
      pins={(place, zoom, span) => (
        <>
          {buildings.map((b) => {
            if (b.kind === "hq") return null;
            const at = place(b.at);
            const r = Math.max(b.reach * span, 9);
            const isPicked = pickedBuilding === b.id;
            const here = you.building === b.id;
            const tip = b.kind === "studio" ? `${b.name}. ${b.detail}${b.people ? `, ${plural(b.people, "person", "people")}` : ""}` : `Empty tower. ${b.detail}`;
            return (
              <div key={b.id} className="map-tower-wrap" style={{ left: at.left, top: at.top }}>
                <button
                  type="button"
                  className="map-tower"
                  data-kind={b.kind}
                  data-accent={b.accent ?? undefined}
                  data-picked={isPicked || undefined}
                  data-here={here || undefined}
                  tabIndex={-1}
                  style={{ width: r * 2, height: r * 2 }}
                  onClick={() => onPick({ kind: "building", id: b.id })}
                  onDoubleClick={() => onGo(b.entranceId)}
                  aria-label={tip}
                  title={b.kind === "vacant" ? `Empty tower · ${b.detail}` : undefined}
                />
                {b.kind === "studio" && (
                  <button
                    type="button"
                    className="map-label"
                    data-accent={b.accent ?? undefined}
                    data-picked={isPicked || undefined}
                    tabIndex={-1}
                    // Under the tower; over it while picked when its doors face down the map (the entrance pin is there).
                    style={isPicked && b.door.y > b.at.y ? { top: -r - 30 } : { top: r + 6 }} onClick={() => onPick({ kind: "building", id: b.id })} onDoubleClick={() => onGo(b.entranceId)}>
                    <span className="map-label-swatch" aria-hidden />
                    {b.name}
                    {b.people > 0 && <span className="map-label-n">{b.people}</span>}
                    {b.needs > 0 && <span className="map-label-alert">{b.needs} need you</span>}
                  </button>
                )}
              </div>
            );
          })}

          {buildings
            .filter((b) => b.id === pickedBuilding)
            .map((b) => (
              <button key={`door-${b.id}`} type="button" className="map-pin map-door" tabIndex={-1} style={place(b.door)} onClick={() => onGo(b.entranceId)} aria-label={`Go to the entrance of ${b.name}`} title="Go to the entrance">
                <DoorIcon />
                <span className="map-pin-label">Entrance</span>
              </button>
            ))}

          {spots.map((s) => {
            const isPicked = pickedSpot === s.id;
            // The spots sit close together by the HQ's doors: drawn once the map is zoomed in, or picked.
            if (!isPicked && zoom < 2.6) return null;
            return (
              <button
                key={s.id}
                type="button"
                className="map-pin"
                data-spot={s.id}
                data-picked={isPicked || undefined}
                data-named={isPicked || zoom >= 4.5 || undefined}
                tabIndex={-1}
                style={place(s.at)}
                onClick={() => onPick({ kind: "spot", id: s.id })}
                onDoubleClick={() => onGo(s.id)}
                aria-label={`${s.label}. ${s.detail}`}
                title={`${s.label} · ${s.detail}`}
              >
                <SpotIcon id={s.id} />
                <span className="map-pin-label">{s.label}</span>
              </button>
            );
          })}

          {others.map((o) => (
            <OtherMarker key={o.id} other={o} style={place(o.at)} />
          ))}
          {you.building === null && (
            <span className="map-you" style={place(you.island)} role="img" aria-label="You are here">
              <YouArrow heading={you.heading} />
            </span>
          )}

          {hq &&
            (() => {
              const at = place(hq.at);
              const px = hq.reach * span;
              const isPicked = pickedBuilding === "hq";
              const here = you.building === "hq";
              return (
                <>
                  <button
                    type="button"
                    className="map-tower map-tower-hq"
                    data-kind="hq"
                    data-picked={isPicked || undefined}
                    data-here={here || undefined}
                    tabIndex={-1}
                    style={{ left: at.left, top: at.top, width: px * 2, height: px * 2 }}
                    onClick={() => onPick({ kind: "building", id: "hq" })}
                    onDoubleClick={() => onGo("floor:0")}
                    aria-label="Polly HQ"
                  />
                  <button
                    type="button"
                    className="map-hq"
                    // Small while the whole island shows, so the studios' names round it stay readable.
                    data-compact={zoom < 1.8 || undefined}
                    data-picked={isPicked || undefined}
                    data-alert={hq.needs > 0 || undefined}
                    tabIndex={-1}
                    style={{ left: at.left, top: at.top - px - 10 }}
                    onClick={() => onPick({ kind: "building", id: "hq" })}
                    onDoubleClick={() => onGo("floor:0")}
                    aria-label={`Polly HQ, ${plural(hq.people, "person", "people")} inside${hq.needs ? `, ${hq.needs} need you` : ""}`}
                  >
                    <span className="map-hq-text">
                      <span className="map-hq-title">
                        Polly HQ
                        {here && <span className="map-hq-you">You</span>}
                      </span>
                      <span className="map-hq-sub">
                        {hq.people ? plural(hq.people, "person", "people") : "Nobody inside"} · {plural(hq.floors.length, "floor", "floors")}
                      </span>
                      {hq.needs > 0 && <span className="map-hq-alert">{hq.needs} {hq.needs === 1 ? "needs" : "need"} you</span>}
                    </span>
                    {hqFaces.length > 0 && (
                      <span className="map-faces" aria-hidden>
                        {hqFaces.slice(0, 3).map((f, i) => (
                          <Face key={i} avatar={f} size="xs" />
                        ))}
                        {hq.people > 3 && <span className="map-faces-more">+{hq.people - 3}</span>}
                      </span>
                    )}
                  </button>
                </>
              );
            })()}
        </>
      )}
    />
  );
}

/** The icons of the island's spots, also used in the sidebar. */
export function SpotIcon({ id }: { id: SpotId | "entrance" | "chief" | "needs" }) {
  return (
    <svg className="map-spot-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      {id === "spawn" && <path d="M4 14V2.5M4 3h7.5l-1.8 2.6L11.5 8.2H4" />}
      {id === "plaza" && (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <circle cx="8" cy="8" r="2" />
        </>
      )}
      {id === "scooter" && (
        <>
          <circle cx="3.5" cy="12" r="2" />
          <circle cx="12.5" cy="12" r="2" />
          <path d="M3.5 12h7.5L10 3h-2.5" />
        </>
      )}
      {id === "entrance" && <path d="M3 14h10M4.5 14V2.5h7V14M9.2 8.5h.01" />}
      {id === "chief" && <path d="M2.5 6.5h11v6.5h-11zM6 6.5V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M2.5 9.5h11" />}
      {id === "needs" && <path d="M8 2c-2.3 0-4 1.7-4 4v2.5L2.8 10.6h10.4L12 8.5V6c0-2.3-1.7-4-4-4zM6.5 12.8a1.6 1.6 0 0 0 3 0" />}
    </svg>
  );
}

const DoorIcon = () => <SpotIcon id="entrance" />;

/** The player's marker: a round badge with an arrow that points the way the player faces. */
export function YouArrow({ heading }: { heading: number }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
      <circle className="map-you-disc" cx="12" cy="12" r="9.5" />
      <path className="map-you-arrow" d="M12 4.6 17 16.4 12 13.9 7 16.4z" transform={`rotate(${heading.toFixed(1)} 12 12)`} />
    </svg>
  );
}
