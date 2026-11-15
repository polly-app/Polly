// Work that must run right before the scene renders, after every useFrame has moved the camera:
// culling (CullSystem) and the shadow cascade fit (ShadowSystem). three.js calls
// `scene.onBeforeRender` inside `renderer.render`, after it has updated the world matrices and
// before it culls objects or draws shadow maps, so the selection uses this frame's camera.
// Hooks run in ascending `order`; each render (the main one, reflection probes) gets its camera.

import type { Camera, Object3D, Scene, WebGLRenderer, WebGLRenderTarget } from "three";

export type RenderHook = (gl: WebGLRenderer, scene: Scene, camera: Camera, target: WebGLRenderTarget | null) => void;
type Entry = { order: number; before?: RenderHook; after?: RenderHook };

const installed = new WeakMap<Scene, Entry[]>();

/** Adds a hook pair to the scene. Returns a function that removes it. */
export function addRenderHook(scene: Scene, order: number, before?: RenderHook, after?: RenderHook): () => void {
  let list = installed.get(scene);
  if (!list) {
    const own: Entry[] = [];
    list = own;
    installed.set(scene, own);
    const prevBefore = scene.onBeforeRender;
    const prevAfter = scene.onAfterRender;
    scene.onBeforeRender = function (this: Object3D, ...args: Parameters<Object3D["onBeforeRender"]>) {
      prevBefore.apply(this, args);
      const [gl, s, camera, target] = args as unknown as [WebGLRenderer, Scene, Camera, WebGLRenderTarget | null];
      for (const e of own) e.before?.(gl, s, camera, target);
    } as Object3D["onBeforeRender"];
    scene.onAfterRender = function (this: Object3D, ...args: Parameters<Object3D["onAfterRender"]>) {
      prevAfter.apply(this, args);
      const [gl, s, camera, target] = args as unknown as [WebGLRenderer, Scene, Camera, WebGLRenderTarget | null];
      for (const e of own) e.after?.(gl, s, camera, target);
    } as Object3D["onAfterRender"];
  }
  const entry: Entry = { order, before, after };
  list.push(entry);
  list.sort((a, b) => a.order - b.order);
  return () => {
    const i = list!.indexOf(entry);
    if (i >= 0) list!.splice(i, 1);
  };
}
