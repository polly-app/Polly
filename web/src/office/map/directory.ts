// The map's directory: every place the player can be taken to, worked out from the model and the
// stores' values. The HQ with its floors, each studio's tower with its own floors and its teams'
// floors, the empty towers (their entrances), and everyone with the building and floor they are
// on. The Map tab lists it, searches it and draws it; the teleport goes to its ids.

import type { DepartmentsData } from "../departments/departmentState";
import { kindOf } from "../departments/departmentState";
import { towerBuildingOf } from "../departments/interior/towerBuilding";
import { PLOTS } from "../departments/plots";
import { towerPlan } from "../departments/teamPlaces";
import { type Building, HQ_BUILDING, inBuilding, inHq } from "../interior/building";
import { layoutFor } from "../interior/layouts";
import { levelBadge } from "../interior/specialFloors";
import type { Team } from "../teams/types";
import { ART_SIZE, islandArt } from "./islandArt";
import { allDots, type Dot, entranceOf, type FloorKind, floorOf, type MapModel, type MapPoint, type MapState, projectFloor, projectWorld, type Seat } from "./mapModel";

/** Someone on the map, with the building and floor they are on. */
export type Person = Dot & {
  /** "hq", a plot id, or null with no place. */
  building: string | null;
  /** The building's name, the floor's name: "Polly HQ", "Open office". */
  buildingName: string | null;
  floorName: string | null;
  /** The floor (in its building), or null. */
  floor: number | null;
  /** Where they are drawn on the floor's plan, 0..1. */
  spot: MapPoint | null;
};

export type FloorEntry = {
  building: string;
  level: number;
  /** "L", "3", "CEO", "GR", "MT". */
  badge: string;
  name: string;
  kind: FloorKind | "studio" | "team";
  people: Person[];
  /** The ones who want attention. */
  needs: number;
  placeId: string;
};

export type BuildingEntry = {
  /** "hq" or the tower's plot id. */
  id: string;
  kind: "hq" | "studio" | "vacant";
  name: string;
  /** What it is: "Headquarters", the studio's kind, the tower's style and bearing. */
  detail: string;
  accent: string | null;
  /** Its middle and its front door on the island drawing. */
  at: MapPoint;
  door: MapPoint;
  /** How far its footprint reaches on the drawing, 0..1. */
  reach: number;
  /** Top floor first, the lobby last. Empty for a tower nobody has moved into. */
  floors: FloorEntry[];
  people: number;
  needs: number;
  /** Whether the player can be taken inside (a studio still moving in cannot). */
  enterable: boolean;
  entranceId: string;
  /** The interior to draw its floors with; null for an empty tower. */
  interior: Building | null;
};

export type Directory = {
  buildings: BuildingEntry[];
  /** Everyone, placed or not. */
  people: Person[];
  byId: Map<string, Person>;
};

const ACCENTS = new Set(["purple", "lilac", "blue", "lime", "yellow"]);
const needy = (s: MapState) => s === "needs_you" || s === "stuck";

export type DirectoryInput = {
  model: MapModel;
  departments: DepartmentsData;
  teams: readonly Team[];
  /** Live poses (from `collectLive`), used for the people of the tower the player is in. */
  live: Readonly<Record<string, Seat>>;
  /** The building the interior is in now (its id). */
  current: string;
  /** Where the HQ's front door is on the drawing. */
  hqDoor?: MapPoint;
};

