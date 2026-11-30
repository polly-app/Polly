---
inclusion: fileMatch
fileMatchPattern: ["web/scripts/**", "web/public/models/**", "web/src/office/interior/modelKit.ts", "web/src/office/interior/FurnitureKit.tsx", "**/CREDITS.md"]
---

# 3D world: assets, models and placement

Formats, sources, licences, the conversion recipe, compression, and placement lessons. Triangle budgets: `#3d-performance`. AO and texture bakes: `#3d-lighting-materials`.

## Formats

| Format | Use |
| --- | --- |
| GLB / glTF | First choice |
| `.blend` | Good |
| FBX | Via Blender. FBX 6.1 ASCII can't be read by Blender or three's FBXLoader (the fountain needed a small parser to OBJ) |
| OBJ | Loses materials and rigs |
| `.max` (esp. V-Ray / Corona) | Unusable on a Mac |
| `.3ds` | Needs a Blender add-on |

## Sources

- **Poly Haven** models and textures, CC0, scriptable via `api.polyhaven.com`.
- **ambientCG** textures (Carpet012, WoodFloor051, Terrazzo013, Marble012, Fabric030).
- **Sketchfab** CC-BY, with a credit line.
- **Microsoft Rocketbox** characters, MIT, 417 animation clips on its own skeleton (no Mixamo needed).
- **The owner's downloads.** Use them when given.
- **Reject rather than decimate** hero assets of hundreds of thousands to millions of triangles (1.7M cherry tree, 574k water sculpt, 480k iMacs, ~1M sofa, ~1M elevator). 150 to 340 MB downloads are offline "archviz" assets: style references only.

## Licences

- Check before shipping. "Royalty free, no AI" or no-redistribution licences conflict with a public repo.
- Record every source in `web/public/models/**/CREDITS.md`.
- Gaps today: plaza bench and fountain have no credit entry; the laptop's licence is unknown; `interior/CREDITS.md` lists removed floor textures and lacks the new Poly Haven floors.

## Handling downloads safely

- Copy or extract into a fresh empty scratch directory.
- Inspect headless: `blender -b --factory-startup --disable-autoexec`.
- Never run scripts that ship inside a download.

## Model conversion recipe (laptop and bench are the templates)

1. Import. Delete extra variants (open/closed) and backdrops.
2. **Apply transforms** (location, rotation, scale). Unapplied rotation flipped the laptop screen.
3. **Normalise units.** Many files are centimetres; scale from a known real dimension. Stretch along length only if needed, keeping seat height and depth.
4. **Merge materials into a few named ones**, so the app swaps by name (`MODEL_SPECS` / `DECOR_SPECS` in `web/src/office/interior/modelKit.ts`, `screen:` material, `mount:"wall"`). Drop logos and branding.
5. **Decimate.** Ratio 0.4 took 24k -> 5.6k triangles. For detail that must stay, use a two-pass decimate with an "unseen" vertex group.
6. **Export GLB, then gltf-transform:**
   ```
   gltf-transform optimize --compress meshopt --texture-compress webp --texture-size 1024 \
     --simplify true --simplify-ratio 0.12–0.6 --simplify-error 0.001–0.002
   ```
   Use `--palette false` and **no instancing** (instancing with baked transforms turned chairs into "stacked drums"). Convert quantised attributes to float before baking any transform.
7. **Check orientation.** Screen normals face +z, the kit's front.
8. `pnpm bake:ao --only <model>` for AO, then `pnpm assets` for the KTX2 / meshopt build.
9. Wrap optional models in an error boundary, so a missing GLB degrades gracefully.

## Build-time compression (`web/scripts/assets/optimize.mjs`)

