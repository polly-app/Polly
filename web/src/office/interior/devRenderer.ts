// The renderer, scene and camera of the Canvas, handed to the development panel. Written by
// InteriorRuntime in development only; nothing reads it in a production build.

import type { Camera, Scene, WebGLRenderer } from "three";

export const devRenderer: { gl: WebGLRenderer | null; scene: Scene | null; camera: Camera | null } = { gl: null, scene: null, camera: null };
