// The renderer and scene of the Canvas, handed to the development panel. Written by
// InteriorRuntime in development only; nothing reads it in a production build.

import type { Scene, WebGLRenderer } from "three";

export const devRenderer: { gl: WebGLRenderer | null; scene: Scene | null } = { gl: null, scene: null };
