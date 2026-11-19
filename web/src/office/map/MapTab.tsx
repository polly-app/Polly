// The tablet's Map tab: the island on the left, the HQ's floors as a stack on the right, a dot
// for every agent where it really is, a marker for every team on its floor, and the player.
// Clicking a dot or a place goes there. Mounted only while the tab shows; it follows the stores,
// and reads the player's and the agents' live positions ten times a second while it is open.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { playerPose } from "../explore/Explorer";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent } from "../hub/contract";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { amenityListed } from "../interior/amenity";
import { useAmenity } from "../interior/amenityStore";
import { useDeskState } from "../interior/deskStore";
import { worldToLocal, worldYawToLocal } from "../interior/hqFrame";
import { interiorSession, useInterior } from "../interior/interiorStore";
import { isHq } from "../interior/building";
import { useRoster } from "../interior/roster";
import { useTeams } from "../teams/teamsStore";
import { findSpawn } from "../explore/walkable";
import { type DotHandlers } from "./FloorStack";
import { FloorPlan } from "./FloorPlan";
import { IslandMap, type You } from "./IslandMap";
import { MAP_KEY, NEXT_NEED_KEY } from "./mapKeys";
import { buildMap, type Dot, dotOfAgent, floorPlaceId, type FloorRow, type MapPoint, type MapState, projectFloor, projectWorld, type Seat, STATE_SIGN, worstState } from "./mapModel";
import { mapNav, moveFocus, parseNav } from "./mapNav";
import { chiefIdOf, collectAgents, collectAsks, collectFloors, collectLive, collectPeers, collectSeats, collectTeams, type PeerMarker, sameLive, samePeers } from "./mapSources";
import { peers as sharedPeers } from "../multiplayer/session";
import { mapUi, useMapUi } from "./mapUi";
import { goToNextNeed } from "./nextNeedAction";
import { orderedNeeds } from "./nextNeed";
import { StateSign } from "./StateSign";
import { teleportTo } from "./teleport";
import "./map.css";

/** How often the player's and the agents' live positions are read while the map is open, ms. */
const LIVE_MS = 100;
/** How long the card stays after the pointer leaves a dot, so the pointer can reach it, ms. */
const CARD_LINGER_MS = 160;
/** How far from the HQ's centre the Plaza pin points, metres (the plaza's radius is 50). */
const PLAZA_PIN_RADIUS = 40;
/** The card needs about this much room above a dot, px; with less it opens below. */
const CARD_ROOM = 190;

const STATES: readonly MapState[] = ["working", "needs_you", "stuck", "idle", "offline"];

/** Degrees clockwise from up on a drawing (x right, z down) for a yaw whose forward is (sin, cos). */
const heading = (yaw: number) => 180 - (yaw * 180) / Math.PI;

type Player = { level: number | null; x: number; z: number; yaw: number };

/** The player, rounded so standing still changes nothing. */
function readPlayer(): Player {
  const q = (v: number, step: number) => Math.round(v / step) * step;
  // In a department's tower the player is shown on the island, at the tower: the map's floors are the HQ's.
  const inHq = interiorSession.active && isHq();
  return {
    level: inHq ? interiorSession.level : null,
    x: q(playerPose.x, interiorSession.active ? 0.25 : 1),
    z: q(playerPose.z, interiorSession.active ? 0.25 : 1),
    yaw: q(playerPose.yaw, Math.PI / 36),
  };
}
const samePlayer = (a: Player, b: Player) => a.level === b.level && a.x === b.x && a.z === b.z && a.yaw === b.yaw;

type Card = { agentId: string; x: number; y: number; below: boolean };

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

