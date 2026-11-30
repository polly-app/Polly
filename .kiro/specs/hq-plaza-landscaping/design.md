# Design Document

## Zones

HQ frame: x across the front, +z out of the main door, y up from the forecourt paving. The plaza
disc is 9 cm below the forecourt (`DISC_Y`).

```
                       avenue 0 (front)
              [monument]  |main path|
        [grove: 4 benches  |       |    [fountain, 2 benches,
         round planter,  [bed]  [bed]    lamp, bin]   (off axis)
         tree, lamp]       |bollards|
   ring trees (r 43.5)  lamps (r 36.5, 47)  ring benches (r 36.8)
  ===== ring path r 31.5 to 35.5 (light, dark granite edge bands) =====
   [inner beds r 25.6 to 30.2, between the spurs to the doors and avenues]
        [flags] [tree+uplights]  entrance plaza  [tree+uplights] [flags]
              [bin] [planter+2 benches] | [2 benches+planter] [bin]
                       [pots] [porch/door] [pots]
     [bike rack]                HQ                   [bike rack]
   side door spur ->                              <- side door spur
                     loading dock spur, avenues 1 and 2 behind
```

## Modules

`web/src/office/world/plaza/`:

- `layout.ts`: pure, seeded `plazaLayout(hq)` in the HQ frame: items `{kind, x, z, y, ry, hx, hz}`,
  raised beds (annular sectors and rectangles), plants in the beds, trees (species and size),
  clear zones (door and main path, spawn, ring path, side-door and dock spurs, avenue strips).
  Fixed pieces are placed by hand; ring trees, ring lamps and ring benches go through `tryAdd`,
  which skips any spot that hits a clear zone, a bed or another item. `city.ts` exports the result
  as `HQ_PLAZA` and turns its trees into `STREET_TREES` entries with species and scale.
- `parts.ts`: plaza furniture from Kit primitives: post-top lamp, bollard light, uplight, bin,
  bike rack, flag pole, door pot with a box ball, wayfinding totem, monument, round planter,
  flower planter, the fountain and the bed kerbs. `atAll` places the solid, glow and water kits
  together.
- `buildPlaza.ts`: called from `buildSite` for the HQ. Solid parts go into the HQ's kit and mesher
  (merged into the HQ solid mesh: one collider, no extra draw call); self-lit parts into a glow
  mesh; water into a water mesh; plants into the kit's plant list.
- `Planting.tsx`: every planter's plants on every tower (hedges, shrubs, flowers, grasses), drawn
  as four instanced cull models (16 m chunks, three LODs, near band 14 m, far 70 m). Procedural
  unit plants; the material breaks the surfaces up with world-space noise in colour and normal.
  Flower petals take the instance colour. Static shadow map only (`cascadeShadow: false`).
- `Plaza.tsx`: the two-tone path paving (main path, ring path, spurs, granite edge bands, laid as
  non-overlapping strips over the disc with a polygon offset), the glow mesh (fixed vertex colours) and
  the fountain water (translucent, rippled normals).

- `PlazaModels.tsx`: furniture from real models in `public/models/plaza`, converted from the
  user's downloads: `bench.glb` (cast iron and slatted wood, 1.8 m, ~1.8k triangles, from
  `Bank_02.FBX`, stretched along its length from 1.28 m) and `fountain.glb` (octagonal two-tier
  fountain, ~1k triangles, from the FBX 6.1 ASCII `FontanRender1.fbx` through a small parser; its
  texture was not included, so it is drawn in the towers' stone finish). Kits record where they
  stand (`Kit.model`). Benches are one instanced cull model on every tower and collide through a
  box under each seat; the fountain is one mesh and collides as modelled, with its water (pool,
  bowls, spilling streams, jets) fitted to it in `parts.ts`. Not used: `4.FBX` (water splash,
  574k polygons) and the `.max` scene (3ds Max only).

Shared parts upgraded (`towerParts.ts`, `towerKit.ts`, `towerSurface.ts`): `Kit.rbox` (44-triangle
chamfered box), `Kit.plant`, `Kit.model`, and a procedural stone speckle in the tower solid
material. `bench` is the bench model; `hedgePlanter` and `treePlanter` are bevelled stone with
real planting.

## Lighting

- Self-lit lamp diffusers, bollard bands, uplights and sign panels; no real-time lights.
- (Removed: the default/Halloween theme was removed.) The glow material's colour follows the theme store: neutral by default, amber at Halloween.

## Themes

- Default: flowers in brand colours softened toward white (lime, yellow, white, lavender, sky).
- (Removed: the default/Halloween theme was removed.) Halloween: the plant material turns petals orange or purple, a share of shrubs russet and the
  grasses straw; lamps glow amber. One uniform, no rebuild.

## Collision

- Everything solid is in the HQ solid mesh, so the collider BVH covers it. Bench slats sit at knee
  probe height; bed kerbs are 0.52 m tall so they block from the disc and from the raised
  forecourt; the fountain basin wall is 0.58 m.
- Plants do not collide; they stand inside planters or kerbed beds.

## Performance (headless Chrome, 1280x800, dpr 1, outdoors)

| View | Before | After |
| --- | --- | --- |
| Spawn, looking at the door | 122 calls, 1.05M tris | 140 calls, 1.39M tris |
| World view over the plaza | 123 calls, 1.00M tris | 139 calls, 1.24M tris |
| Seating grove, close | (not measured) | 103 calls, 1.45M tris |

Budget: 150 draw calls, 1.5M triangles. Most of the added triangles are the plaza's trees at
LOD0 near the camera; the model benches add about 8 draw calls and 50k triangles.

## Tests

`world/__tests__/plazaLayout.test.ts`: deterministic; no item or bed in a clear zone; no two items
overlap; everything on the disc; plants only in beds; the expected pieces exist; the fountain is
off the door axis; the spawn point stays open.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: the glow mesh is tinted by theme, amber at Halloween. Built now: one `MeshBasicMaterial` with vertex colours and a fixed warm lamp colour `PLAZA_COL.lamp`; there is no theme input (`web/src/office/world/plaza/Plaza.tsx`, `web/src/office/world/plaza/parts.ts`).
- Plan: flowers in pink, yellow, white, lavender, sky. Built: `PETAL_COLORS` are lime, yellow, white, lavender (purple toward white) and sky (blue toward white) (`web/src/office/world/plaza/parts.ts`).
- Plan: Halloween petals, russet shrubs and straw grasses from one uniform. Removed later: the plant material has no theme uniform, and `interior/themeStore.ts` is deleted (`web/src/office/world/plaza/Planting.tsx`).
