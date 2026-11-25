// The tablet's Map tab: a big map (the island, or a floor's plan in any building) and a sidebar to
// find anywhere and anyone. A click on the map or in the lists picks something: the map shows it,
// and the bar under the map says what it is with a Go button. Quick trips (the Chief of Staff,
// who needs you, where the office starts, the HQ's entrance, the plaza) go in one click; a double
// click on the map, Go on a row, or Enter goes too. Mounted only while the tab shows; it follows
// the stores, and reads the player's and the agents' live positions ten times a second.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDepartments } from "../departments/departmentStore";
import { playerPose } from "../explore/Explorer";
import { isRiding, scooterAway } from "../explore/ride/rideController";
import { mine as myScooter } from "../explore/ride/scooterState";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent } from "../hub/contract";
import { Face } from "../hub/Face";
import { useEscape } from "../hub/escape";
import { useHub } from "../hub/hubStore";
import { amenityListed } from "../interior/amenity";
import { useAmenity } from "../interior/amenityStore";
import { currentBuilding, isHq } from "../interior/building";
import { useDeskState } from "../interior/deskStore";
import { worldToLocal, worldYawToLocal } from "../interior/hqFrame";
import { interiorSession, useInterior } from "../interior/interiorStore";
import { useRoster } from "../interior/roster";
import { peers as sharedPeers } from "../multiplayer/session";
import { useTeams } from "../teams/teamsStore";
import type { DotHandlers } from "./AgentDot";
import { type BuildingEntry, buildDirectory, type FloorEntry, type Person, placeText } from "./directory";
import { FloorPlan } from "./FloorPlan";
import { IslandMap, type IslandPick, type SpotPin, type You, YouArrow } from "./IslandMap";
import { MapBar } from "./MapBar";
import { MAP_KEY, NEXT_NEED_KEY } from "./mapKeys";
import { buildMap, type Dot, type MapPoint, projectFloor, projectWorld, type Seat, type SpotId, STATE_SIGN } from "./mapModel";
import { mapNav } from "./mapNav";
import { MapSide, type Sel } from "./MapSide";
import { chiefIdOf, collectAgents, collectAsks, collectFloors, collectLive, collectPeers, collectSeats, collectTeams, type PeerMarker, sameLive, samePeers } from "./mapSources";
import { mapUi, useMapUi } from "./mapUi";
import { orderedNeeds } from "./nextNeed";
import { goToNextNeed } from "./nextNeedAction";
import { hqEntranceSpot, plazaSpot, spawnSpot } from "./spots";
import { StateSign } from "./StateSign";
import { teleportTo } from "./teleport";
import { towerSpotOf } from "../departments/towerFloors";
import "./map.css";

/** How often the player's and the agents' live positions are read while the map is open, ms. */
const LIVE_MS = 100;
/** The card needs about this much room above a dot, px; with less it opens below. */
const CARD_ROOM = 150;

const STATES = ["needs_you", "stuck", "working", "idle", "offline"] as const;

/** Degrees clockwise from up on a drawing (x right, z down) for a yaw whose forward is (sin, cos). */
const heading = (yaw: number) => 180 - (yaw * 180) / Math.PI;

type Player = { building: string | null; level: number | null; x: number; z: number; yaw: number; scooter: { x: number; z: number } | null };

/** The player (and their parked scooter), rounded so standing still changes nothing. */
function readPlayer(): Player {
  const q = (v: number, step: number) => Math.round(v / step) * step;
  const inside = interiorSession.active;
  const b = currentBuilding();
  const away = scooterAway() && !isRiding();
  return {
    building: inside ? (isHq(b) ? "hq" : b.id.split(":")[0]) : null,
    level: inside ? interiorSession.level : null,
    x: q(playerPose.x, inside ? 0.25 : 1),
    z: q(playerPose.z, inside ? 0.25 : 1),
    yaw: q(playerPose.yaw, Math.PI / 36),
    scooter: away ? { x: q(myScooter.pose.x, 1), z: q(myScooter.pose.z, 1) } : null,
  };
}
const samePlayer = (a: Player, b: Player) =>
  a.building === b.building && a.level === b.level && a.x === b.x && a.z === b.z && a.yaw === b.yaw && a.scooter?.x === b.scooter?.x && a.scooter?.z === b.scooter?.z;

