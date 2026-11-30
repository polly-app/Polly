# Design Document

## Overview

(Not built) This is a one-off asset swap, not a feature with runtime code. The deliverable is a new `web/public/models/characters/Business_Male_02.glb`, its thumbnail, a licence file, and at most one label change in `catalog.ts`. The app code (`Character.tsx`, `pose.ts`, `materials.ts`, `appearance.ts`) stays as it is. The design is the procedure to get a character from the Creative Characters Free pack into that file safely, plus the checks that prove it works.

Key decisions:

- Inspect the pack from a scratch copy, so the files in `~/Downloads` are never modified and a stuck archive does not block anything else.
- Prefer the pack's own GLB. Use Blender only if the GLB fails the format checks.
- Keep the id `Business_Male_02`. Saved appearances and `DEFAULT_USER_APPEARANCE` keep resolving with no code change.
- Make the shared male clips work by giving the new skeleton the Rocketbox bone names, not by retargeting the clips.

## Architecture

```mermaid
flowchart TD
    A[Copy 3 pack files to scratch folder] --> B[List and extract archives, timeout 300 s or more]
    B --> C{Licence allows redistribution in an app?}
    C -- no --> X[Stop and report licence terms]
    C -- yes --> D[Pick candidate, record file, format, bones, clips, size]
    D --> E{Pack GLB passes format and rig checks?}
    E -- yes --> F[Copy GLB to Business_Male_02.glb]
    E -- no --> G[Blender: convert_creative_avatar.py on local .blend or FBX]
    G --> H{Rig has all findBones bones after rename?}
    H -- no --> Y[Stop and report missing bones]
    H -- yes --> F
    F --> I[Thumbnail, licence file, label update]
    I --> J[Verification]
```

## Components and Interfaces

### 1. Pack inspection (Requirement 1)

Run from a shell. The scratch folder is outside the repository.

```bash
SCRATCH="$(mktemp -d /tmp/polly-creative-chars.XXXXXX)"
cp ~/Downloads/Creative_Characters_Free.blend \
   ~/Downloads/Creative_Characters_Free_fbx.zip \
   ~/Downloads/Creative_Characters_Free_glb.zip "$SCRATCH/"
unzip -l "$SCRATCH/Creative_Characters_Free_glb.zip"      # execute_bash timeout: 300000 ms or more
unzip -q "$SCRATCH/Creative_Characters_Free_glb.zip" -d "$SCRATCH/glb"   # same timeout
```

- Every `unzip` call that lists or extracts uses an explicit tool timeout of at least 300000 ms. A first `ls` of `web/public/models/characters` timed out at 120 s in this environment, so assume slow disk access.
- Copy first, extract second. Never extract inside `~/Downloads`.
- For each candidate, record file name, format, bone names, animation clip count and file size. Bone names and clip count come from the GLB JSON chunk (`nodes[].name`, `skins[].joints`, `animations.length`), read with `check_avatar.py` below.
- If a listing times out, report the failing zip and read the `.blend` instead, with `blender -b "$SCRATCH/Creative_Characters_Free.blend" --python-expr "..."` to print armatures and bone names.
- Output is a short inspection report kept in the session, not committed.

### 2. Licence check (Requirement 2)

- Look for a licence or readme file in the archives and in the `.blend` text blocks. If none is found, check the pack's download page and record the URL and terms in the report.
- Gate: if redistribution inside a distributed macOS app is not permitted, stop and report to the user. No repository files change.
- If permitted, save the licence text as `web/public/models/characters/LICENSE-CreativeCharacters.txt`. The existing Rocketbox licence file in that folder stays untouched.

### 3. Format and rig decision (Requirements 3 and 5)

The existing characters set the target. `Character.tsx` and `pose.ts` depend on these facts:

