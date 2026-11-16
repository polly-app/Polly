// The staggered reveal: a few materials per frame, each mesh revealed once.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { REVEAL_PER_FRAME, revealBatches, StaggeredReveal } from "../reveal";

describe("revealBatches", () => {
  it("keeps items that share a key in one batch, at most perFrame keys per batch", () => {
    const items = ["a", "b", "a", "c", "d", "b", "e"];
    const batches = revealBatches(items, (x) => x, 2);
    expect(batches).toEqual([["a", "a", "b", "b"], ["c", "d"], ["e"]]);
  });

  it("returns nothing for nothing", () => {
    expect(revealBatches([], (x: string) => x)).toEqual([]);
  });
});

function floor(materials: number, meshesPer: number) {
  const root = new Group();
  const geo = new BoxGeometry();
  for (let m = 0; m < materials; m++) {
    const mat = new MeshBasicMaterial();
    for (let i = 0; i < meshesPer; i++) root.add(new Mesh(geo, mat));
  }
  return root;
}

const visibleMeshes = (root: Group) => root.children.filter((c) => c.visible).length;

describe("StaggeredReveal", () => {
  it("hides everything, then shows REVEAL_PER_FRAME materials per step", () => {
    const root = floor(7, 2);
    const r = new StaggeredReveal();
    r.start(root);
    expect(visibleMeshes(root)).toBe(0);
    expect(r.running).toBe(true);
    r.step();
    expect(visibleMeshes(root)).toBe(REVEAL_PER_FRAME * 2);
    while (!r.step());
    expect(visibleMeshes(root)).toBe(14);
    expect(r.running).toBe(false);
  });

  it("reveals a mesh only once: a second start shows the seen ones at once", () => {
    const root = floor(4, 1);
    const r = new StaggeredReveal();
    r.start(root);
    r.finish();
    r.start(root);
    expect(r.running).toBe(false);
    expect(visibleMeshes(root)).toBe(4);
  });

  it("leaves meshes hidden by their owners alone", () => {
    const root = floor(2, 1);
    root.children[0].visible = false;
    const r = new StaggeredReveal();
    r.start(root);
    r.finish();
    expect(root.children[0].visible).toBe(false);
    expect(root.children[1].visible).toBe(true);
  });
});
