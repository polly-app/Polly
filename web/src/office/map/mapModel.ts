// What the map shows, worked out from plain data: where each agent's dot goes, how dots on one
// floor spread so none overlaps, each team's marker, and the places a click can go to.
// Pure: no React, Three.js, DOM or store imports, so it runs in tests.

export type MapState = "idle" | "working" | "needs_you" | "stuck" | "offline";

/** A point on a drawing, 0..1 on both axes (x to the right, y down). */
export type MapPoint = { x: number; y: number };

// --- Projection ------------------------------------------------------------------------------

/** The island drawing covers the world square from -ISLAND_HALF to +ISLAND_HALF metres. */
export const ISLAND_HALF = 320;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** World (x, z) to the island drawing: one linear transform, +x right, +z down. */
export function projectWorld(x: number, z: number, half: number = ISLAND_HALF): MapPoint {
  return { x: clamp01((x + half) / (2 * half)), y: clamp01((z + half) / (2 * half)) };
}

/**
 * HQ-local (x, z) to a floor's strip: the plate's square from -half to +half, the lift (back,
 * -z) at the top and the front windows (+z) at the bottom.
 */
export function projectFloor(x: number, z: number, half: number): MapPoint {
  return { x: clamp01((x + half) / (2 * half)), y: clamp01((z + half) / (2 * half)) };
}

// --- States ----------------------------------------------------------------------------------

export type SignShape = "dot" | "ring" | "bell" | "triangle" | "hollow";

/** Each state has its own shape as well as its own colour, so colour is never the only sign. */
export const STATE_SIGN: Record<MapState, { shape: SignShape; label: string }> = {
  idle: { shape: "dot", label: "Idle" },
  working: { shape: "ring", label: "Working" },
  needs_you: { shape: "bell", label: "Needs you" },
  stuck: { shape: "triangle", label: "Stuck" },
  offline: { shape: "hollow", label: "Offline" },
};

/** Who wants attention first. The same order as the People tab. */
const ATTENTION: Record<MapState, number> = { needs_you: 0, stuck: 1, working: 2, idle: 3, offline: 4 };

/** The state that most wants attention among `states`; idle for an empty list. */
export function worstState(states: readonly MapState[]): MapState {
  let worst: MapState | null = null;
  for (const s of states) if (worst === null || ATTENTION[s] < ATTENTION[worst]) worst = s;
  return worst ?? "idle";
}

// --- Inputs ----------------------------------------------------------------------------------

export type MapAgent = {
  id: string;
  name: string;
  /** What they are, in words: "Chief of Staff", "Researcher", "Staff". */
  role: string;
  state: MapState;
  /** What they are doing, or why they are stuck or offline. May be empty. */
  task: string;
  teamId: string | null;
};

/** Where a body is inside the HQ: the level and HQ-local metres. */
export type Seat = { level: number; x: number; z: number };

export type FloorKind = "lobby" | "office" | "amenity" | "meeting" | "chief";
export type FloorInput = { level: number; label: string; kind: FloorKind; /** Half the plate's width, metres. */ half: number };
export type TeamInput = { id: string; name: string; floor: number; memberIds: readonly string[] };
export type Ask = { agentId: string; title: string; createdAt: number };

export type MapInput = {
  agents: readonly MapAgent[];
  teams: readonly TeamInput[];
  asks: readonly Ask[];
  /** Listed floors, in any order. */
  floors: readonly FloorInput[];
  /** Each agent's desk (or the Chief's chair). An agent without one has no place. */
  seats: Readonly<Record<string, Seat>>;
  /** Where an agent is right now when that differs from its seat (a mounted floor's live pose). */
  live?: Readonly<Record<string, Seat>>;
  /** Where the plaza place is, in world metres. */
  plaza?: { x: number; z: number };
  /** Agents who sit in a studio's tower, not in the HQ: they have no HQ seat but can be gone to. */
  away?: ReadonlySet<string>;
};

// --- Outputs ---------------------------------------------------------------------------------

export type Dot = {
  agentId: string;
  name: string;
  role: string;
  state: MapState;
  task: string;
  teamId: string | null;
  /** The floor the dot is on, or null when the agent has no place. */
  level: number | null;
  /** Where the agent really is, in its floor's strip. */
  at: MapPoint;
  /** Where the dot is drawn: the centre of its grid cell, so dots never overlap. */
  point: MapPoint;
  col: number;
  row: number;
  /** Dimmed dots cannot be walked to; `reason` says why in plain words. */
  dimmed: boolean;
  reason: string | null;
  /** When this agent's oldest ask was made, or null when it has none. */
  needsAt: number | null;
  /** That ask's title. */
  ask: string | null;
};

export type TeamMarker = { teamId: string; name: string; level: number; count: number; worstState: MapState };

export type FloorRow = {
  level: number;
  label: string;
  kind: FloorKind;
  /** The row's width against the widest plate, 0..1: the stack narrows like the tower. */
  width: number;
  team: TeamMarker | null;
  /** Faces while there is room, plain state dots when the floor is crowded. */
  mode: "face" | "dot";
  cols: number;
  rows: number;
  dots: Dot[];
  /** Agents on the floor that did not fit; shown as "+N". */
  overflow: number;
  /** The state that most wants attention on the floor. */
  worstState: MapState;
};

