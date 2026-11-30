import { describe, expect, it } from "vitest";
import type { DrawRecord } from "../src/page/hook.ts";
import { compactGroup, groupDraws, keyOf, perFrame, topDraws } from "../src/perf/top.ts";

let nextId = 1;
type RecInput = Partial<Omit<DrawRecord, "calls" | "tris">> & { calls?: Partial<DrawRecord["calls"]>; tris?: Partial<DrawRecord["tris"]> };
function rec(p: RecInput): DrawRecord {
  return {
    id: nextId++,
    name: "",
    type: "Mesh",
    path: "",
    parent: "",
    materials: ["mat"],
    geometry: "g0",
    instances: 1,
    visible: true,
    frustumCulled: true,
    inFrustum: true,
    pos: [0, 0, 0],
    building: "outdoors",
    floor: null,
    ...p,
    calls: { main: 0, shadow: 0, other: 0, ...p.calls },
    tris: { main: 0, shadow: 0, other: 0, ...p.tris },
  };
}

describe("perf_top grouping", () => {
  const chairs = [1, 2, 3].map((i) => rec({ name: "chair", parent: "desk_pod", geometry: "chairG", materials: ["fabric"], calls: { main: 10, shadow: 10 }, tris: { main: 5000, shadow: 5000 }, pos: [i, 0, 0], building: "hq", floor: 3 }));
  const trees = rec({ name: "trees", type: "InstancedMesh", instances: 450, geometry: "treeG", materials: ["leaves"], calls: { main: 10, shadow: 10 }, tris: { main: 900_000, shadow: 900_000 } });
  const sky = rec({ name: "", type: "Mesh", geometry: "skyG", materials: ["sky"], calls: { main: 10, other: 60 }, tris: { main: 20, other: 120 }, inFrustum: null });
  const records = [...chairs, trees, sky];

  it("keys records by object, name, parent, material or geometry", () => {
    expect(keyOf(chairs[0], "object")).toBe(`#${chairs[0].id}`);
    expect(keyOf(sky, "name")).toBe("(unnamed Mesh)");
    expect(keyOf(trees, "parent")).toBe("trees");
    expect(keyOf(sky, "parent")).toBe("(scene)");
    expect(keyOf(rec({ materials: ["a", "b"] }), "material")).toBe("a+b");
    expect(keyOf(rec({ geometry: "" }), "geometry")).toBe("(none)");
  });

  it("folds into per-frame numbers over 10 frames", () => {
    const g = groupDraws(records, "name", 10);
    const chair = g.find((x) => x.key === "chair")!;
    expect(chair).toMatchObject({ objects: 3, calls: 6, shadowCalls: 3, tris: 3000, shadowTris: 1500, where: "hq floor 3" });
    const unnamed = g.find((x) => x.key === "(unnamed Mesh)")!;
    expect(unnamed).toMatchObject({ calls: 7, otherCalls: 6, inFrustum: null });
  });

  it("ranks by calls and by triangles separately", () => {
    const t = topDraws(records, { by: "name", n: 2, frames: 10 });
    expect(t.groups).toBe(3);
    expect(t.byCalls.map((x) => x.key)).toEqual(["(unnamed Mesh)", "chair"]);
    expect(t.byTriangles.map((x) => x.key)).toEqual(["trees", "chair"]);
  });

  it("hints at instancing when one geometry is drawn by many objects", () => {
    const g = groupDraws(records, "geometry", 10);
    expect(g.find((x) => x.key === "chairG")?.hint).toMatch(/3 separate objects .* InstancedMesh/);
    expect(g.find((x) => x.key === "treeG")?.hint).toBeUndefined();
  });

  it("compacts rows and totals", () => {
    const [chair] = groupDraws(chairs, "parent", 10);
    const row = compactGroup(chair);
    expect(row).toMatchObject({ key: "desk_pod", name: "chair", material: "fabric", objects: 3, calls: 6, shadowCalls: 3, tris: 3000, where: "hq floor 3" });
    expect(row).not.toHaveProperty("otherCalls");
    expect(row).not.toHaveProperty("visible");
    expect(perFrame({ calls: { main: 100, shadow: 50, other: 0 }, tris: { main: 1000, shadow: 10, other: 5 } }, 10)).toEqual({
      calls: { all: 15, main: 10, shadow: 5, other: 0 },
      tris: { all: 102, main: 100, shadow: 1, other: 1 },
    });
  });
});