| Need | Where it comes from | Pass condition |
| --- | --- | --- |
| One skinned mesh, embedded textures | `Character.tsx` clones `gltf.scene` | One skin, no external image URIs |
| Body mesh identified | material name ends `_body`, otherwise first skinned mesh | At least one skinned mesh. Name the clothing material `<name>_body` if there are several meshes |
| Hair and glasses alpha | `prepareMaterial` checks `_opacity` and `_glasses` suffixes | Alpha-carrying materials use those suffixes, otherwise they render opaque |
| Bone names | `findBones` plus clip tracks | `Bip01`, `Bip01 Spine1`, `Bip01 L/R Thigh`, `Calf`, `Foot`, `UpperArm`, `Forearm` present (spaces may be stored as `_`, the GLTF loader converts both) |
| Height | Existing male GLBs | Bounding box height within 5 percent of `Business_Male_01.glb` |
| Origin and facing | `Character.tsx` comment: avatars face +Z | Minimum Y near 0, front toward +Z |

Decision rule:

1. If the pack GLB passes every row, copy it to `Business_Male_02.glb`. No Blender.
2. Else if only bone names differ, rename bones in Blender to the Rocketbox names (`Bip01 L Thigh`, and so on) and export. The Shared_Clips then apply unchanged because tracks bind by node name, and `Character.tsx` already drops tracks for bones the avatar lacks.
3. Else if the rig is structurally different (missing limb bones, different hierarchy), stop and report. Retargeting the clips is out of scope for this small swap and would change Shared_Clips, which Requirement 4.5 forbids.

### 4. Conversion script (Requirement 5)

New file `web/scripts/characters/convert_creative_avatar.py`. It follows the style of `convert_avatar.py` but takes only local paths and has no network access.

```text
blender -b --factory-startup --python convert_creative_avatar.py -- <source.blend|source.fbx> <out.glb> [<object_name>]
```

Steps inside the script:

1. Import the source (`bpy.ops.wm.open_mainfile` for `.blend`, `bpy.ops.import_scene.fbx` for FBX). For a multi-character `.blend`, keep only the armature named by `<object_name>` and its child meshes, and delete everything else.
2. Apply scale so height is in metres with the origin at the feet. Rotate so the front faces +Z after export with `export_yup=True`.
3. Rename bones through a `BONE_MAP` dict (new name to `Bip01 ...`). Print `MISSING <bone>` for any `findBones` bone not present afterwards, and exit non-zero.
4. Rename materials where needed (`_body`, `_opacity`, `_glasses`).
5. Clear animation data, then export GLB with embedded WebP textures, using the same exporter options as `convert_avatar.py`.

`BONE_MAP` is filled in after inspection, because the pack's bone names are not known yet. `build.sh` is not changed: it downloads from the network and the new script must not.

### 5. Catalog and thumbnail (Requirement 4)

- `web/public/models/characters/Business_Male_02.glb` is overwritten.
- Thumbnail: render the character in Blender or from the dev server, crop to 168x120, save as `thumbs/Business_Male_02.jpg` (same size as the existing thumbnails).
- Only if "Navy suit" no longer describes the character, change the label in `catalog.ts`:

```ts
entry("Business_Male_02", "<new label>"),
```

- `appearance.ts` is not edited. `DEFAULT_USER_APPEARANCE.avatar` stays `"Business_Male_02"`.
- The header comment in `catalog.ts` says all entries are Rocketbox. Add one line saying `Business_Male_02` comes from Creative Characters Free, so the licence file has a pointer.

### 6. Check script

New file `web/scripts/characters/check_avatar.py`, standard library only. It reads a GLB (4-byte magic, JSON chunk) and prints a report.

```text
python3 check_avatar.py <file.glb> [--reference <ref.glb>]
```

Reported fields: node names, skin count, external image URIs, animation count, file size, and, with a mesh POSITION accessor, the min and max Y. The script exits non-zero if:

- a `findBones` bone is missing (names compared with spaces and underscores treated as equal),
- there is not exactly one skin, or an image uses an external URI,
- with `--reference`, the height differs by more than 5 percent, or minimum Y is more than 0.05 m from 0.

The same script serves the inspection step (pass any candidate GLB) and the verification step.

## Data Models

No new runtime data. Existing types stay as they are:

```ts
type AvatarEntry = { id: string; gender: Gender; label: string; installed: boolean };
```

Files touched:

