// Object layers that split shadow casting between the two sun shadow maps.
//
// - The Shadow_Cascade's camera renders layer 0 and SHADOW_DYNAMIC. Anything on layer 0 with
//   `castShadow` (characters, props, buildings) casts into it when inside its volume, with no
//   change to that object. Vegetation casts through dedicated meshes on SHADOW_DYNAMIC only.
// - The Static_Shadow_Map's camera renders SHADOW_STATIC only: terrain-level static geometry
//   (buildings and the full Vegetation set at LOD1) opts in with `layers.enable(SHADOW_STATIC)`.
// Nothing on 1 or 2 alone is drawn by the main camera, which renders layer 0.
export const SHADOW_DYNAMIC = 1;
export const SHADOW_STATIC = 2;
