# Requirements Document

## Introduction

This feature improves the look of the paved plaza around the Polly HQ, where the user spawns. Today it is a flat disc of paving with a ring of 14 planter trees (radius 43.5 m), a few lamps and benches, and hedges at the HQ's side corners. The plaza should feel like a real corporate square: places to sit, warm light, green, water, and small things to look at. This is a high-level, early spec. Details are settled in design.

Where things are in the code now:

- Plaza: radius `PLAZA_RADIUS` 50 m, height `PLAZA_HEIGHT` 4, in `web/src/office/world/island.ts`. Paving is drawn in `Roads.tsx`.
- HQ site: `buildSite()` in `Buildings.tsx` (forecourt, 30 m wide entrance plaza, apron, porch). Layout data is `courtLayout()` in `city.ts`.
- Spawn: `findSpawn()` in `explore/walkable.ts`, 8 to 14 m in front of the HQ door.
- Parts available: `bench`, `lamp`, `bollard`, `hedgePlanter`, `treePlanter` in `towerParts.ts`. Real tree models come from `Trees.tsx`. Bushes and rocks come from `Vegetation.tsx`.

## Requirements

1. **Spawn view.** The first view from the spawn point looks good: the HQ door ahead, a clear central axis, and framed green and light on both sides.
2. **Seating.** Benches along the paths and around the ring, some facing the HQ, some facing each other in pairs. At least two small seating groups (bench, planter, lamp).
3. **Lighting.** Lamp posts along the walking paths and around the ring. They glow warm, always lit. (Removed: the Halloween theme was removed.) Add low bollard lights at the entrance and uplights on the trees nearest the door. Emissive materials only; no new real-time lights.
4. **Planting.** Beds of low shrubs, flowers and grasses along the paths and around the planters. Mix of colours from the brand palette. Use instanced meshes in the same style as `Vegetation.tsx`.
5. **Trees.** Keep the ring. Add a few larger feature trees near the entrance and smaller trees in planters between benches. Use the existing tree models in `Trees.tsx`.
6. **Centre piece.** One focal point on the plaza, off the HQ's front axis so the door stays clear: a round fountain, or a sculpture on a plinth with a Polly mark.
7. **Paths and paving.** Paving pattern that guides the eye: a main path from the avenue to the HQ door, with a ring path and short spurs to the seating. Two paving tones.
8. **Small details.** Bike racks, a bin or two, a signboard or wayfinding post, flag poles at the entrance, a few pots by the door.
9. **Walkability.** Everything solid blocks the player and camera through the existing collider path. The main path and the door stay clear. Nothing sits on the spawn point.
10. **Performance.** Use instancing and the existing cull and LOD system (`world/cull`). Triangles and draw calls added must stay small against the budgets in the `office-performance-and-feel` spec. Measure with its Perf overlay.
11. (Removed: the default/Halloween theme was removed, `interior/themeStore.ts` deleted.) **Themes.** Works in both themes (default and Halloween). Colours come from brand tokens or the existing palette. No hard-coded brand hex.
12. **Stable look.** Placement is seeded, so the plaza looks the same on every launch.

## Later ideas (not in v0.1)

Animated fountain water; birds or pigeons walking the plaza; outdoor cafe with tables and umbrellas; a food cart; fairy lights between trees; seasonal props (pumpkins and cobwebs in the Halloween theme); agents sitting on benches; a small stage for meetings.

## Also in scope

13. **Trees that look like trees.** The `gleditsia_3` model (flat triangular forks in its trunk, leaf cards hanging off bare angular branches) is no longer placed anywhere; `leafy` takes its share.
14. **Real benches and hedges everywhere.** The shared `bench`, `hedgePlanter` and `treePlanter` parts (used on every tower's forecourt and roof garden, not only the HQ) are slatted, bevelled and planted instead of flat boxes.

## Decisions

- Centre piece: a round two-tier fountain, front right of the door.
- Lamps are always lit (self-lit diffusers). (Removed: the Halloween theme, in which they glowed amber, was removed.)
- Agents do not use the benches yet (later idea).
