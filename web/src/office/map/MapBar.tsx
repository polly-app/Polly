// The bar under the map: what is picked, in words, and the way to go there. A building offers its
// entrance and its lobby, a floor "Go to this floor", a person "Go to Iris", a spot "Go there".
// Enter with nothing else focused presses its main button.

import type { MutableRefObject } from "react";
import { Face } from "../hub/Face";
import type { BuildingEntry, Directory, FloorEntry } from "./directory";
import { placeText } from "./directory";
import { SpotIcon, type SpotPin } from "./IslandMap";
import { floorOf, STATE_SIGN } from "./mapModel";
import type { Sel } from "./MapSide";
import { BuildingTile } from "./MapSide";

type Props = {
  sel: Sel;
  stage: { kind: "island" } | { kind: "plan"; building: BuildingEntry; floor: FloorEntry };
  dir: Directory;
  spots: readonly SpotPin[];
  player: { building: string | null; level: number | null };
  face(agentId: string): string;
  goPlace(placeId: string): void;
  goPerson(agentId: string): void;
  /** Set to the bar's main action, for Enter. */
  goRef: MutableRefObject<(() => void) | null>;
  onClose(): void;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const Arrow = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
    <path d="M3.5 8h9M9 4.5 12.5 8 9 11.5" />
  </svg>
);

export function MapBar({ sel, stage, dir, spots, player, face, goPlace, goPerson, goRef, onClose }: Props) {
  let icon: React.ReactNode = null;
  let title = "";
  let sub = "";
  let tone: string | undefined;
  let main: { label: string; run: () => void; disabled?: boolean } | null = null;
  let second: { label: string; run: () => void } | null = null;

  if (sel.kind === "spot") {
    const s = spots.find((x) => x.id === sel.id);
    if (s) {
      icon = (
        <span className="map-bar-icon">
          <SpotIcon id={s.id} />
        </span>
      );
      title = s.label;
      sub = s.detail;
      main = { label: "Go there", run: () => goPlace(s.id) };
    }
  } else if (sel.kind === "building") {
    const b = dir.buildings.find((x) => x.id === sel.id);
    if (b) {
      icon = <BuildingTile b={b} />;
      title = b.name;
      sub = b.kind === "vacant" ? b.detail : [plural(b.floors.length, "floor", "floors"), b.people ? plural(b.people, "person", "people") : "Nobody inside", b.needs ? `${b.needs} need you` : ""].filter(Boolean).join(" · ");
      tone = b.needs ? "warn" : undefined;
      if (b.kind === "vacant") main = { label: "Go to entrance", run: () => goPlace(b.entranceId) };
      else {
        main = { label: b.enterable ? "Go inside" : "Still moving in", run: () => goPlace(floorOf(b.id, 0)), disabled: !b.enterable };
        second = { label: "Entrance", run: () => goPlace(b.entranceId) };
      }
    }
  } else if (sel.kind === "floor" && stage.kind === "plan") {
    const { building: b, floor: f } = stage;
    const mine = player.building === b.id && player.level === f.level;
    icon = <span className="map-bar-badge">{f.badge}</span>;
    title = f.name;
    sub = [b.name, f.people.length ? plural(f.people.length, "person", "people") : "Nobody here", f.needs ? `${f.needs} need you` : ""].filter(Boolean).join(" · ");
    tone = f.needs ? "warn" : undefined;
    main = mine ? { label: "You are here", run: () => {}, disabled: true } : { label: "Go to this floor", run: () => goPlace(f.placeId), disabled: !b.enterable };
  } else if (sel.kind === "person") {
    const p = dir.byId.get(sel.agentId);
    if (p) {
      icon = <Face avatar={face(p.agentId)} size="sm" />;
      title = p.name;
      const status = p.state === "needs_you" || p.state === "stuck" || p.state === "offline" ? STATE_SIGN[p.state].label : "";
      sub = [p.role === p.name ? "" : p.role, placeText(p), status].filter(Boolean).join(" · ");
      tone = p.state === "needs_you" ? "warn" : p.state === "stuck" ? "bad" : undefined;
      main = p.dimmed ? { label: "Can't go there", run: () => {}, disabled: true } : { label: `Go to ${p.name.length <= 14 ? p.name : p.name.split(" ")[0]}`, run: () => goPerson(p.agentId) };
      if (p.dimmed && p.reason) sub = p.reason;
    }
  }

  goRef.current = main && !main.disabled ? main.run : null;
  if (!main) return null;

  return (
    <div className="map-bar" data-no-pan role="region" aria-label="Picked on the map">
      {icon}
      <div className="map-bar-text">
        <span className="map-bar-title">{title}</span>
        <span className="map-bar-sub" data-tone={tone}>
          {sub}
        </span>
      </div>
      <div className="map-bar-actions">
        {second && (
          <button type="button" className="map-btn" tabIndex={-1} onClick={second.run}>
            {second.label}
          </button>
        )}
        <button type="button" className="map-btn" data-primary={!main.disabled || undefined} tabIndex={-1} disabled={main.disabled} onClick={main.run}>
          {main.label}
          {!main.disabled && <Arrow />}
        </button>
        <button type="button" className="map-bar-close" tabIndex={-1} onClick={onClose} aria-label="Clear" title="Clear">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
    </div>
  );
}
