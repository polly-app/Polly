import { describe, expect, it } from "vitest";
import { Matrix4, PerspectiveCamera, Vector3, Vector4 } from "three";
import { footprint, screenMatrix, wantHtml, ZOOM_STEPS, zoomFor } from "../projection";

const VIEW = { w: 1200, h: 800 };
const PLANE = { w: 3, h: 1.5 };
const PX = { w: 2048, h: 1024 };

/** A camera at `at` looking at the origin, and a plane at the origin facing +z (or turned by `yaw`). */
function scene(at: [number, number, number], yaw = 0) {
  const camera = new PerspectiveCamera(42, VIEW.w / VIEW.h, 0.3, 30000);
  camera.position.set(...at);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const viewProj = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const world = new Matrix4().makeRotationY(yaw);
  return { camera, viewProj, world };
}

/** Where a world point lands in the viewport, CSS px (y down). */
function project(p: Vector3, camera: PerspectiveCamera): [number, number] {
  const ndc = p.clone().project(camera);
  return [((ndc.x + 1) / 2) * VIEW.w, ((1 - ndc.y) / 2) * VIEW.h];
}

/** Where an element pixel lands through the CSS matrix (with the perspective divide). */
function throughCss(m: Matrix4, u: number, v: number): [number, number] {
  const p = new Vector4(u, v, 0, 1).applyMatrix4(m);
  return [p.x / p.w, p.y / p.w];
}

describe("screenMatrix", () => {
  it("puts the element's corners on the plane's corners in the viewport", () => {
    for (const [at, yaw] of [
      [[0, 0, 5], 0],
      [[2, 1, 4], 0.3],
      [[-3, -0.5, 6], -0.5],
    ] as const) {
      const { camera, viewProj, world } = scene(at as [number, number, number], yaw);
      const m = screenMatrix(new Matrix4(), viewProj, world, PLANE, PX, VIEW);
      const corners: [number, number, Vector3][] = [
        [0, 0, new Vector3(-1.5, 0.75, 0)],
        [PX.w, 0, new Vector3(1.5, 0.75, 0)],
        [PX.w, PX.h, new Vector3(1.5, -0.75, 0)],
        [0, PX.h, new Vector3(-1.5, -0.75, 0)],
      ];
      for (const [u, v, p] of corners) {
        const [x, y] = throughCss(m, u, v);
        const [ex, ey] = project(p.applyMatrix4(world), camera);
        expect(x).toBeCloseTo(ex, 3);
        expect(y).toBeCloseTo(ey, 3);
      }
    }
  });

  it("stays invertible, so a browser draws it", () => {
    const { viewProj, world } = scene([1, 0.5, 4]);
    const m = screenMatrix(new Matrix4(), viewProj, world, PLANE, PX, VIEW);
    expect(Math.abs(m.determinant())).toBeGreaterThan(0);
  });
});

describe("footprint", () => {
  it("measures the width the plane takes on screen", () => {
    const near = scene([0, 0, 4]);
    const far = scene([0, 0, 12]);
    const fNear = footprint(screenMatrix(new Matrix4(), near.viewProj, near.world, PLANE, PX, VIEW), PX, VIEW);
    const fFar = footprint(screenMatrix(new Matrix4(), far.viewProj, far.world, PLANE, PX, VIEW), PX, VIEW);
    expect(fNear.ok && fNear.inView).toBe(true);
    const [l] = project(new Vector3(-1.5, 0, 0), near.camera);
    const [r] = project(new Vector3(1.5, 0, 0), near.camera);
    expect(fNear.width).toBeCloseTo(r - l, 1);
    expect(fFar.width).toBeCloseTo(fNear.width / 3, 0);
  });

  it("is not ok when part of the plane is behind the camera", () => {
    // Standing at the plane's edge, looking along it.
    const camera = new PerspectiveCamera(42, VIEW.w / VIEW.h, 0.3, 30000);
    camera.position.set(0, 0, 0.5);
    camera.lookAt(-10, 0, 0.5);
    camera.updateMatrixWorld();
    const viewProj = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const f = footprint(screenMatrix(new Matrix4(), viewProj, new Matrix4(), PLANE, PX, VIEW), PX, VIEW);
    expect(f.ok).toBe(false);
  });

  it("is out of view when the plane is off to the side", () => {
    const camera = new PerspectiveCamera(42, VIEW.w / VIEW.h, 0.3, 30000);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 5 - 1);
    camera.rotateY(1.2);
    camera.updateMatrixWorld();
    const viewProj = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const f = footprint(screenMatrix(new Matrix4(), viewProj, new Matrix4(), PLANE, PX, VIEW), PX, VIEW);
    expect(f.ok && f.inView).toBe(false);
  });
});

describe("zoomFor", () => {
  it("starts at the smallest step that covers the on-screen size", () => {
    expect(zoomFor(0.3, 0, 1)).toBe(0.375);
    expect(zoomFor(0.9, 0, 1)).toBe(1);
    expect(zoomFor(1.6, 0, 2)).toBe(1.75);
  });

  it("never goes past the largest zoom allowed", () => {
    expect(zoomFor(3, 0, 1)).toBe(1);
    expect(zoomFor(3, 0, 2)).toBe(2);
  });

  it("goes up at once and down only well under the current step", () => {
    expect(zoomFor(0.6, 0.5, 1)).toBe(0.625);
    expect(zoomFor(0.45, 0.5, 1)).toBe(0.5);
    expect(zoomFor(0.3, 0.5, 1)).toBe(0.375);
  });

  it("always answers one of the steps", () => {
    for (let r = 0.01; r < 3; r += 0.07) for (const cur of [0, ...ZOOM_STEPS]) expect(ZOOM_STEPS).toContain(zoomFor(r, cur, 2));
  });
});

describe("wantHtml", () => {
  const f = (width: number, ok = true, inView = true) => ({ ok, inView, width });
  it("comes up past the show size and goes below the hide size", () => {
    expect(wantHtml(f(200), false, 180, 140)).toBe(true);
    expect(wantHtml(f(160), false, 180, 140)).toBe(false);
    expect(wantHtml(f(160), true, 180, 140)).toBe(true);
    expect(wantHtml(f(120), true, 180, 140)).toBe(false);
  });
  it("never when the plane is behind the camera or out of view", () => {
    expect(wantHtml(f(900, false), true, 180, 140)).toBe(false);
    expect(wantHtml(f(900, true, false), true, 180, 140)).toBe(false);
  });
});