| Path | Change |
| --- | --- |
| `web/public/models/characters/Business_Male_02.glb` | replaced |
| `web/public/models/characters/thumbs/Business_Male_02.jpg` | replaced |
| `web/public/models/characters/LICENSE-CreativeCharacters.txt` | new |
| `web/scripts/characters/convert_creative_avatar.py` | new, only if conversion is needed |
| `web/scripts/characters/check_avatar.py` | new |
| `web/src/office/characters/catalog.ts` | label and one comment line |

## Error Handling

| Situation | Action |
| --- | --- |
| Archive listing or extraction exceeds the timeout | Report the zip, use the `.blend` |
| No licence found, or redistribution not allowed | Stop, report, change nothing in the repository |
| `findBones` bone missing after rename | Stop, report the bone names (Requirement 3.7) |
| Pack GLB fails format checks | Convert with Blender |
| Blender not at `/Applications/Blender.app` | Use the `BLENDER` env var, as `build.sh` does |
| Height or origin out of range | Fix scale or origin in the conversion script, re-run the check |
| Alpha cards render opaque | Rename the materials with `_opacity` or `_glasses` suffix |

If a step fails after `Business_Male_02.glb` is replaced, restore it with `git checkout -- web/public/models/characters/Business_Male_02.glb web/public/models/characters/thumbs/Business_Male_02.jpg`.

## Verification Steps

1. `python3 web/scripts/characters/check_avatar.py web/public/models/characters/Business_Male_02.glb --reference web/public/models/characters/Business_Male_01.glb` exits 0.
2. `cd web && pnpm typecheck` exits 0.
3. `make web-build` exits 0.
4. `git status --short` lists only the paths in the Files touched table. No other catalog entry, clip file or `appearance.ts` changed.
5. Run `make web-dev` manually and open `localhost:5173/office.html`, or `make run`. Confirm the user avatar shows the new character with textures, feet on the floor, facing +Z, and with idle, walk and sit clips playing without a stretched or twisted skeleton. Check the browser console for errors from `prepareMaterial` or the GLTF loader.
6. Open the avatar picker and check the new thumbnail.
7. Check the Halloween theme. It is switched under Settings, Seasonal decor (`web/src/office/settings/SeasonSettings.tsx`).

## Testing Strategy

The web app has a Vitest suite (`cd web && pnpm test`, for example `web/src/office/characters/__tests__/`). Most criteria are one-off procedure steps or visual checks, so they are covered by the verification steps above, not by automated tests. Property-based testing does not fit asset conversion. One pure lookup is suited to a property check, and it can be run as a short script or added later when a test runner exists:

- **Property test:** for every id in `CATALOG`, `avatarById(id).id === id`. Tag: **Feature: character-asset-swap, Property 1: Catalog ids resolve to themselves**. The catalog is finite, so one pass over all ids is the full run (the 100-iteration minimum does not apply).
- **Example checks:** `avatarById(DEFAULT_USER_APPEARANCE.avatar).id === "Business_Male_02"`, and the `check_avatar.py` result on the new GLB.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Catalog ids resolve to themselves

For any entry in `CATALOG` with `installed` set to true, `avatarById(entry.id)` returns that same entry. This covers `Business_Male_02` and `DEFAULT_USER_APPEARANCE.avatar`, so stored appearances keep resolving to the replaced character after the swap.

**Validates: Requirements 4.4, 6.6**

The other requirements are procedural steps or visual checks and have no universally quantified property. They are covered by the Verification Steps section.

## Changed from plan (synced 2026-12-01, from code at c85d54e)
- Swap `Business_Male_02` for a Creative Characters Free character -> not built. `Business_Male_02` is still the Rocketbox "Navy suit", and the catalog lists only Rocketbox avatars. `web/src/office/characters/catalog.ts`.
- `check_avatar.py`, `convert_creative_avatar.py` and `LICENSE-CreativeCharacters.txt` -> not built. `web/scripts/characters/` holds only `build.sh`, `convert_anim.py`, `convert_avatar.py`, `portraits.mjs`; `web/public/models/characters/` has only `LICENSE-Rocketbox.txt`.
- "No test suite" -> the web app runs Vitest. `web/package.json`, `web/src/office/characters/__tests__/`.
- "No theme switch in `web/src`" -> seasonal decor (Halloween) is a setting. `web/src/office/hub/SettingsTab.tsx`, `web/src/office/interior/seasons/`.
