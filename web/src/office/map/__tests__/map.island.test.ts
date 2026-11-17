import { describe, expect, it } from "vitest";
import { findSpawn } from "../../explore/walkable";
import { LOTS } from "../../world/city";
import { ROADS } from "../../world/island";
import { ART_SIZE, islandArt } from "../islandArt";
import { ISLAND_HALF, projectWorld } from "../mapModel";

/** Every number in an SVG path or points string. */
const numbers = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("the island drawing", () => {
  const started = performance.now();
  const art = islandArt();
  const took = performance.now() - started;

  it("is built once and is quick to build", () => {
    expect(islandArt()).toBe(art);
    // Built when the map first opens: it must not be felt.
    expect(took).toBeLessThan(250);
  });

  it("keeps the whole island inside the drawing, the sea all round", () => {
    for (const path of [art.shallows, art.sand, art.grass]) {
      expect(path.startsWith("M")).toBe(true);
      expect(path.endsWith("Z")).toBe(true);
      for (const v of numbers(path)) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(ART_SIZE);
      }
    }
  });

  it("puts the HQ in the middle of the plaza, with its doors toward the spawn", () => {
    expect(art.hq.x).toBeCloseTo(ART_SIZE / 2, 0);
    expect(art.hq.y).toBeCloseTo(ART_SIZE / 2, 0);
    expect(art.plaza.r).toBeGreaterThan(60);
    const spawn = projectWorld(findSpawn().x, findSpawn().z);
    const door = { x: art.hq.door.x / ART_SIZE, y: art.hq.door.y / ART_SIZE };
    // The door is on the side of the HQ the player spawns on.
    expect(Math.sign(door.x - 0.5)).toBe(Math.sign(spawn.x - 0.5));
    expect(Math.sign(door.y - 0.5)).toBe(Math.sign(spawn.y - 0.5));
    expect(numbers(art.hq.points)).toHaveLength(16);
  });

  it("draws every road and every other tower", () => {
    expect(art.roads).toHaveLength(ROADS.length);
    expect(art.roads.filter((r) => r.main).length).toBeGreaterThanOrEqual(6);
    expect(art.roads[0].d.endsWith("Z")).toBe(true);
    expect(art.lots).toHaveLength(LOTS.length - 1);
  });

  it("uses the same transform as the dots", () => {
    const lot = LOTS[3];
    const p = projectWorld(lot.x, lot.z);
    expect(art.lots[2].cx).toBeCloseTo(p.x * ART_SIZE, 0);
    expect(art.lots[2].cy).toBeCloseTo(p.y * ART_SIZE, 0);
    expect(ISLAND_HALF * 2).toBeGreaterThan(560);
  });

  it("has woods, none of them on the plaza", () => {
    expect(art.woods.length).toBeGreaterThan(20);
    expect(art.woods.length).toBeLessThan(400);
    for (const w of art.woods) expect(Math.hypot(w.x - art.plaza.x, w.y - art.plaza.y)).toBeGreaterThan(art.plaza.r);
  });
});
