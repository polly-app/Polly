// The island, drawn flat as a map: water by depth, the beach and its surf line, grass, tree
// canopy with its shade, roads with their kerbs and centre lines, the plaza, every tower with its
// roof, and the HQ in the middle. Its shapes come from the world's own data (islandArt.ts), so it
// matches the island. On top, in plain pixels so they keep their size at any zoom: the HQ's card
// (who is inside and who needs you), the towers (named when a department has moved in), the
// plaza, other people and the player. The window pans and zooms (MapViewport).

import { memo, type ReactNode, useMemo } from "react";
import { useDepartments } from "../departments/departmentStore";
import { PLOTS } from "../departments/plots";
import { Face } from "../hub/Face";
import { ART_SIZE, islandArt } from "./islandArt";
import { ISLAND_HALF, type MapPoint, projectWorld } from "./mapModel";
import { isRiding, scooterAway } from "../explore/ride/rideController";
import { mine } from "../explore/ride/scooterState";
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
      <path className="map-art-reef" d={art.reef} />
      <path className="map-art-surf" d={art.sand} />
      <path className="map-art-sand" d={art.sand} />
      <path className="map-art-grass" d={art.grass} />
      <g className="map-art-woods-shade" transform="translate(2.5 4)">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x} cy={w.y} r={w.r} />
        ))}
      </g>
      <g className="map-art-woods">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x} cy={w.y} r={w.r} />
        ))}
      </g>
      <g className="map-art-woods-lit">
        {art.woods.map((w, i) => (
          <circle key={i} cx={w.x - w.r * 0.3} cy={w.y - w.r * 0.32} r={w.r * 0.42} />
        ))}
      </g>
      <g className="map-art-road-edge">
        {art.roads.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.width + 4} />
        ))}
      </g>
      <g className="map-art-road">
        {art.roads.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.width} />
        ))}
      </g>
      <g className="map-art-road-line">
        {art.roads
          .filter((r) => r.main)
          .map((r, i) => (
            <path key={i} d={r.d} />
          ))}
      </g>
      <circle className="map-art-plaza" cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r} />
      <circle className="map-art-plaza-ring" cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r * 0.78} />
      <circle className="map-art-plaza-ring" cx={art.plaza.x} cy={art.plaza.y} r={art.plaza.r * 0.56} />
      <g className="map-art-lot-shadows" transform="translate(4 7)">
        {art.lots.map((l, i) => lot(l, "points", i))}
      </g>
      <g className="map-art-lots">{art.lots.map((l, i) => lot(l, "points", i, tints[i]))}</g>
      <g className="map-art-roofs">{art.lots.map((l, i) => lot(l, "roof", i, tints[i]))}</g>
      <polygon className="map-art-hq-shadow" points={art.hq.points} transform="translate(5 9)" />
      <polygon className="map-art-hq" points={art.hq.points} />
      <polygon className="map-art-hq-roof" points={art.hq.roof} />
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

/** A hollow ring with the person's initial: a person, not an agent and not the player's arrow. */
export function OtherMarker({ other, style }: { other: Other; style?: React.CSSProperties }) {
  return (
    <span className="map-peer" style={style ?? { left: pct(other.at.x), top: pct(other.at.y) }} role="img" aria-label={other.name} title={other.name}>
      {other.initial}
    </span>
  );
}

/** What the HQ's card says. */
export type HqSummary = { people: number; floors: number; needs: number; faces: readonly string[] };

type Props = {
  you: You;
  others?: readonly Other[];
  plaza: MapPoint;
  hq: MapPoint;
  summary: HqSummary;
  onPlace(placeId: string): void;
  /** A drag or zoom started. */
  onMove?(): void;
  /** The legend, in the window's corner. */
  legend?: ReactNode;
};

const ACCENTS = new Set(["purple", "lilac", "blue", "lime", "yellow"]);

