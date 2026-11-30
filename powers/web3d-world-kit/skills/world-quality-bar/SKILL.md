---
name: "world-quality-bar"
description: "Set the quality bar and working loop for a 3D web world or game in three.js or React Three Fiber: look and frame rate both required, near stays sharp, budgets per device, honest reporting, and when three.js is the right engine. Use when starting a 3D world, judging whether a change can ship, or planning look and performance work."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# World quality bar

## Overview

These rules come from building Polly, a 3D island office in three.js and React Three Fiber
(R3F) that runs inside a Mac app. They decide what ships. The other skills say how.

| Skill | For |
| --- | --- |
| `finding-assets` | Where to get models and textures, licences, safe downloads |
| `model-to-web` | From a downloaded model to a web-ready GLB |
| `blender-headless` | Blender from scripts, safely |
| `light-baking` | Lightmaps and AO from Blender into three.js |
| `materials-and-grade` | Tone mapping, colour grade, glass, sky, surfaces |
| `r3f-performance` | Draw calls, culling, LOD, shadows, warm-up |
| `look-and-perf-checks` | Screenshots, contact sheets and perf numbers from the agent |

## The bar

| Rule | Why |
| --- | --- |
| Look and frame rate are both required | Better-looking but slower does not ship. Faster but visibly worse up close does not ship either |
| Near stays at full quality (Polly: within 25 m) | Savings come from far, hidden and off-screen things |
| Measure every change against budgets | Feel lies; numbers do not |
| Count every pass (shadows, probes, render targets) | A shadow pass is a real second scene |
| It must run on the weakest device you promise | Pick the floor device on day one |
| Report honestly, in plain words | "Not at the reference's level yet" is a valid result |

## Budgets (starting points; re-measure on your devices)

| Target | Draw calls | Triangles a frame | Frame P95 | Long frames (> 50 ms) | New shaders after load |
| --- | --- | --- | --- | --- | --- |
| Desktop | <= 200 | <= 2.8M | <= 16.6 ms | 0 | 0 |
| Laptop | <= 150 | <= 1.5M | <= 16.6 ms | 0 | 0 |
| Laptop at 120 Hz | <= 150 | <= 1.5M | <= 8.3 ms | 0 | 0 |
| Phone | <= 80 | <= 0.5M | <= 16.6 ms | 0 | 0 |

Per model (guidance): small prop < 2k triangles, desk or chair < 5k, tree < 10k, textures <= 2K.
The `page_perf` and `gltf_inspect` tools judge against these presets.

## The loop

1. Before the change: `page_perf` from a fixed view, `baseline_save` if the look must hold.
2. Make the change.
3. `page_contact_sheet` from 3 to 6 views; judge the look.
4. `page_perf` again, `perf_compare` before and after.
5. Over budget: `page_perf_top` names who draws the most. Fix that first.
6. Ship only if both look and numbers hold.

## Style lessons that travel

- Real models beat procedural boxes. Untextured boxes as benches or hedges read as "very squarey".
- Every prop must read as what it is from the play camera, not just in Blender.
- Dense, lived-in spaces that still breathe: about 1.4 m of free walking room in tight corners.
- Still beats "alive" for UI-like 3D: idle sway on a held tablet reads as a bug.
- Vivid, never crushed: replace dull default tone mapping (see `materials-and-grade`).
- Retune neighbours when you recolour a surface: rugs vanish on new floors, concrete blows out under lights.

## When three.js (and R3F) is the right engine

Keep it when the hard parts of the product are web-shaped (UI, chat, voice, multiplayer, an
app shell). In Polly the CPU cost was 1 to 2 ms a frame; the GPU was drowning in content
(29M triangles, 1.3 GB textures, shaders compiled on demand). Content and draw discipline fixed
it, not a new engine. Reconsider only for a large streaming open world, hundreds of animated
characters on screen at once, or console-grade visuals. Expect three.js to reach about 75 to
85% of an offline render; small enclosed rooms bake very well, large glassy exteriors less so.

## Don't

- Don't loosen a budget to make a change pass. Fix the change or agree a new budget on purpose.
- Don't quote headless numbers as real-display numbers. Counts are exact; timings are a guide.
- Don't ship a look you only checked from one angle.