export type PlaceKind = "plaza" | "floor" | "office";
export type Place = {
  id: string;
  kind: PlaceKind;
  label: string;
  /** Null outdoors. */
  level: number | null;
  /** On the island drawing. */
  point: MapPoint;
};

export type MapModel = {
  /** Top floor first. */
  floors: FloorRow[];
  /** Agents with no desk in the building. Always dimmed. */
  unplaced: Dot[];
  teams: TeamMarker[];
  places: Place[];
  /** Every dot, placed or not. */
  count: number;
};

// --- Spread ----------------------------------------------------------------------------------

/** The grid a floor's dots sit on. Faces need more room, so fewer fit. */
export const GRID = {
  face: { cols: 8, rows: 2 },
  dot: { cols: 16, rows: 3 },
} as const;

/** The centre of a grid cell, 0..1. */
export const cellCentre = (col: number, row: number, cols: number, rows: number): MapPoint => ({ x: (col + 0.5) / cols, y: (row + 0.5) / rows });

export type Spread = { cells: Map<string, { col: number; row: number }>; overflow: string[] };

/**
 * Gives every id its own grid cell, as close to where it really is as possible. Ids are placed in
 * sorted order and ties go to the lower row, then the lower column, so the same people always get
 * the same cells. Ids beyond `cols * rows` are returned in `overflow`, last in `keep` order first.
 *
 * `keep` ranks who must stay visible when the grid is full (lower is kept first).
 */
export function spread(
  items: readonly { id: string; at: MapPoint }[],
  cols: number,
  rows: number,
  keep: (id: string) => number = () => 0,
): Spread {
  const capacity = Math.max(0, cols * rows);
  const byKeep = [...items].sort((a, b) => keep(a.id) - keep(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const shown = byKeep.slice(0, capacity).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const overflow = byKeep.slice(capacity).map((i) => i.id);
  const taken = new Set<number>();
  const cells = new Map<string, { col: number; row: number }>();
  for (const item of shown) {
    // The real spot in cell units: cell (c, r) has its centre at (c + 0.5, r + 0.5).
    const fx = clamp01(item.at.x) * cols;
    const fy = clamp01(item.at.y) * rows;
    let best = -1;
    let bestD = Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (taken.has(r * cols + c)) continue;
        const d = (c + 0.5 - fx) ** 2 + (r + 0.5 - fy) ** 2;
        if (d < bestD - 1e-9) {
          bestD = d;
          best = r * cols + c;
        }
      }
    }
    taken.add(best);
    cells.set(item.id, { col: best % cols, row: Math.floor(best / cols) });
  }
  return { cells, overflow };
}

// --- The model -------------------------------------------------------------------------------

const KIND_ORDER: Record<FloorKind, number> = { chief: 0, amenity: 1, meeting: 2, office: 3, lobby: 4 };

/** Why a dot cannot be walked to, or null when it can. */
export function unreachable(agent: Pick<MapAgent, "name" | "state" | "task">, seat: Seat | undefined, away = false): string | null {
  if (!seat && !away) return `${agent.name} has no desk in the office yet, so there is nowhere to go.`;
  if (agent.state === "offline") return `${agent.name} is offline${agent.task ? `: ${agent.task}` : "."} There is nobody to walk up to.`;
  return null;
}

