// The floor tablet: opens when the player stands in the lift cabin and lists the floors, highest
// first (CEO office, Amenity floor when listed, office floors, lobby). A click or a key picks a
// floor: the current one just closes the tablet, any other starts a ride.
//
// Keys are matched by `KeyboardEvent.code` in a capture-phase handler (see tabletKeys.ts). Only
// handled keys call `preventDefault`. While the tablet is open the mouse is released so the
// cursor can click it; it is armed again when the tablet closes, except on Escape.

import { useEffect, useMemo, useRef } from "react";
import { armMouseLook, releaseMouse } from "../explore/input";
import { useAmenity } from "./amenityStore";
import { primeDing } from "./ding";
import { useDeskState } from "./deskStore";
import { floorDetail, floorLabel, floorSummary } from "./floorLabel";
import { interiorStore, useInterior, liftLevels } from "./interiorStore";
import { useRoster } from "./roster";
import { useTeamFloorNames } from "../teams/floorNames";
import { useTowerPlan } from "../departments/towerFloors";
import { isOfficeLevel } from "./officeLevels";
import { tabletEntries } from "./tabletEntries";
import { currentBuilding, isHq } from "./building";
import { tabletKey } from "./tabletKeys";
import { decideSelection } from "./tabletState";
import { levelBadge, levelMark } from "./specialFloors";
import { useTheme } from "./themeStore";
import "./tablet.css";

const isEditable = (el: Element | null): boolean =>
  !!el && ((el as HTMLElement).isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** The level of the tablet entry that has focus, or null. */
function focusedEntryLevel(): number | null {
  const el = document.activeElement;
  const entry = el instanceof HTMLElement ? el.closest<HTMLElement>("[data-level]") : null;
  return entry ? Number(entry.dataset.level) : null;
}

export function Tablet() {
  const { active, level, tablet, floors, newFloors, dollhouse, building } = useInterior();
  const amenity = useAmenity();
  const roster = useRoster();
  const teamNames = useTeamFloorNames();
  const { assignment } = useDeskState();
  const theme = useTheme();
  const towerPlan = useTowerPlan(currentBuilding().deptId);
  // The Dollhouse looks down on the floor from outside the lift: no tablet there.
  const shown = active && tablet.shown && !dollhouse;

  const entries = useMemo(() => {
    const b = currentBuilding();
    // A department's tower: its own floors under its name, then its teams' floors under theirs.
    if (!isHq(b)) {
      const floorOf = (l: number) => towerPlan?.floors.find((f) => f.level === l);
      const seated = (l: number) => [...(towerPlan?.seats.values() ?? [])].filter((s) => s.level === l).length;
      return tabletEntries([], [], level, (l) => (l === 0 ? "Lobby" : (floorOf(l)?.name ?? b.name)), false, liftLevels([], false, level)).map((e) => {
        const n = seated(e.level);
        const people = n === 0 ? "" : `${n} ${n === 1 ? "agent" : "agents"}`;
        return { ...e, detail: e.level === 0 ? "Front doors" : floorOf(e.level)?.teamId ? ["Team floor", people].filter(Boolean).join(" · ") : people || "Studio floor" };
      });
    }
    return tabletEntries(floors, newFloors, level, (l) => floorLabel(l, roster, assignment, teamNames, floors), amenity).map((e) => ({
      ...e,
      detail: isOfficeLevel(e.level) ? floorDetail(floorSummary(e.level, roster, assignment)) : e.level === 0 ? "Reception" : "",
    }));
    // `building`: the list is the current building's.
  }, [floors, newFloors, level, roster, assignment, amenity, teamNames, building, towerPlan]);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const list = useRef<HTMLUListElement>(null);
  const wasShown = useRef(false);
  const closedByEscape = useRef(false);

  /** A floor was chosen, by click or key. */
  const choose = (target: number) => {
    primeDing(); // inside a user gesture, so the tick sound is allowed later
    const here = interiorStore.get().level;
    if (decideSelection(here, target) === "dismiss") {
      interiorStore.tabletEvent("dismiss");
      return;
    }
    // A refused ride (the Amenity floor, when it is off and the player is elsewhere) leaves the tablet as it is.
    interiorStore.startRide(target);
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;

  // Mouse: free while the tablet is open, armed again when it closes (not after Escape).
  useEffect(() => {
    if (shown && !wasShown.current) {
      releaseMouse(true);
      list.current?.querySelector<HTMLElement>('[data-current="true"]')?.focus({ preventScroll: true });
    } else if (!shown && wasShown.current) {
      if (!closedByEscape.current) armMouseLook();
      closedByEscape.current = false;
    }
    wasShown.current = shown;
  }, [shown]);

  // Keys, while open.
  useEffect(() => {
    if (!shown) return;
    const onDown = (e: KeyboardEvent) => {
      const focus = document.activeElement;
      const onEntry = focus instanceof HTMLElement && !!focus.closest("[data-level]");
      const result = tabletKey(
        { code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, focusedLevel: focusedEntryLevel() },
        entriesRef.current,
        isEditable(e.target as Element | null) || isEditable(focus),
      );
      if (e.code === "Space" && onEntry) {
        // A focused button would be "clicked" by Space (and the player would jump): neither.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!result.handled) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || !result.action) return;
      if (result.action.kind === "close") {
        closedByEscape.current = true;
        interiorStore.tabletEvent("dismiss");
      } else chooseRef.current(result.action.level);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && document.activeElement instanceof HTMLElement && document.activeElement.closest("[data-level]")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, [shown]);

  if (!shown) return null;
  const here = entries.find((e) => e.current);
  return (
    <aside className="tablet" role="dialog" aria-label="Floors" data-theme={theme}>
      <span className="tablet-screw" data-at="tl" aria-hidden />
      <span className="tablet-screw" data-at="tr" aria-hidden />
      <span className="tablet-screw" data-at="bl" aria-hidden />
      <span className="tablet-screw" data-at="br" aria-hidden />
      <div className="tablet-display" aria-hidden>
        <span className="tablet-display-mark">{here ? levelMark(here.level) : ""}</span>
        <span className="tablet-display-name">{here?.label ?? ""}</span>
      </div>
      <h2 className="tablet-title">Select a floor</h2>
      <ul className="tablet-list" ref={list}>
        {entries.map((e) => (
          <li key={e.level}>
            <button
              type="button"
              className="tablet-entry"
              data-level={e.level}
              data-current={e.current}
              aria-label={e.name}
              aria-current={e.current ? "location" : undefined}
              onClick={(ev) => {
                choose(e.level);
                ev.currentTarget.blur();
              }}
            >
              <span className="tablet-button" data-long={levelBadge(e.level).length > 2 || undefined}>
                <span className="tablet-num">{levelBadge(e.level)}</span>
              </span>
              <span className="tablet-plate">
                <span className="tablet-label">{e.label}</span>
                {(e.detail || e.current) && (
                  <span className="tablet-detail">
                    {e.current && <span className="tablet-here">You are here</span>}
                    {e.current && e.detail && " · "}
                    {e.detail}
                  </span>
                )}
              </span>
              {e.isNew && <span className="tablet-new">New</span>}
              {e.key && <kbd className="tablet-key">{e.key}</kbd>}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