- KTX2 via Khronos `toktx` 4.4.2 (official Khronos package, path in `TOKTX`; Homebrew has no formula).
- Characters: colour and normal at 2048 UASTC, no RDO; roughness at 1024. Geometry meshopt, 16-bit attributes on characters, `medium` on props.
- Output goes to `models-opt/` (git-ignored), built at `pnpm build` with a cache: ~20 min first build, ~2 s after. `models-opt/index.json` falls back per file to the sources.
- Result: character textures 1152 -> 288 MB, peak 1303 -> 676 MB.
- Missing `toktx` silently ships uncompressed sources with one warning. Check for it.

## Characters (`web/scripts/characters/build.sh`, headless Blender)

- **Don't double-compress.** 1K -> JPEG -> WebP made characters soft. Keep native 2K, compress once to KTX2.
- Settings came from a close-up test with the face at 0.6 m: UASTC 2048 no RDO gave p99 error 3; RDO on normals added grain; colour at 1024 lost the tie pattern and lip line.
- **Default gltf-transform quantization (14/10/12-bit) shifts shading on noses and brows.** Use 16-bit on hero characters (~5% larger).
- **Don't use `--normal_mode`.** three.js doesn't read its X/Y layout.
- Unused today: face blendshapes (15 visemes, 48 expressions). Wanted clips: seated typing, raised hand, thinking, frustrated, sit-down/stand-up, talking, listening.

## Other Blender work

- `web/scripts/agents/convert_tablet.py` built the generic tablet from an FBX: branding, camera cluster and buttons stripped, ~3.5k triangles.
- **Preview loop:** render 4 views from the app's camera, tile into one contact sheet per iteration. Fastest way to iterate a pose or fit.

## Placement and composition

- **Plaza** (`web/src/office/world/plaza/`): a pure, seeded, tested layout in HQ-local coordinates. Tests check determinism, clear zones, no overlaps, reachable spawn. Main path with bollards and beds; ring path with lamps and benches; raised kerbed beds; two-tier fountain **off the door axis**; seating grove; feature trees with uplights; pots by the door; bike racks, bins, totem, avenue monument. Solid parts merge into the HQ mesh (collide at no draw cost). First pass hit 2.14M triangles; trimmed to 1.38 to 1.45M at 140 calls.
- **Collision:** check with a 0.4 m "knee ray" toward every item. Thin seats need box colliders underneath (the ray passes under the seat). Kerbs must clear forecourt height.
- **Walls:** decor is placed by its back face (`mount:"wall"`), so it hangs proud of slats and plaster. No general wall-item overlap check yet.
- **Booths:** low open sofas in facing pairs, never tall pods in rows.
- **Spacing:** ~1.4 m breathing room in tight corners.
- **Entrances:** glazing goes from painted rooms to see-through on approach; walking away it closes before the lobby hides, so the tower never looks hollow. The lobby casts no sun shadows from outside (saved 48 calls).
- **Lift floor number:** a depth-tested canvas-texture counter (`interior/liftCounter.ts`), not a DOM overlay. Plus an eye-level call panel, because the follow camera looks down.
- **Rugs:** one piece, bevelled edge. Share `DECAL_OFFSET` (-2/-2) with the shade layer; `floorTextures.ts` hard-codes the same offset, keep them equal. Heights: patch 4 mm < rug 12 to 14 mm < shade 16 mm. Linings 4 mm proud of the jamb fixed lift-door z-fighting.
- **Map:** illustrated SVG in Sticker + Puffy, computed once from `island.ts` / `city.ts`. No `useFrame`; the player marker updates at ~10 Hz only while open.
- **Game floor:** table on level 26, ball gets a blob shadow, view mounts only while a match is live, physics uses only `+ - * /` and `sqrt`.

## Do not

- Do not run code from downloads, or open them with autoexec on.
- Do not ship an asset without a `CREDITS.md` line and a compatible licence.
- Do not decimate million-triangle hero assets into the scene.
- Do not double-compress textures, use `--normal_mode`, or default quantization on hero characters.
- Do not use gltf-transform instancing on furniture.
- Do not commit `models-opt/`.
