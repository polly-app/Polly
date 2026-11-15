// Destination_Ready: a floor is ready for the lift doors to open when it is mounted, its shader
// programs are compiled, its textures are uploaded and its colliders are built. Pure.

export type ReadyParts = { mounted: boolean; compiled: boolean; texturesUploaded: boolean; collidersBuilt: boolean };

export const NOT_READY: ReadyParts = { mounted: false, compiled: false, texturesUploaded: false, collidersBuilt: false };

/** True only when all four parts are. */
export function isDestinationReady(p: ReadyParts): boolean {
  return p.mounted && p.compiled && p.texturesUploaded && p.collidersBuilt;
}
