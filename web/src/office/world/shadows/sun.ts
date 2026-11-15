// The outdoor sun and sky light values, shared by the ShadowSystem's sun and the impostor shader
// (which lights baked normals with them). The hemisphere light itself is mounted in
// OfficeScene.tsx with the same values; keep the two in step.
export const SUN_LIGHT = { color: "#fff3dc", intensity: 2.7 } as const;
export const HEMI_LIGHT = { sky: "#dde8f4", ground: "#8f9670", intensity: 1.5 } as const;