export function IslandMap({ you, others = [], plaza, hq, summary, onPlace, onMove, legend }: Props) {
  const art = islandArt();
  const { data } = useDepartments();

  // The towers, with the department that moved in, if any.
  const towers = useMemo(() => {
    const byPlot = new Map(Object.values(data.departments).map((d) => [d.plotId, d]));
    return PLOTS.map((plot, i) => {
      const lot = art.lots[i];
      const dept = byPlot.get(plot.id) ?? null;
      const kind = dept ? data.kinds.find((k) => k.id === dept.kindId) : undefined;
      const accent = kind && ACCENTS.has(kind.look.accent) ? kind.look.accent : "purple";
      return { plot, at: { x: lot.cx / ART_SIZE, y: lot.cy / ART_SIZE }, reach: lot.reach / ART_SIZE, dept, accent, kind: kind?.name ?? "" };
    });
  }, [art, data.departments, data.kinds]);
  const tints = useMemo(() => {
    const out: Record<number, string> = {};
    towers.forEach((t, i) => {
      if (t.dept) out[i] = t.accent;
    });
    return out;
  }, [towers]);
  const drawing = useMemo(() => <IslandArtwork tints={tints} />, [tints]);
  const hqReach = art.hq.reach / ART_SIZE;
  const locate = you.level === null ? you.island : hq;
  let deptNav = 2;

  return (
    <MapViewport
      className="map-island"
      label="The island"
      fit={1.06}
      maxZoom={5}
      metres={2 * ISLAND_HALF}
      art={drawing}
      locate={locate}
      onMove={onMove}
      corner={legend}
      pins={(place, zoom, span) => {
        const hqAt = place(hq);
        const hqPx = hqReach * span;
        return (
          <>
            {towers.map((t) => {
              const at = place(t.at);
              const r = Math.max(t.reach * span, 9);
              const name = t.dept ? t.dept.name : "Vacant tower";
              const residents = t.dept ? t.dept.residentIds.length : 0;
              return (
                <div key={t.plot.id} className="map-tower-wrap" style={{ left: at.left, top: at.top }}>
                  <button
                    type="button"
                    className="map-tower"
                    data-dept={t.dept ? true : undefined}
                    data-accent={t.dept ? t.accent : undefined}
                    data-nav={t.dept ? `0:${deptNav++}` : undefined}
                    tabIndex={-1}
                    style={{ width: r * 2, height: r * 2 }}
                    onClick={() => onPlace(`tower:${t.plot.id}`)}
                    aria-label={`${name}, ${t.plot.name}. Go to its entrance.`}
                  />
                  <span className="map-tip" role="tooltip" style={{ bottom: r + 10 }}>
                    <b>{name}</b>
                    <span>{t.dept ? [t.kind === name ? "Department" : t.kind, residents ? `${residents} ${residents === 1 ? "resident" : "residents"}` : ""].filter(Boolean).join(" · ") : "No department yet"}</span>
                    <span className="map-tip-faint">{t.plot.name}</span>
                    <span className="map-tip-go">Click to go to its entrance</span>
                  </span>
                  {(t.dept || zoom >= 2.6) && (
                    <span className="map-label" data-quiet={t.dept ? undefined : true} style={{ top: r + 4 }}>
                      {t.dept ? t.dept.name : "Vacant"}
                    </span>
                  )}
                </div>
              );
            })}

            <div className="map-tower-wrap" style={{ left: place(plaza).left, top: place(plaza).top }}>
              <button type="button" className="map-place" data-nav="0:1" tabIndex={-1} onClick={() => onPlace("plaza")} aria-label="Go to the plaza">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <circle cx="8" cy="8" r="5.5" />
                  <circle cx="8" cy="8" r="2" />
                </svg>
                Plaza
              </button>
              <span className="map-tip" role="tooltip" style={{ bottom: 20 }}>
                <b>Plaza</b>
                <span>Where everyone arrives</span>
                <span className="map-tip-go">Click to go there</span>
              </span>
            </div>

            {scooterAway() && !isRiding() && (
              // Where the player left their scooter (away from the dock).
              <span className="map-place map-scooter" style={place(projectWorld(mine.pose.x, mine.pose.z))} role="img" aria-label="Your scooter">
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                  <circle cx="3.5" cy="12" r="2" />
                  <circle cx="12.5" cy="12" r="2" />
                  <path d="M3.5 12h7.5L10 3h-2.5" />
                </svg>
                Scooter
              </span>
            )}
            {others.map((o) => (
              <OtherMarker key={o.id} other={o} style={place(o.at)} />
            ))}
            {you.level === null ? (
              <span className="map-you" style={place(you.island)} role="img" aria-label="You are here">
                <YouArrow heading={you.heading} />
              </span>
            ) : (
              <span className="map-you-inside" style={{ ...hqAt, width: hqPx * 2 + 14, height: hqPx * 2 + 14 }} aria-hidden />
            )}

            <button
              type="button"
              className="map-hq"
              data-nav="0:0"
              data-alert={summary.needs > 0 || undefined}
              tabIndex={-1}
              style={{ left: hqAt.left, top: hqAt.top - hqPx - 12 }}
              onClick={() => onPlace("floor:0")}
              aria-label={`Polly HQ, ${summary.people} ${summary.people === 1 ? "person" : "people"} inside${summary.needs ? `, ${summary.needs} need you` : ""}. Go to the lobby.`}
              title="Go to the lobby"
            >
              <span className="map-hq-text">
                <span className="map-hq-title">
                  Polly HQ
                  {you.level !== null && <span className="map-hq-you">You</span>}
                </span>
                <span className="map-hq-sub">
                  {summary.people ? `${summary.people} ${summary.people === 1 ? "person" : "people"}` : "Nobody inside"} · {summary.floors} {summary.floors === 1 ? "floor" : "floors"}
                </span>
                {summary.needs > 0 && <span className="map-hq-alert">{summary.needs} {summary.needs === 1 ? "needs" : "need"} you</span>}
              </span>
              {summary.faces.length > 0 && (
                <span className="map-faces" aria-hidden>
                  {summary.faces.slice(0, 3).map((f, i) => (
                    <Face key={i} avatar={f} size="xs" />
                  ))}
                  {summary.people > 3 && <span className="map-faces-more">+{summary.people - 3}</span>}
                </span>
              )}
            </button>
          </>
        );
      }}
    />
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
