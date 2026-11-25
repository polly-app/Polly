// The interior's building for a department's tower: its plot's lot, the department's name and its
// kind's look (`look.interior` in the config: colours over the theme, furniture choices). Pure. The
// same department in the same tower with the same look gives the same object, so moving the interior
// into it twice is one move.

import { departmentBuilding, type Building, type InteriorLook, type StudioFurniture } from "../../interior/building";
import { DEFAULT_STUDIO_FURNITURE } from "../../interior/deptLayouts";
import type { DepartmentsData } from "../departmentState";
import { kindOf } from "../departmentState";
import { plotById } from "../plots";
import type { Department, DepartmentKind, InteriorLookSpec } from "../types";

/** The pieces each furniture slot may be: anything else in a config falls back to the default. */
const ALLOWED: { [K in keyof StudioFurniture]: readonly StudioFurniture[K][] } = {
  workplace: ["desk", "diningTable"],
  lounge: ["sofa", "leatherSofa"],
  table: ["meetingTable", "diningTable"],
  plant: ["tallPlant", "planter", "plant"],
  rug: ["rug", "rugAlt", "rugLarge"],
  storage: ["shelf", "bookcase", "credenza"],
};

const HEX = /^#[0-9a-f]{6}$/i;
const colours = (m: Record<string, string> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => typeof v === "string" && HEX.test(v)));

/** A kind's interior look from its config, checked: unknown pieces and bad colours are left out. */
export function interiorLook(kind: Pick<DepartmentKind, "id" | "look">): InteriorLook {
  const spec: InteriorLookSpec = kind.look.interior ?? {};
  const furniture = { ...DEFAULT_STUDIO_FURNITURE };
  for (const slot of Object.keys(ALLOWED) as (keyof StudioFurniture)[]) {
    const want = spec.furniture?.[slot];
    if (want && (ALLOWED[slot] as readonly string[]).includes(want)) (furniture as Record<string, string>)[slot] = want;
  }
  const palette = colours(spec.palette);
  const halloween = colours(spec.halloween);
  // The key names the look in every cache: the kind and what it sets, so a changed config is a new look.
  const wall = kind.look.wall === "designs" ? "designs" : "media";
  const key = `${kind.id}:${JSON.stringify([palette, halloween, furniture, wall])}`;
  return { key, palette, halloween, furniture, wall };
}

const cache = new Map<string, Building | null>();

/** The building of a department, or null when its tower has no interior (round, terraced, too narrow). */
export function towerBuildingOf(data: DepartmentsData, dept: Department): Building | null {
  const plot = plotById(dept.plotId);
  const kind = kindOf(data, dept);
  if (!plot || !kind) return null;
  const look = interiorLook(kind);
  const key = `${dept.plotId}|${dept.id}|${dept.name}|${look.key}`;
  if (cache.has(key)) return cache.get(key)!;
  const b = departmentBuilding(plot.id, plot.lot, { id: dept.id, name: dept.name }, look);
  cache.set(key, b);
  return b;
}

/** The building of the department in tower `plotId`, if one is there, ready, and its tower can be walked into. */
export function towerBuildingAt(data: DepartmentsData, plotId: string): Building | null {
  const dept = Object.values(data.departments).find((d) => d.plotId === plotId && d.status === "ready");
  return dept ? towerBuildingOf(data, dept) : null;
}
