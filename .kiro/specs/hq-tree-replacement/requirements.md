# Requirements Document

## Introduction

Some trees in the world do not read as trees (user image 2). Replace them with proper tree models.

## Requirements

1. Find which tree kind looks wrong (candidates: `Trees.tsx` stand-ins, the planter trees from `towerParts.ts`, the blob trees in `Vegetation.tsx`). Confirm with the user from image 2.
2. Remove that kind everywhere it is placed.
3. Replace it with the real GLB trees already in `web/public/models/trees` (honey locust, leafy, pine, palms), or a new model the user supplies.
4. Same density and spacing as before, so the layout does not shift.
5. Collision, culling and LOD still apply (`world/cull`).
6. Works in both themes; colours from brand tokens or the existing palette.
