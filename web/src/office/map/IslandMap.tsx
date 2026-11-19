// The island, drawn flat: sea, sand, grass and woods, the roads, the other towers, the plaza and
// the HQ in the middle. An illustration in the Sticker + Puffy look, not a picture of the 3D
// scene; its shapes come from the world's own data (islandArt.ts), so it matches the island.
// The player's marker and the two places that can be clicked sit on top as plain elements.

import { memo } from "react";
import { ART_SIZE, islandArt } from "./islandArt";
import type { MapPoint, MapState } from "./mapModel";
import { StateSign } from "./StateSign";

/** The drawing itself. It never changes, so it renders once. */
export const IslandArtwork = memo(function IslandArtwork() {
  const art = islandArt();
  return (
    <svg className="map-art" viewBox={`0 0 ${ART_SIZE} ${ART_SIZE}`} aria-hidden>
      <path className="map-art-shallows" d={art.shallows} />
      <path className="map-art-sand" d={art.sand} />
      <path className="map-art-grass" d={art.grass} />
      <g className="map-art-woods">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x} cy={w.y} r={w.r} />
        ))}
      </g>
      <g className="map-art-woods-lit">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x - w.r * 0.28} cy={w.y - w.r * 0.3} r={w.r * 0.52} />
        ))}
      </g>
      <g className="map-art-road-edge">
        {art.roads.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.width + 5} />
        ))}
      </g>
      <g className="map-art-road">
        {art.roads.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.width} />
        ))}
      </g>
      <circle className="map-art-plaza" cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r} />
      <circle className="map-art-plaza-ring" cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r * 0.68} />
      <g className="map-art-lot-shadows" transform="translate(4 6)">
        {art.lots.map((l, i) => (l.r !== null ? <circle key={i} cx={l.cx} cy={l.cy} r={l.r} /> : <polygon key={i} points={l.points} />))}
      </g>
      <g className="map-art-lots">
        {art.lots.map((l, i) => (l.r !== null ? <circle key={i} cx={l.cx} cy={l.cy} r={l.r} /> : <polygon key={i} points={l.points} />))}
      </g>
      <polygon className="map-art-hq-shadow" points={art.hq.points} transform="translate(5 8)" />
      <polygon className="map-art-hq" points={art.hq.points} />
      <circle className="map-art-door" cx={art.hq.door.x} cy={art.hq.door.y} r="5" />
    </svg>
  );
});

export type You = {
  /** Inside the HQ, on this level; null outdoors. */
  level: number | null;
  /** On the island drawing. */
  island: MapPoint;
  /** The way the player faces on the island drawing, degrees clockwise from up. */
  heading: number;
};

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/** Another person in a shared office, on a drawing. */
export type Other = { id: string; name: string; initial: string; at: MapPoint };

/** A hollow ring with the person's initial: a person, not an agent dot and not the player's arrow. */
export function OtherMarker({ other }: { other: Other }) {
  return (
    <span className="map-peer" style={{ left: pct(other.at.x), top: pct(other.at.y) }} role="img" aria-label={other.name} title={other.name}>
      {other.initial}
    </span>
  );
}

type Props = {
  you: You;
  others?: readonly Other[];
  plaza: MapPoint;
  hq: MapPoint;
  /** How many people are in the HQ, and the state that most wants attention. */
  staff: number;
  worst: MapState;
  onPlace(placeId: string): void;
};

export function IslandMap({ you, others = [], plaza, hq, staff, worst, onPlace }: Props) {
  return (
    <div className="map-island-frame">
      <IslandArtwork />
      <button type="button" className="map-pin map-pin-hq" data-nav="0:0" tabIndex={-1} style={{ left: pct(hq.x), top: pct(hq.y) }} onClick={() => onPlace("floor:0")} aria-label={`Polly HQ, ${staff} ${staff === 1 ? "person" : "people"} inside. Go to the lobby.`}>
        <span className="map-pin-name">HQ</span>
        {staff > 0 && (
          <span className="map-pin-count">
            <StateSign state={worst} size={13} />
            <span className="pf-num">{staff}</span>
          </span>
        )}
      </button>
      <button type="button" className="map-pin map-pin-plaza" data-nav="0:1" tabIndex={-1} style={{ left: pct(plaza.x), top: pct(plaza.y) }} onClick={() => onPlace("plaza")} aria-label="Go to the plaza">
        <span className="map-pin-name">Plaza</span>
      </button>
      {others.map((o) => (
        <OtherMarker key={o.id} other={o} />
      ))}
      {you.level === null ? (
        <span className="map-you" style={{ left: pct(you.island.x), top: pct(you.island.y) }} role="img" aria-label="You are here">
          <YouArrow heading={you.heading} />
        </span>
      ) : (
        <span className="map-you map-you-inside" style={{ left: pct(hq.x), top: pct(hq.y) }} aria-hidden />
      )}
    </div>
  );
}

/** The player's marker: a round badge with an arrow that points the way the player faces. */
export function YouArrow({ heading }: { heading: number }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
      <circle className="map-you-disc" cx="12" cy="12" r="9.5" />
      <path className="map-you-arrow" d="M12 4.6 17 16.4 12 13.9 7 16.4z" transform={`rotate(${heading.toFixed(1)} 12 12)`} />
    </svg>
  );
}
