// The minimap: a round window on the island drawing, bottom left of the world, centred on the
// player (north up, the arrow turns with the player). Inside the HQ it says which floor. A click
// opens the full map in the tablet (M does the same).
//
// It moves with the player every frame through plain style writes, so it never re-renders.

import { towerFloorName } from "../departments/towerFloors";
import { levelPlace } from "../interior/specialFloors";
import { useEffect, useRef } from "react";
import { playerPose } from "../explore/Explorer";
import { hubUi } from "../hub/hubUi";
import { currentBuilding, isHq } from "../interior/building";
import { interiorSession } from "../interior/interiorStore";
import { IslandArtwork, YouArrow } from "./IslandMap";
import { projectWorld } from "./mapModel";
import { mapUi } from "./mapUi";
import "./map.css";

/** The drawing's size on screen, pixels: about 0.8 px a metre, so the window shows ~220 m. */
const ART_PX = 520;

export function Minimap() {
  const art = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLSpanElement>(null);
  const where = useRef<HTMLSpanElement>(null);
  const size = useRef(0);

  useEffect(() => {
    let raf = 0;
    let lastPlace = "";
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = art.current;
      if (!el) return;
      if (!size.current) size.current = el.parentElement?.clientWidth ?? 168;
      const half = size.current / 2;
      const p = projectWorld(playerPose.x, playerPose.z);
      el.style.transform = `translate3d(${(half - p.x * ART_PX).toFixed(1)}px, ${(half - p.y * ART_PX).toFixed(1)}px, 0)`;
      if (arrow.current) arrow.current.style.transform = `rotate(${(180 - (playerPose.yaw * 180) / Math.PI).toFixed(1)}deg)`;
      const current = currentBuilding();
      const building = isHq(current) ? "HQ" : current.name;
      // In a tower, its floors carry names: the studio's own, or a team's.
      const floorName = isHq(current) || interiorSession.level === 0 ? null : towerFloorName(current.id, interiorSession.level);
      const place = interiorSession.active ? `${building} · ${floorName ?? levelPlace(interiorSession.level)}` : "";
      if (place !== lastPlace && where.current) {
        lastPlace = place;
        where.current.textContent = place;
        where.current.hidden = !place;
      }
    };
    raf = requestAnimationFrame(tick);
    const onResize = () => void (size.current = 0);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <button
      type="button"
      className="mm"
      tabIndex={-1}
      title="Open the map (M)"
      aria-label="Minimap. Open the full map."
      onClick={(e) => {
        mapUi.warmUp();
        hubUi.open("map");
        e.currentTarget.blur();
      }}
    >
      <span className="mm-disc">
        <span className="mm-sea" aria-hidden />
        <span className="mm-art" ref={art} style={{ width: ART_PX, height: ART_PX }} aria-hidden>
          <IslandArtwork />
        </span>
        <span className="mm-you" aria-hidden>
          <span ref={arrow} className="mm-you-turn">
            <YouArrow heading={0} />
          </span>
        </span>
        <span className="mm-north" aria-hidden>
          N
        </span>
      </span>
      <span className="mm-where" ref={where} hidden />
      <span className="mm-key">
        <kbd>M</kbd> Map
      </span>
    </button>
  );
}