export function MapTab() {
  const { data, status } = useHub();
  const roster = useRoster();
  const desks = useDeskState();
  const teams = useTeams();
  const interior = useInterior();
  const amenity = useAmenity();
  const avatarOf = useAgentAvatars();
  const { going } = useMapUi();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => mapUi.warmUp(), []);

  // --- The model ---------------------------------------------------------------------------
  const chiefId = chiefIdOf(data);
  const agents = useMemo(() => collectAgents(data, roster, teams), [data, roster, teams]);
  const seats = useMemo(() => collectSeats(agents, desks.assignment, interior.seed, chiefId), [agents, desks.assignment, interior.seed, chiefId]);
  const floors = useMemo(
    () => collectFloors(interior.top, amenityListed(amenity, interior.active ? interior.level : 0), roster, desks.assignment, teams),
    [interior.top, interior.active, interior.level, amenity, roster, desks.assignment, teams],
  );
  const plaza = useMemo(findSpawn, []);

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
    () => buildMap({ agents, teams: collectTeams(teams), asks: collectAsks(data), floors, seats, live, plaza }),
    [agents, teams, data, floors, seats, live, plaza],
  );

  // --- The player --------------------------------------------------------------------------
  const you: You = useMemo(() => ({ level: player.level, island: projectWorld(player.x, player.z), heading: heading(player.yaw) }), [player]);
  const youOnFloor = useMemo(() => {
    if (player.level === null) return null;
    const floor = floors.find((f) => f.level === player.level);
    if (!floor) return null;
    const [lx, lz] = worldToLocal(player.x, player.z);
    return { level: player.level, at: projectFloor(lx, lz, floor.half) as MapPoint, heading: heading(worldYawToLocal(player.yaw)) };
  }, [player, floors]);

  // --- Other people in a shared office -------------------------------------------------------
  const othersOnIsland = useMemo(() => others.filter((o) => o.level === null).map((o) => ({ id: o.id, name: o.name, initial: o.initial, at: projectWorld(o.x, o.z) })), [others]);
  const othersOnFloors = useMemo(
    () =>
      others.flatMap((o) => {
        const floor = o.level === null ? undefined : floors.find((f) => f.level === o.level);
        if (!floor || o.level === null) return [];
        const [lx, lz] = worldToLocal(o.x, o.z);
        return [{ id: o.id, name: o.name, initial: o.initial, level: o.level, at: projectFloor(lx, lz, floor.half) as MapPoint }];
      }),
    [others, floors],
  );

  // --- Avatars -----------------------------------------------------------------------------
  const faces = useMemo(() => {
    const known = new Map(data.agents.map((a) => [a.id, a]));
    const looks = new Map(roster.map((r) => [r.id, r.appearance ?? ""]));
    return (agentId: string) => avatarOf(known.get(agentId) ?? ({ id: agentId, appearance: looks.get(agentId) ?? "" } as Agent));
    // `avatarOf` is a new function every render; what it returns only changes with these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.agents, roster]);

  // --- The card ----------------------------------------------------------------------------
  const [card, setCard] = useState<Card | null>(null);
  const linger = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keep = useCallback(() => {
    if (linger.current) clearTimeout(linger.current);
    linger.current = null;
  }, []);
  const drop = useCallback(() => {
    keep();
    linger.current = setTimeout(() => setCard(null), CARD_LINGER_MS);
  }, [keep]);
  useEffect(() => keep, [keep]);

  const go = useCallback((dot: Dot) => void teleportTo({ kind: "agent", agentId: dot.agentId }), []);
  const goPlace = useCallback((placeId: string) => void teleportTo({ kind: "place", placeId }), []);
  const facesRef = useRef(faces);
  facesRef.current = faces;
  const handlers: DotHandlers = useMemo(
    () => ({
      avatar: (id) => facesRef.current(id),
      onDot: go,
      onHover(dot, el) {
        const r = root.current;
        if (!dot || !el || !r) return drop();
        keep();
        const at = offsetIn(el, r);
        // Above the dot, or below it when there is no room above.
        const below = at.y < CARD_ROOM;
        setCard({ agentId: dot.agentId, x: at.x + at.w / 2, y: below ? at.y + at.h : at.y, below });
      },
    }),
    [go, keep, drop],
  );
  const shown = card ? dotOfAgent(model, card.agentId) : undefined;
  // The card keeps inside the tab: its middle is clamped once its width is known.
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = cardRef.current;
    const r = root.current;
    if (!el || !r || !card) return;
    const half = el.offsetWidth / 2;
    const x = Math.min(Math.max(card.x, half + 8), r.clientWidth - half - 8);
    el.style.left = `${x}px`;
  }, [card, shown]);

  // --- Keyboard ----------------------------------------------------------------------------
  const startRow = useRef(1);
  startRow.current = Math.max(1, model.floors.findIndex((f) => f.level === (player.level ?? 0)) + 1);
  useEffect(
    () =>
      mapNav.attach((action) => {
        const r = root.current;
        if (!r) return;
        const active = document.activeElement instanceof HTMLElement && r.contains(document.activeElement) ? document.activeElement : null;
        if (action.kind === "go") {
          active?.click();
          return;
        }
        const stops = [...r.querySelectorAll<HTMLElement>("[data-nav]")];
        const rows: number[] = [];
        for (const s of stops) {
          const at = parseNav(s.dataset.nav);
          if (at) rows[at.row] = Math.max(rows[at.row] ?? 0, at.col + 1);
        }
        for (let i = 0; i < rows.length; i++) rows[i] ??= 0;
        const next = moveFocus(parseNav(active?.dataset.nav), action, rows, { row: startRow.current, col: 0 });
        if (!next) return;
        const target = r.querySelector<HTMLElement>(`[data-nav="${next.row}:${next.col}"]`);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "nearest" });
      }),
    [],
  );

  // --- Counts ------------------------------------------------------------------------------
  const inside = model.floors.reduce((n, f) => n + f.dots.length + f.overflow, 0);
  const worst = worstState(model.floors.flatMap((f) => f.dots.map((d) => d.state)));
  const busyFloors = Math.max(1, model.floors.filter((f) => f.dots.length + f.overflow > 0).length);
  const waiting = orderedNeeds(data.approvals).length;
  const offline = status.source === "backend" && !status.online;
  // The Plaza pin sits out on the plaza in front of the doors, clear of the HQ's own pin.
  const island = useMemo(() => {
    const out = PLAZA_PIN_RADIUS / Math.max(Math.hypot(plaza.x, plaza.z), 1);
    return { plaza: projectWorld(plaza.x * out, plaza.z * out), hq: projectWorld(0, 0) };
  }, [plaza]);

  // --- What the canvas shows: the island, or one floor's plan ------------------------------
  const [view, setView] = useState<"island" | number>(() => (player.level !== null ? player.level : "island"));
  const floorOf = (level: number) => model.floors.find((f) => f.level === level);
  const shownFloor = view === "island" ? undefined : floorOf(view);
  useEffect(() => {
    // A floor that is no longer listed (the Amenity switched off): back to the island.
    if (view !== "island" && !floorOf(view)) setView("island");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.floors]);
  const floorName = (f: FloorRow) => (f.kind === "lobby" ? "Lobby" : `${f.level} · ${f.label}`);
  const pickFloor = (f: FloorRow) => {
    // A second click on the shown floor goes there.
    if (view === f.level) goPlace(floorPlaceId(f.level));
    else setView(f.level);
  };

  // --- Find someone --------------------------------------------------------------------------
  const [query, setQuery] = useState("");
  const everyone = useMemo(() => [...model.floors.flatMap((f) => f.dots), ...model.unplaced], [model]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? everyone.filter((d) => `${d.name} ${d.role} ${d.task}`.toLowerCase().includes(q)) : everyone;
    // Who needs you first, then who is working, then the rest by name.
    const rank: Record<MapState, number> = { needs_you: 0, stuck: 1, working: 2, idle: 3, offline: 4 };
    return [...list].sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
  }, [everyone, query]);
  const placeOf = (d: Dot) => (d.level === null ? "No desk yet" : d.level === 0 ? "Lobby" : (floorOf(d.level)?.label ?? `Floor ${d.level}`));
  const navFloors = model.floors.length;

  return (
    <div className="map-root" ref={root} data-going={going ? true : undefined}>
      <section className="map-canvas" aria-label={shownFloor ? `Plan of ${floorName(shownFloor)}` : "The island"}>
        <header className="map-canvas-head">
          <div className="map-seg" role="tablist" aria-label="Map view">
            <button type="button" role="tab" tabIndex={-1} aria-selected={view === "island"} onClick={() => setView("island")}>
              Island
            </button>
            <button type="button" role="tab" tabIndex={-1} aria-selected={view !== "island"} onClick={() => setView(player.level ?? model.floors[0]?.level ?? 0)}>
              Floor plan
            </button>
          </div>
          <span className="map-canvas-title">{shownFloor ? floorName(shownFloor) : "Polly island"}</span>
          {shownFloor && (
            <span className="map-canvas-meta">
              {(() => {
                const n = shownFloor.dots.length + shownFloor.overflow;
                return n ? `${n} ${n === 1 ? "person" : "people"}` : "Nobody here";
              })()}
              {player.level === shownFloor.level && " · You are here"}
            </span>
          )}
          {shownFloor && player.level !== shownFloor.level && (
            <button type="button" className="map-go" tabIndex={-1} onClick={() => goPlace(floorPlaceId(shownFloor.level))}>
              Go to this floor
            </button>
          )}
        </header>
        <div className="map-canvas-body">
          {shownFloor ? (
            <FloorPlan
              level={shownFloor.level}
              seed={interior.seed}
              dots={shownFloor.dots}
              you={youOnFloor && youOnFloor.level === shownFloor.level ? youOnFloor : null}
              others={othersOnFloors.filter((o) => o.level === shownFloor.level)}
              navRow={model.floors.indexOf(shownFloor) + 1}
              handlers={handlers}
            />
          ) : (
            <div className="map-island">
              <IslandMap you={you} others={othersOnIsland} plaza={island.plaza} hq={island.hq} staff={inside} worst={worst} onPlace={goPlace} />
            </div>
          )}
        </div>
        <ul className="map-legend" aria-label="What the signs mean">
          {STATES.map((st) => (
            <li key={st}>
              <StateSign state={st} size={12} />
              {STATE_SIGN[st].label}
            </li>
          ))}
        </ul>
      </section>

      <aside className="map-side" aria-label="Polly HQ">
        <header className="map-side-head">
          <div>
            <h2 className="map-tower-title">Polly HQ</h2>
            <p className="map-tower-sub">
              {offline
                ? "Reconnecting. Last known places."
                : model.count === 0
                  ? "Nobody works here yet."
                  : `${inside} ${inside === 1 ? "person" : "people"} on ${busyFloors === 1 ? "one floor" : `${busyFloors} floors`}`}
            </p>
          </div>
          <button type="button" className="map-next" tabIndex={-1} data-waiting={waiting > 0 || undefined} onClick={() => void goToNextNeed()} aria-label={waiting ? `Go to who needs you next, ${waiting} waiting` : "Nothing needs you right now"}>
            {waiting ? "Who needs you" : "All clear"}
            {waiting > 0 && <span className="hub-badge">{waiting}</span>}
            <kbd className="hub-kbd">{NEXT_NEED_KEY}</kbd>
          </button>
        </header>

        <h3 className="map-side-title">Floors</h3>
        <ol className="map-floors">
          {model.floors.map((f, i) => {
            const n = f.dots.length + f.overflow;
            const here = player.level === f.level;
            const needs = f.dots.filter((d) => d.state === "needs_you" || d.state === "stuck").length;
            return (
              <li key={f.level}>
                <button
                  type="button"
                  className="map-floor-row"
                  data-nav={`${i + 1}:0`}
                  data-selected={view === f.level || undefined}
                  tabIndex={-1}
                  onClick={() => pickFloor(f)}
                  onFocus={() => setView(f.level)}
                  aria-label={`${floorName(f)}, ${n ? `${n} ${n === 1 ? "person" : "people"}` : "nobody"}${here ? ", you are here" : ""}. ${view === f.level ? "Press again to go there." : "Show its plan."}`}
                >
                  <span className="map-level">{f.kind === "lobby" ? "L" : f.level}</span>
                  <span className="map-floor-main">
                    <span className="map-floor-label-text">{f.kind === "lobby" ? "Lobby" : f.label}</span>
                    <span className="map-floor-sub">
                      {here ? "You are here · " : ""}
                      {f.team ? `${f.team.name} · ` : ""}
                      {n ? `${n} ${n === 1 ? "person" : "people"}` : "Nobody here"}
                      {needs > 0 && <b> · {needs} need you</b>}
                    </span>
                  </span>
                  <span className="map-faces" aria-hidden>
                    {f.dots.slice(0, 4).map((d) => (
                      <Face key={d.agentId} avatar={faces(d.agentId)} size="xs" />
                    ))}
                    {n > 4 && <span className="map-faces-more">+{n - 4}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <h3 className="map-side-title">People</h3>
        <label className="map-find">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4 4" />
          </svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find someone" aria-label="Find someone" />
        </label>
        <ul className="map-people">
          {found.length === 0 && <li className="map-people-none">{query ? "Nobody by that name." : "Nobody works here yet."}</li>}
          {found.map((d, j) => (
            <li key={d.agentId}>
              <button
                type="button"
                className="map-person"
                data-nav={`${navFloors + 1 + j}:0`}
                data-dimmed={d.dimmed || undefined}
                tabIndex={-1}
                onClick={() => (d.dimmed ? d.level !== null && setView(d.level) : go(d))}
                title={d.dimmed ? (d.reason ?? "") : `Go to ${d.name}`}
              >
                <Face avatar={faces(d.agentId)} size="sm" />
                <span className="map-person-main">
                  <span className="map-person-name">{d.name}</span>
                  <span className="map-person-sub">
                    {placeOf(d)}
                    {d.ask ? ` · ${d.ask}` : d.task ? ` · ${d.task}` : ""}
                  </span>
                </span>
                <span className="hub-state" data-state={d.state}>
                  {STATE_SIGN[d.state].label}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <footer className="hub-keys map-keys">
        <span>
          <kbd className="hub-kbd">↑</kbd>
          <kbd className="hub-kbd">↓</kbd> choose
        </span>
        <span>
          <kbd className="hub-kbd">↵</kbd> go there
        </span>
        <span>
          <kbd className="hub-kbd">{NEXT_NEED_KEY}</kbd> who needs you next
        </span>
        <span>
          <kbd className="hub-kbd">{MAP_KEY}</kbd> close map
        </span>
      </footer>

      {card && shown && (
        <div ref={cardRef} className="map-card" data-below={card.below || undefined} data-dimmed={shown.dimmed || undefined} style={{ left: card.x, top: card.y }} onPointerEnter={keep} onPointerLeave={drop} role="status">
          <Face avatar={faces(shown.agentId)} size="md" />
          <div className="map-card-text">
            <span className="map-card-name">{shown.name}</span>
            <span className="map-card-role">{[shown.role === shown.name ? "" : shown.role, shown.level === null ? "" : shown.level === 0 ? "Lobby" : `Floor ${shown.level}`].filter(Boolean).join(" · ")}</span>
          </div>
          <span className="hub-state" data-state={shown.state}>
            {STATE_SIGN[shown.state].label}
          </span>
          <p className="map-card-doing">{shown.dimmed ? shown.reason : shown.ask ? `Waiting for your answer: ${shown.ask}` : shown.task || (shown.state === "idle" ? "Free right now." : "No task to show.")}</p>
          {!shown.dimmed && (
            <button type="button" className="pf-btn map-card-go" tabIndex={-1} onClick={() => go(shown)}>
              Go <kbd className="hub-kbd">↵</kbd>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