export function buildMap(input: MapInput): MapModel {
  const floors = [...input.floors].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.level - a.level);
  const widest = floors.reduce((m, f) => Math.max(m, f.half), 0) || 1;
  const listed = new Map(floors.map((f) => [f.level, f]));

  // The oldest ask of each agent.
  const oldest = new Map<string, Ask>();
  for (const ask of input.asks) {
    const known = oldest.get(ask.agentId);
    if (!known || ask.createdAt < known.createdAt) oldest.set(ask.agentId, ask);
  }

  const onFloor = new Map<number, { agent: MapAgent; seat: Seat; at: MapPoint }[]>();
  const unplaced: Dot[] = [];
  const dotOf = (agent: MapAgent, seat: Seat | undefined, at: MapPoint, cell: { col: number; row: number } | null, cols: number, rows: number): Dot => {
    const reason = unreachable(agent, seat, input.away?.has(agent.id) ?? false);
    const ask = oldest.get(agent.id);
    return {
      agentId: agent.id,
      name: agent.name,
      role: agent.role,
      state: agent.state,
      task: agent.task,
      teamId: agent.teamId,
      level: seat ? seat.level : null,
      at,
      point: cell ? cellCentre(cell.col, cell.row, cols, rows) : at,
      col: cell?.col ?? 0,
      row: cell?.row ?? 0,
      dimmed: reason !== null,
      reason,
      needsAt: ask ? ask.createdAt : null,
      ask: ask ? ask.title : null,
    };
  };

  const seen = new Set<string>();
  for (const agent of input.agents) {
    if (seen.has(agent.id)) continue;
    seen.add(agent.id);
    const desk = input.seats[agent.id];
    const seat = desk ? (input.live?.[agent.id] ?? desk) : undefined;
    const floor = seat ? listed.get(seat.level) : undefined;
    if (!seat || !floor) {
      // No desk, or a desk on a floor the building does not list: nowhere to draw it, nowhere to go.
      unplaced.push(dotOf(agent, undefined, { x: 0, y: 0 }, null, 1, 1));
      continue;
    }
    const list = onFloor.get(seat.level) ?? [];
    list.push({ agent, seat, at: projectFloor(seat.x, seat.z, floor.half) });
    onFloor.set(seat.level, list);
  }
  unplaced.sort((a, b) => a.name.localeCompare(b.name) || (a.agentId < b.agentId ? -1 : 1));

  const teams: TeamMarker[] = [];
  const stateOf = new Map(input.agents.map((a) => [a.id, a.state]));
  for (const team of input.teams) {
    if (!listed.has(team.floor) || teams.some((t) => t.level === team.floor)) continue;
    const members = team.memberIds.filter((id) => stateOf.has(id));
    teams.push({ teamId: team.id, name: team.name, level: team.floor, count: members.length, worstState: worstState(members.map((id) => stateOf.get(id)!)) });
  }

  const rows: FloorRow[] = floors.map((floor) => {
    const here = onFloor.get(floor.level) ?? [];
    const mode: FloorRow["mode"] = here.length <= GRID.face.cols * GRID.face.rows ? "face" : "dot";
    const grid = GRID[mode];
    const placed = spread(
      here.map((h) => ({ id: h.agent.id, at: h.at })),
      grid.cols,
      grid.rows,
      (id) => ATTENTION[stateOf.get(id) ?? "idle"],
    );
    const dots = here
      .filter((h) => placed.cells.has(h.agent.id))
      .map((h) => dotOf(h.agent, h.seat, h.at, placed.cells.get(h.agent.id)!, grid.cols, grid.rows))
      // Reading order, so the keyboard walks a floor left to right.
      .sort((a, b) => a.row - b.row || a.col - b.col);
    return {
      level: floor.level,
      label: floor.label,
      kind: floor.kind,
      width: floor.half / widest,
      team: teams.find((t) => t.level === floor.level) ?? null,
      mode,
      cols: grid.cols,
      rows: grid.rows,
      dots,
      overflow: placed.overflow.length,
      worstState: worstState(here.map((h) => h.agent.state)),
    };
  });

  const hq = projectWorld(0, 0);
  const places: Place[] = [
    { id: "plaza", kind: "plaza", label: "Plaza", level: null, point: input.plaza ? projectWorld(input.plaza.x, input.plaza.z) : hq },
    ...rows.map((r): Place => ({ id: floorPlaceId(r.level), kind: r.kind === "chief" ? "office" : "floor", label: r.label, level: r.level, point: hq })),
  ];

  return { floors: rows, unplaced, teams, places, count: rows.reduce((n, r) => n + r.dots.length + r.overflow, 0) + unplaced.length };
}

export const floorPlaceId = (level: number): string => `floor:${level}`;

/** The level a floor place id names, or null for any other id. */
export function placeLevel(id: string): number | null {
  const m = /^floor:(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

/** The quick spots on the island that are not a building. */
export type SpotId = "spawn" | "plaza" | "scooter";

/**
 * What a place id names. Ids: "spawn", "plaza", "scooter"; "entrance:hq" or "entrance:<plotId>"
 * (outside a building's front doors; "tower:<plotId>" is the older name of a tower's); "floor:<level>"
 * (an HQ floor); "tower:<plotId>:<level>" (a floor of a studio's tower, 0 its lobby).
 */
export type ParsedPlace =
  | { kind: "spot"; spot: SpotId }
  | { kind: "entrance"; building: string }
  | { kind: "floor"; building: string; level: number };

export function parsePlace(id: string): ParsedPlace | null {
  if (id === "spawn" || id === "plaza" || id === "scooter") return { kind: "spot", spot: id };
  const entrance = /^entrance:(.+)$/.exec(id);
  if (entrance) return { kind: "entrance", building: entrance[1] };
  const hq = placeLevel(id);
  if (hq !== null) return { kind: "floor", building: "hq", level: hq };
  const tower = /^tower:([^:]+)(?::(\d+))?$/.exec(id);
  if (tower) return tower[2] === undefined ? { kind: "entrance", building: tower[1] } : { kind: "floor", building: tower[1], level: Number(tower[2]) };
  return null;
}

/** The place id of a floor of a building ("hq" or a plot id). */
export const floorOf = (building: string, level: number): string => (building === "hq" ? floorPlaceId(level) : `tower:${building}:${level}`);
export const entranceOf = (building: string): string => `entrance:${building}`;

/** Every dot of the model, floors top to bottom, then the ones with no place. */
export const allDots = (model: MapModel): Dot[] => [...model.floors.flatMap((f) => f.dots), ...model.unplaced];

/** The dot of an agent, or undefined. */
export const dotOfAgent = (model: MapModel, agentId: string): Dot | undefined => allDots(model).find((d) => d.agentId === agentId);
