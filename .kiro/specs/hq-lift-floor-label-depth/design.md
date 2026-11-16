# Design Document

See `interior/Lift.tsx`, `interior/floorLabel.ts`, `interior/liftFrame.ts`. Likely a material with `depthTest: false` or a high `renderOrder`, or a DOM label (`Html`) that ignores depth. Fix by enabling depth test and setting a sane render order; if it is a DOM overlay, hide it by occlusion (as in `explore/occlusionEase.ts`) or move it into the scene.