export function buildDirectory({ model, departments, teams, live, current, hqDoor }: DirectoryInput): Directory {
  const art = islandArt();
  const dots = new Map(allDots(model).map((d) => [d.agentId, d]));
  const byId = new Map<string, Person>();
  const add = (p: Person) => {
    byId.set(p.agentId, p);
    return p;
  };

  // --- The HQ --------------------------------------------------------------------------------
  const hqFloors: FloorEntry[] = model.floors.map((f) => {
    const name = f.kind === "lobby" ? "Lobby" : f.label;
    const people = f.dots.map((d) => add({ ...d, building: "hq", buildingName: HQ_BUILDING.name, floorName: name, floor: f.level, spot: d.at }));
    return { building: "hq", level: f.level, badge: f.kind === "lobby" ? "L" : inHq(() => levelBadge(f.level)), name, kind: f.kind, people, needs: people.filter((p) => needy(p.state)).length, placeId: floorOf("hq", f.level) };
  });
  const hqPeople = hqFloors.reduce((n, f) => n + f.people.length, 0) + model.floors.reduce((n, f) => n + f.overflow, 0);
  const hq: BuildingEntry = {
    id: "hq",
    kind: "hq",
    name: HQ_BUILDING.name,
    detail: "Headquarters",
    accent: null,
    at: projectWorld(0, 0),
    door: hqDoor ?? { x: art.hq.door.x / ART_SIZE, y: art.hq.door.y / ART_SIZE },
    reach: art.hq.reach / ART_SIZE,
    floors: hqFloors,
    people: hqPeople,
    needs: hqFloors.reduce((n, f) => n + f.needs, 0),
    enterable: true,
    entranceId: entranceOf("hq"),
    interior: HQ_BUILDING,
  };

  // --- The towers ----------------------------------------------------------------------------
  const byPlot = new Map(Object.values(departments.departments).map((d) => [d.plotId, d]));
  const towers: BuildingEntry[] = PLOTS.map((plot, i) => {
    const lot = art.lots[i];
    const at = { x: lot.cx / ART_SIZE, y: lot.cy / ART_SIZE };
    const base = { id: plot.id, at, door: projectWorld(plot.door.x, plot.door.z), reach: lot.reach / ART_SIZE, entranceId: entranceOf(plot.id) };
    const dept = byPlot.get(plot.id);
    const kind = dept ? kindOf(departments, dept) : undefined;
    const building = dept ? towerBuildingOf(departments, dept) : null;
    if (!dept || !building) {
      return { ...base, kind: "vacant", name: "Empty tower", detail: plot.name, accent: null, floors: [], people: 0, needs: 0, enterable: false, interior: null };
    }
    const plan = towerPlan(dept, kind, teams);
    const inside = current === building.id;
    const half = building.plates[0].half;
    // Floor names as the lift says them; a studio with two floors of its own gets "Studio 2".
    const seen = new Map<string, number>();
    const named = plan.floors.map((f) => {
      const n = (seen.get(f.name) ?? 0) + 1;
      seen.set(f.name, n);
      return { ...f, name: n > 1 ? `${f.name} ${n}` : f.name };
    });
    const floors: FloorEntry[] = [{ level: 0, name: "Lobby", teamId: null }, ...named].map((f) => {
      const people: Person[] = [];
      if (f.level > 0) {
        const desks = inBuilding(building, () => layoutFor(f.level, 0).desks);
        for (const [id, seat] of plan.seats) {
          if (seat.level !== f.level) continue;
          const now = inside ? live[id] : undefined;
          const desk = desks[seat.desk];
          const spot = now && now.level === f.level ? projectFloor(now.x, now.z, half) : desk ? projectFloor(desk.seat[0], desk.seat[1], half) : { x: 0.5, y: 0.5 };
          // A resident the tablet does not list yet (a studio's own agents, before the backend sends them) is still there.
          const dot: Dot = dots.get(id) ?? { agentId: id, name: seat.name || "Studio agent", role: seat.title || "Studio agent", state: "idle", task: "", teamId: seat.teamId, level: f.level, at: spot, point: spot, col: 0, row: 0, dimmed: false, reason: null, needsAt: null, ask: null };
          people.push(add({ ...dot, building: plot.id, buildingName: dept.name, floorName: f.name, floor: f.level, spot, at: spot, level: f.level }));
        }
        people.sort((a, b) => a.name.localeCompare(b.name));
      }
      const kindOfFloor: FloorEntry["kind"] = f.level === 0 ? "lobby" : f.teamId ? "team" : "studio";
      return { building: plot.id, level: f.level, badge: f.level === 0 ? "L" : String(f.level), name: f.name, kind: kindOfFloor, people, needs: people.filter((p) => needy(p.state)).length, placeId: floorOf(plot.id, f.level) };
    });
    floors.reverse();
    const accent = kind && ACCENTS.has(kind.look.accent) ? kind.look.accent : "purple";
    const count = floors.reduce((n, f) => n + f.people.length, 0);
    return {
      ...base,
      kind: "studio",
      name: dept.name,
      detail: kind && kind.name !== dept.name ? kind.name : "Studio",
      accent,
      floors,
      people: count,
      needs: floors.reduce((n, f) => n + f.needs, 0),
      enterable: dept.status === "ready",
      interior: building,
    };
  });

  // --- Everyone else: no desk anywhere --------------------------------------------------------
  for (const d of dots.values()) if (!byId.has(d.agentId)) add({ ...d, building: null, buildingName: null, floorName: null, floor: null, spot: null });

  const studios = towers.filter((t) => t.kind === "studio").sort((a, b) => a.name.localeCompare(b.name));
  const vacant = towers.filter((t) => t.kind === "vacant");
  return { buildings: [hq, ...studios, ...vacant], people: [...byId.values()], byId };
}

/** "Polly HQ · Open office", "Media Studio · Launch Team", "No desk yet". */
export function placeText(p: Person): string {
  if (!p.buildingName) return p.reason && p.state !== "offline" ? "No desk yet" : "Not in the office";
  if (!p.floorName || p.floorName === p.buildingName) return p.buildingName;
  return `${p.buildingName} · ${p.floorName}`;
}

/** Who needs you first, then who is stuck, working, free, offline; then by name. */
const RANK: Record<MapState, number> = { needs_you: 0, stuck: 1, working: 2, idle: 3, offline: 4 };
export const byAttention = (a: Person, b: Person): number => RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name);

/** Words that find a person: name, role, task, ask, where they are. */
export const personWords = (p: Person): string => `${p.name} ${p.role} ${p.task} ${p.ask ?? ""} ${p.buildingName ?? ""} ${p.floorName ?? ""}`.toLowerCase();
