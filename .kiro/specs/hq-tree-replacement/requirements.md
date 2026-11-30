# Requirements Document

## Introduction

Some trees in the world do not read as trees (user image 2). Replace them with proper tree models.

## Requirements

1. The tree kind that looks wrong is the `gleditsia_3` model in `Trees.tsx`: flat triangular forks in its trunk.
2. Remove that kind everywhere it is placed.
3. Replace it with `leafy`, a real GLB tree already in `web/public/models/trees`.
4. Same density and spacing as before, so the layout does not shift.
5. Collision, culling and LOD still apply (`world/cull`).
6. (Removed: the default/Halloween theme was removed, `interior/themeStore.ts` deleted.) Works in both themes; colours from brand tokens or the existing palette.
