// Reflection probes skip the interior and the characters, and only probe renders do.
import { Bone, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Skeleton, SkinnedMesh, WebGLCubeRenderTarget, WebGLRenderTarget, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";
import { installProbeSkip } from "../probeSkip";

function setup() {
  const scene = new Scene();
  const interior = new Group();
  const tower = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  const person = new SkinnedMesh(new BoxGeometry(), new MeshBasicMaterial());
  person.bind(new Skeleton([new Bone()]));
  scene.add(interior, tower, person);
  const off = installProbeSkip(scene, () => [interior, null]);
  const seen: boolean[][] = [];
  const render = (target: WebGLRenderTarget | null) => {
    const gl = {} as WebGLRenderer;
    const cam = new PerspectiveCamera();
    (scene.onBeforeRender as unknown as (...a: unknown[]) => void)(gl, scene, cam, target);
    seen.push([interior.visible, tower.visible, person.visible]);
    (scene.onAfterRender as unknown as (...a: unknown[]) => void)(gl, scene, cam, target);
  };
  return { interior, tower, person, render, seen, off };
}

describe("installProbeSkip", () => {
  it("hides the roots and skinned meshes for a cube render only, and shows them again after", () => {
    const t = setup();
    t.render(new WebGLCubeRenderTarget(8));
    t.render(null);
    t.render(new WebGLRenderTarget(8, 8));
    expect(t.seen).toEqual([
      [false, true, false],
      [true, true, true],
      [true, true, true],
    ]);
    expect([t.interior.visible, t.tower.visible, t.person.visible]).toEqual([true, true, true]);
  });

  it("leaves what was already hidden hidden", () => {
    const t = setup();
    t.interior.visible = false;
    t.render(new WebGLCubeRenderTarget(8));
    expect(t.interior.visible).toBe(false);
    t.off();
  });
});
