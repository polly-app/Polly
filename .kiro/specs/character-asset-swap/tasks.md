# Implementation Plan: Character Asset Swap

## Overview

Replace the `Business_Male_02` character with one from the Creative Characters Free pack. Build the GLB checker first, inspect the pack from a scratch copy, gate on the licence, produce the GLB, then update the thumbnail and catalog and verify. Only the files in the design's "Files touched" table change.

## Tasks

- [ ] 1. Add the GLB checker
  - [ ] 1.1 Write `web/scripts/characters/check_avatar.py`
    - Standard library only. Read the GLB magic and JSON chunk. Print node names, skin count, external image URIs, animation count, file size and min/max Y.
    - Exit non-zero if a `findBones` bone is missing (spaces and underscores treated as equal), if there is not exactly one skin, or if an image uses an external URI.
    - With `--reference <ref.glb>`, also fail if height differs by more than 5 percent or min Y is more than 0.05 m from 0.
    - Run it on `Business_Male_01.glb` to confirm it passes on a known-good file.
    - _Requirements: 1.3, 3.1, 3.2, 3.3, 3.7_

- [ ] 2. Inspect the pack and check the licence
  - [ ] 2.1 Inspect the Asset_Pack from a scratch copy
    - Copy the three pack files from `~/Downloads` to a `mktemp -d` folder under `/tmp`. Never extract in `~/Downloads`.
    - Run every `unzip` list and extract with a tool timeout of at least 300000 ms. If a zip times out, report it and read the `.blend` with Blender instead.
    - Run `check_avatar.py` on each candidate GLB. Record file name, format, bone names, clip count and size. Pick the New_Character.
    - Locate the licence text. If it does not allow redistribution inside a distributed macOS app, stop and report the terms. Change nothing in the repository.
    - Read the pack only from local paths. Download nothing.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 5.3_

  - [ ] 2.2 Store the licence
    - Write the pack licence text to `web/public/models/characters/LICENSE-CreativeCharacters.txt`. Leave the Rocketbox licence file untouched.
    - _Requirements: 2.3_

- [ ] 3. Produce `Business_Male_02.glb`
  - [ ] 3.1 Write `web/scripts/characters/convert_creative_avatar.py` (only if the pack GLB fails `check_avatar.py`)
    - Usage: `blender -b --factory-startup --python convert_creative_avatar.py -- <source.blend|source.fbx> <out.glb> [<object_name>]`. Local paths only, no network. Use `BLENDER` env var if Blender is not at `/Applications/Blender.app`.
    - Keep only the chosen armature and its meshes. Apply scale to metres, origin at the feet, front toward +Z.
    - Fill `BONE_MAP` from the inspection report to rename bones to the Rocketbox `Bip01 ...` names. Print `MISSING <bone>` and exit non-zero if a `findBones` bone is absent.
    - Rename materials to `_body`, `_opacity`, `_glasses` where needed. Clear animation data. Export GLB with embedded textures, using the same exporter options as `convert_avatar.py`.
    - If the rig is structurally different (missing limb bones or different hierarchy), stop and report. Do not retarget the Shared_Clips.
    - Leave `build.sh` unchanged.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 5.2, 5.3_

  - [ ] 3.2 Install the GLB
    - If the pack GLB passes `check_avatar.py`, copy it to `web/public/models/characters/Business_Male_02.glb` without Blender. Otherwise copy the output of task 3.1.
    - Run `python3 web/scripts/characters/check_avatar.py web/public/models/characters/Business_Male_02.glb --reference web/public/models/characters/Business_Male_01.glb` and require exit 0.
    - _Requirements: 3.1, 3.2, 3.3, 4.1, 5.1_

- [ ] 4. Thumbnail and catalog
  - [ ] 4.1 Replace the thumbnail
    - Render the New_Character, crop to 168x120 and write `web/public/models/characters/thumbs/Business_Male_02.jpg`.
    - _Requirements: 4.2_

  - [ ] 4.2 Update `web/src/office/characters/catalog.ts`
    - If "Navy suit" no longer describes the character, change the label in `entry("Business_Male_02", ...)`.
    - Add one header comment line saying `Business_Male_02` comes from Creative Characters Free (see `LICENSE-CreativeCharacters.txt`).
    - Do not edit `appearance.ts`, any other catalog entry, or any Shared_Clips file.
    - _Requirements: 4.3, 4.4, 4.5_

  - [ ]* 4.3 Write property test for catalog id resolution
    - **Property 1: Catalog ids resolve to themselves**
    - Add a short script (for example `web/scripts/characters/check_catalog.ts`) that loops over every installed `CATALOG` id and asserts `avatarById(id).id === id`. Also assert `avatarById(DEFAULT_USER_APPEARANCE.avatar).id === "Business_Male_02"`.
    - `catalog.ts` reads `import.meta.env.BASE_URL`, so run the script through Vite's runtime (for example `pnpm exec vite-node`) or stub `import.meta.env`. Do not add a test framework.
    - **Validates: Requirements 4.4, 6.6**

- [ ] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Verify the swap
  - [ ] 6.1 Run the automated checks
    - Run `cd web && pnpm typecheck` and `make web-build`. Both must exit 0.
    - Run `git status --short` and confirm only paths from the design's "Files touched" table changed.
    - _Requirements: 4.5, 6.1, 6.2_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP.
- Manual checks, not coding tasks, remain after task 6.1: run `make web-dev` or `make run`, then confirm the user avatar has textures, stands on the floor, faces +Z, and plays idle, walk and sit without skeleton distortion (Requirements 6.3, 6.4). Check the avatar picker thumbnail. Check the Halloween theme (Requirement 6.5). No theme switch exists in `web/src` yet, so record that check as blocked if it is still missing.
- Rollback if a step fails after the GLB is replaced: `git checkout -- web/public/models/characters/Business_Male_02.glb web/public/models/characters/thumbs/Business_Male_02.jpg`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1"] },
    { "id": 3, "tasks": ["3.2"] },
    { "id": 4, "tasks": ["4.1", "4.2"] },
    { "id": 5, "tasks": ["4.3", "6.1"] }
  ]
}
```