/** World metres to a tower's own frame (the inverse of `lotPoint`). */
function towerLocal(lot: { x: number; z: number; ry: number }, x: number, z: number): [number, number] {
  const c = Math.cos(lot.ry);
  const s = Math.sin(lot.ry);
  const dx = x - lot.x;
  const dz = z - lot.z;
  return [c * dx - s * dz, s * dx + c * dz];
}

/** Where `el` is inside `root`, from layout offsets (the tablet's screen is transformed, so not from client rects). */
function offsetIn(el: HTMLElement, root: HTMLElement): { x: number; y: number; w: number; h: number } {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== root) {
    x += node.offsetLeft - (node === el ? 0 : node.scrollLeft);
    y += node.offsetTop - (node === el ? 0 : node.scrollTop);
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

type Card = { agentId: string; x: number; y: number; below: boolean };

export function MapTab() {
  const { data, status } = useHub();
  const roster = useRoster();
  const desks = useDeskState();
  const teams = useTeams();
  const interior = useInterior();
  const amenity = useAmenity();
  const departments = useDepartments().data;
  const avatarOf = useAgentAvatars();
  const { going } = useMapUi();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => mapUi.warmUp(), []);

  // --- The model -------------------------------------------------------------------------------
  const chiefId = chiefIdOf(data);
  const agents = useMemo(() => collectAgents(data, roster, teams), [data, roster, teams]);
  const seats = useMemo(() => collectSeats(agents, desks.assignment, interior.seed, chiefId), [agents, desks.assignment, interior.seed, chiefId]);
  const floors = useMemo(
    () => collectFloors(interior.floors, amenityListed(amenity, interior.active ? interior.level : 0), roster, desks.assignment, teams),
    [interior.floors, interior.active, interior.level, amenity, roster, desks.assignment, teams],
  );

  // Live positions: read at a low rate, kept only when something moved.
  const [live, setLive] = useState<Record<string, Seat>>(() => collectLive(agents, chiefId));
  const [player, setPlayer] = useState<Player>(readPlayer);
  const [others, setOthers] = useState<PeerMarker[]>(() => collectPeers(sharedPeers.values()));
  useEffect(() => {
    const read = () => {
      setOthers((was) => {
        const now = collectPeers(sharedPeers.values());
        return samePeers(was, now) ? was : now;
      });
      setLive((was) => {
        const now = collectLive(agents, chiefId);
        return sameLive(was, now) ? was : now;
      });
      setPlayer((was) => {
        const now = readPlayer();
        return samePlayer(was, now) ? was : now;
      });
    };
    read();
    const timer = setInterval(read, LIVE_MS);
    return () => clearInterval(timer);
  }, [agents, chiefId]);

  const model = useMemo(
    () => buildMap({ agents, teams: collectTeams(teams), asks: collectAsks(data), floors, seats, live, away: new Set(agents.filter((a) => towerSpotOf(a.id) !== null).map((a) => a.id)) }),
    // Tower seats follow the departments and the teams.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agents, teams, data, floors, seats, live, departments],
  );
  const hqDoor = useMemo(() => {
    const at = hqEntranceSpot();
    return projectWorld(at.x, at.z);
  }, []);
  const currentId = player.building === null ? "" : currentBuilding().id;
  const dir = useMemo(() => buildDirectory({ model, departments, teams: teams.teams, live, current: currentId, hqDoor }), [model, departments, teams.teams, live, currentId, hqDoor]);
  const buildingOf = useCallback((id: string) => dir.buildings.find((b) => b.id === id), [dir]);

  // --- Spots on the island ---------------------------------------------------------------------
  const fixed = useMemo(() => {
    const spawn = spawnSpot();
    const plaza = plazaSpot();
    return [
      { id: "spawn", label: "Start point", detail: "Where the office begins", at: projectWorld(spawn.x, spawn.z) },
      { id: "plaza", label: "Plaza", detail: "The main path, facing the HQ", at: projectWorld(plaza.x, plaza.z) },
    ] satisfies SpotPin[];
  }, []);
  const spots: SpotPin[] = useMemo(
    () => (player.scooter ? [...fixed, { id: "scooter", label: "Your scooter", detail: "Where you left it", at: projectWorld(player.scooter.x, player.scooter.z) }] : fixed),
    [fixed, player.scooter],
  );

  // --- Faces -----------------------------------------------------------------------------------
  const faces = useMemo(() => {
    const known = new Map(data.agents.map((a) => [a.id, a]));
    const looks = new Map(roster.map((r) => [r.id, r.appearance ?? ""]));
    return (agentId: string) => avatarOf(known.get(agentId) ?? ({ id: agentId, appearance: looks.get(agentId) ?? "" } as Agent));
    // `avatarOf` is a new function every render; what it returns only changes with these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.agents, roster]);

  // --- What is picked --------------------------------------------------------------------------
  const [sel, setSel] = useState<Sel>(() => (player.building && player.level !== null ? { kind: "floor", building: player.building, level: player.level } : { kind: "island" }));
  const [tab, setTab] = useState<"places" | "people">("places");
  const [lit, setLit] = useState<string | null>(null);

  // What the map shows for the pick: the island, or one floor of one building.
  const stage = useMemo((): { kind: "island" } | { kind: "plan"; building: BuildingEntry; floor: FloorEntry } => {
    const plan = (buildingId: string | null, level: number | null) => {
      const b = buildingId ? buildingOf(buildingId) : undefined;
      const f = b?.floors.find((x) => x.level === level);
      return b && f && b.interior ? ({ kind: "plan", building: b, floor: f } as const) : null;
    };
    if (sel.kind === "floor") return plan(sel.building, sel.level) ?? { kind: "island" };
    if (sel.kind === "person") {
      const p = dir.byId.get(sel.agentId);
      return (p && plan(p.building, p.floor)) ?? { kind: "island" };
    }
    return { kind: "island" };
  }, [sel, dir, buildingOf]);

  // A pick that is gone (a studio moved out, someone left): back to the island.
  useEffect(() => {
    const gone = (sel.kind === "building" && !buildingOf(sel.id)) || (sel.kind === "floor" && stage.kind === "island") || (sel.kind === "person" && !dir.byId.has(sel.agentId)) || (sel.kind === "spot" && !spots.some((s) => s.id === sel.id));
    if (gone) setSel({ kind: "island" });
  }, [sel, stage, dir, spots, buildingOf]);

  const islandPick: IslandPick | null = sel.kind === "building" ? { kind: "building", id: sel.id } : sel.kind === "spot" ? { kind: "spot", id: sel.id } : null;
  const islandFocus = useMemo(() => {
    if (sel.kind === "building") {
      const b = buildingOf(sel.id);
      if (b) return { key: `b:${b.id}`, at: b.at, zoom: b.kind === "hq" ? 3.2 : 3 };
    }
    if (sel.kind === "spot") {
      const s = spots.find((x) => x.id === sel.id);
      if (s) return { key: `s:${s.id}`, at: s.at, zoom: 3.6 };
    }
    return { key: "home", at: null, zoom: 1 };
  }, [sel, spots, buildingOf]);

  // --- The player on the map -------------------------------------------------------------------
  const you: You = useMemo(() => ({ building: player.building, island: projectWorld(player.x, player.z), heading: heading(player.yaw) }), [player]);
  const youOnPlan = useMemo(() => {
    if (stage.kind !== "plan" || player.building !== stage.building.id || player.level !== stage.floor.level || !stage.building.interior) return null;
    const b = stage.building.interior;
    const half = b.plates[0].half;
    if (player.building === "hq") {
      const [lx, lz] = worldToLocal(player.x, player.z);
      const plate = floors.find((f) => f.level === player.level);
      return { at: projectFloor(lx, lz, plate?.half ?? half) as MapPoint, heading: heading(worldYawToLocal(player.yaw)) };
    }
    const [lx, lz] = towerLocal(b.lot, player.x, player.z);
    return { at: projectFloor(lx, lz, half) as MapPoint, heading: heading(player.yaw - b.lot.ry) };
  }, [stage, player, floors]);
  const here = useMemo(() => {
    if (!player.building) return null;
    const b = buildingOf(player.building);
    const f = b?.floors.find((x) => x.level === player.level);
    return b ? { building: b, floor: f ?? null } : null;
  }, [player, buildingOf]);

  // Other people in a shared office: those in the HQ on its plans, everyone else on the island.
  const othersOnIsland = useMemo(() => others.filter((o) => o.level === null).map((o) => ({ id: o.id, name: o.name, initial: o.initial, at: projectWorld(o.x, o.z) })), [others]);
  const othersOnPlan = useMemo(() => {
    if (stage.kind !== "plan" || stage.building.id !== "hq") return [];
    const plate = floors.find((f) => f.level === stage.floor.level);
    if (!plate) return [];
    return others
      .filter((o) => o.level === stage.floor.level)
      .map((o) => {
        const [lx, lz] = worldToLocal(o.x, o.z);
        return { id: o.id, name: o.name, initial: o.initial, at: projectFloor(lx, lz, plate.half) as MapPoint };
      });
  }, [others, stage, floors]);

  // --- Going -----------------------------------------------------------------------------------
  const goPlace = useCallback((placeId: string) => void teleportTo({ kind: "place", placeId }), []);
  const goPerson = useCallback((agentId: string) => void teleportTo({ kind: "agent", agentId }), []);
  const nextNeed = useCallback(() => void goToNextNeed(), []);
  const pick = useCallback((next: Sel) => {
    setSel(next);
    setCard(null);
  }, []);

  // --- The card over a face on a plan ----------------------------------------------------------
  const [card, setCard] = useState<Card | null>(null);
  const facesRef = useRef(faces);
  facesRef.current = faces;
  const handlers: DotHandlers = useMemo(
    () => ({
      avatar: (id) => facesRef.current(id),
      onDot: (dot: Dot) => pick({ kind: "person", agentId: dot.agentId }),
      onGo: (dot: Dot) => goPerson(dot.agentId),
      onHover(dot, el) {
        const r = root.current;
        if (!dot || !el || !r) return setCard(null);
        const at = offsetIn(el, r);
        const below = at.y < CARD_ROOM;
        setCard({ agentId: dot.agentId, x: at.x, y: below ? at.y + at.h / 2 : at.y - at.h / 2, below });
      },
    }),
    [pick, goPerson],
  );
  const shown = card ? dir.byId.get(card.agentId) : undefined;
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = cardRef.current;
    const r = root.current;
    if (!el || !r || !card) return;
    const half = el.offsetWidth / 2;
    el.style.left = `${Math.min(Math.max(card.x, half + 8), r.clientWidth - half - 8)}px`;
  }, [card, shown]);

  // --- The bar's Go, for Enter with nothing focused --------------------------------------------
  const barGo = useRef<(() => void) | null>(null);

  // --- Keyboard: up and down through the sidebar, left to go back, Enter to go ----------------
  const back = useCallback(() => {
    setSel((s) => {
      if (s.kind === "floor") return { kind: "building", id: s.building };
      if (s.kind === "person") {
        const p = dir.byId.get(s.agentId);
        return p?.building ? { kind: "building", id: p.building } : { kind: "island" };
      }
      return { kind: "island" };
    });
  }, [dir]);
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(
    () =>
      mapNav.attach((action) => {
        const r = root.current;
        if (!r) return;
        const stops = [...r.querySelectorAll<HTMLElement>(".map-side [data-nav]")].filter((el) => !(el as HTMLButtonElement).disabled);
        const active = document.activeElement instanceof HTMLElement && stops.includes(document.activeElement) ? document.activeElement : null;
        if (action.kind === "go") {
          if (active) (active.querySelector<HTMLElement>("[data-go]") ?? active).click();
          else barGo.current?.();
          return;
        }
        if (action.dx < 0) return backRef.current();
        if (action.dx > 0) {
          if (active?.dataset.drill !== undefined) active.click();
          return;
        }
        const i = active ? stops.indexOf(active) : -1;
        const next = stops[i < 0 ? (action.dy > 0 ? 0 : stops.length - 1) : Math.min(Math.max(i + action.dy, 0), stops.length - 1)];
        next?.focus({ preventScroll: true });
        next?.scrollIntoView({ block: "nearest" });
      }),
    [],
  );

  // --- Search ----------------------------------------------------------------------------------
  const [query, setQuery] = useState("");
  useEscape(() => setQuery(""), query !== "");

  const waiting = orderedNeeds(data.approvals).length;
  const offline = status.source === "backend" && !status.online;
  const chief = chiefId ? (dir.byId.get(chiefId) ?? null) : null;

  const [legendOpen, setLegendOpen] = useState(false);
  const legend = (
    <div className="map-legend" data-open={legendOpen || undefined} data-no-pan>
      <button type="button" className="map-legend-toggle" tabIndex={-1} aria-expanded={legendOpen} onClick={() => setLegendOpen((o) => !o)} aria-label="What the signs mean" title="What the signs mean">
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
          <circle cx="8" cy="8" r="6" />
          <path d="M8 7.2v3.6M8 5h.01" />
        </svg>
      </button>
      {legendOpen && (
        <ul aria-label="What the signs mean">
          {STATES.map((st) => (
            <li key={st}>
              <StateSign state={st} size={13} />
              {st === "idle" ? "Free" : STATE_SIGN[st].label}
            </li>
          ))}
          <li>
            <span className="map-legend-you" aria-hidden>
              <YouArrow heading={0} />
            </span>
            You
          </li>
          <li>
            <span className="map-legend-peer" aria-hidden>
              A
            </span>
            Someone else here
          </li>
        </ul>
      )}
    </div>
  );

  // --- The stage's floor rail and path ---------------------------------------------------------
  const planBuilding = stage.kind === "plan" ? stage.building : null;
  const crumbs: { label: string; onClick: (() => void) | null }[] = [{ label: "Island", onClick: sel.kind === "island" ? null : () => pick({ kind: "island" }) }];
  const crumbBuilding = planBuilding ?? (sel.kind === "building" ? buildingOf(sel.id) : undefined);
  if (crumbBuilding) crumbs.push({ label: crumbBuilding.name, onClick: sel.kind === "building" ? null : () => pick({ kind: "building", id: crumbBuilding.id }) });
  if (stage.kind === "plan") crumbs.push({ label: stage.floor.name, onClick: sel.kind === "floor" ? null : () => pick({ kind: "floor", building: stage.building.id, level: stage.floor.level }) });
  if (sel.kind === "spot") crumbs.push({ label: spots.find((s) => s.id === sel.id)?.label ?? "", onClick: null });

  return (
    <div className="map-root" ref={root} data-going={going ? true : undefined}>
      <section className="map-stage" aria-label={stage.kind === "plan" ? `${stage.building.name}, ${stage.floor.name}` : "The island"}>
        {stage.kind === "plan" && stage.building.interior ? (
          <FloorPlan
            building={stage.building.interior}
            level={stage.floor.level}
            seed={interior.seed}
            dots={stage.floor.people}
            you={youOnPlan}
            others={othersOnPlan}
            handlers={handlers}
            picked={sel.kind === "person" ? sel.agentId : null}
            lit={lit}
            onMove={() => setCard(null)}
            legend={legend}
          />
        ) : (
          <IslandMap
            you={you}
            others={othersOnIsland}
            buildings={dir.buildings}
            spots={spots}
            picked={islandPick}
            focus={islandFocus}
            hqFaces={(buildingOf("hq")?.floors ?? []).flatMap((f) => f.people).slice(0, 3).map((p) => faces(p.agentId))}
            onPick={(p) => {
              setTab("places");
              pick(p.kind === "building" ? { kind: "building", id: p.id } : { kind: "spot", id: p.id });
            }}
            onGo={goPlace}
            onMove={() => setCard(null)}
            legend={legend}
          />
        )}

        <nav className="map-crumbs" aria-label="Where the map is" data-no-pan>
          {crumbs.map((c, i) => (
            <span key={i} className="map-crumb-item">
              {i > 0 && (
                <svg className="map-crumb-sep" viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path d="M6 3.5 10.5 8 6 12.5" />
                </svg>
              )}
              {c.onClick ? (
                <button type="button" className="map-crumb" tabIndex={-1} onClick={c.onClick}>
                  {i === 0 && <IslandGlyph />}
                  {c.label}
                </button>
              ) : (
                <span className="map-crumb" data-current>
                  {i === 0 && <IslandGlyph />}
                  {c.label}
                </span>
              )}
            </span>
          ))}
        </nav>

        {planBuilding && stage.kind === "plan" && (
          <div className="map-rail" role="tablist" aria-label={`Floors of ${planBuilding.name}`} data-no-pan>
            {planBuilding.floors.map((f) => {
              const on = f.level === stage.floor.level;
              const mine = player.building === planBuilding.id && player.level === f.level;
              return (
                <button
                  key={f.level}
                  type="button"
                  role="tab"
                  tabIndex={-1}
                  className="map-rail-floor"
                  aria-selected={on}
                  data-here={mine || undefined}
                  data-alert={f.needs > 0 || undefined}
                  onClick={() => pick({ kind: "floor", building: planBuilding.id, level: f.level })}
                  aria-label={`${f.name}${f.people.length ? `, ${f.people.length} ${f.people.length === 1 ? "person" : "people"}` : ""}${mine ? ", you are here" : ""}`}
                  title={`${f.name}${f.people.length ? ` · ${f.people.length} ${f.people.length === 1 ? "person" : "people"}` : ""}${mine ? " · You are here" : ""}`}
                >
                  <span className="map-rail-badge">{f.badge}</span>
                </button>
              );
            })}
          </div>
        )}

        <MapBar
          sel={sel}
          stage={stage}
          dir={dir}
          spots={spots}
          player={{ building: player.building, level: player.level }}
          face={faces}
          goPlace={goPlace}
          goPerson={goPerson}
          goRef={barGo}
          onClose={() => pick(sel.kind === "person" || sel.kind === "floor" ? (stage.kind === "plan" ? { kind: "floor", building: stage.building.id, level: stage.floor.level } : { kind: "island" }) : { kind: "island" })}
        />
      </section>

      <MapSide
        dir={dir}
        sel={sel}
        tab={tab}
        setTab={setTab}
        query={query}
        setQuery={setQuery}
        pick={pick}
        back={back}
        spots={spots}
        here={here}
        chief={chief}
        waiting={waiting}
        offline={offline}
        face={faces}
        goPlace={goPlace}
        goPerson={goPerson}
        nextNeed={nextNeed}
        setLit={setLit}
      />

      <footer className="hub-keys map-keys">
        <span>
          <kbd className="hub-kbd">↑</kbd>
          <kbd className="hub-kbd">↓</kbd> choose
        </span>
        <span>
          <kbd className="hub-kbd">↵</kbd> go there
        </span>
        <span>
          <kbd className="hub-kbd">←</kbd> back
        </span>
        <span>
          <kbd className="hub-kbd">/</kbd> search
        </span>
        <span>
          <kbd className="hub-kbd">{NEXT_NEED_KEY}</kbd> who needs you
        </span>
        <span>double-click the map to go</span>
        <span>
          <kbd className="hub-kbd">{MAP_KEY}</kbd> close
        </span>
      </footer>

      {card && shown && (
        <div ref={cardRef} className="map-card" data-below={card.below || undefined} style={{ left: card.x, top: card.y }} role="status">
          <Face avatar={faces(shown.agentId)} size="md" />
          <div className="map-card-text">
            <span className="map-card-name">{shown.name}</span>
            <span className="map-card-role">{shown.role === shown.name ? placeText(shown) : `${shown.role} · ${placeText(shown)}`}</span>
            <span className="map-card-doing" data-state={shown.state}>
              {shown.dimmed ? shown.reason : shown.ask ? `Waiting for your answer: ${shown.ask}` : shown.task || (shown.state === "idle" ? "Free right now" : STATE_SIGN[shown.state].label)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function IslandGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
      <path d="M3 10.5c-1-2.6.6-6.2 4-7 3.2-.7 6 1.3 6 4.4 0 3.4-3 5.6-6.3 5.1-1.7-.3-3.1-1.1-3.7-2.5z" />
    </svg>
  );
}

export type { Person, SpotId };
