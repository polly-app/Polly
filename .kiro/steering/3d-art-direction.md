---
inclusion: manual
---

# 3D world: quality bar and art direction

What the owner wants the 3D island, towers, interiors and characters to look like, and what reads as cheap. Written from the 3D work of 2026-11-14 to 2026-11-18. Companion docs: `#3d-performance`, `#3d-lighting-materials`, `#3d-assets`, `#3d-verification`.

## Quality bar (non-negotiable)

- **Quality and frame rate are both required.** Better-looking but slower does not ship. Faster but visibly worse up close does not ship either.
- **Near stays at full quality.** Anything within 25 m (`Near_Zone`) renders at source quality. Savings come from far, hidden or off-screen things.
- **It must run on other Macs.** Reference machine is an M5 / 24 GB. The intended floor is an 8 GB M1. Quality tiers for weaker Macs are not built yet.
- **Keep three.js + React Three Fiber.** CPU was 1 to 2 ms a frame; the GPU was drowning in content (29M triangles, 1.3 GB textures, on-demand shaders). The product's hard parts (agents, voice, panels, multiplayer, WKWebView bridge) are web-shaped. Reconsider only for a large streaming world, hundreds of animated characters on screen, or console-grade visuals.
- **Target: close to offline renders, not identical.** three.js reaches roughly 75 to 85% of the reference renders. The look comes from lighting, materials and composition, not polygon count. Small enclosed rooms bake very well; large glassy exteriors won't quite match.
- **Report honestly.** Plain language, no jargon, and say the gaps ("not at the level of your reference images yet").

## Style

- **Stylized realism, close to The Sims 4.** Not cartoony ("feels not that serious product"), not a dungeon, not a "game" look.
- **No low poly, no toy buildings.**
- **Real models beat procedural boxes.** Untextured boxes as hedges, benches, arcade cabinets or tables are rejected ("very squarey"). When the owner supplies a downloaded model, use it, even over a decent procedural one.
- **Every prop must read as what it is.** Failures so far:

| Looked wrong | Why | Fix used |
| --- | --- | --- |
| Receptionist with no computer | Reads as unfinished | Give every work spot its tools |
| Tall glass or roofed booths in a row | "Looks like washrooms" | Low open booth sofas in facing pairs across a coffee table |
| Tall flat coloured slab behind reception | Reads as a placeholder | Low walnut credenza, view through the glass kept |
| Empty glass with nothing behind it | Reads as fake | Put a real room or reveal behind glass |
| Solid water curtains on the fountain | "Big blue shells" | Thin streams plus jets |

- **Dense, lived-in interiors that still breathe.** Sparse floors read as unfinished ("do more furni"). A stuffed room is also wrong (the CEO office was "stuffed into the small place"). Zones with a clear purpose and walking space; about 1.4 m of breathing room in tight corners.
- **Still beats "alive" for UI-like 3D.** Idle sway, drifting reflections and "breathing" on the raised tablet read as "why is the tab moving?" and were removed.

## Colour and palette

- **Vivid, never crushed.** ACES was replaced because everything looked dull; then a black lift was added because "the blacks are too black". See `#3d-lighting-materials` for the grade.
- **Warm, modern Scandinavian / IKEA.** Use light oak, smoked oak, white or off-white ceramics, Carrara, terrazzo. Avoid terracotta, orange-brown herringbone and "clay" tones (pots and vases are white).
- **No dark blue or navy interiors.** Warm palettes inside buildings.
- **One accent wall and one dark element per room.** Defaults in `web/src/office/interior/palette.ts`:

| Room | Accent |
| --- | --- |
| Meeting rooms | Deep sage `#45604f`, with a 1.9 x 1.08 m "screen off" display centred on it |
| Kitchen | Muted clay `#a46e5a` |
| Lobby | Slate blue `#4e6273` |

  Everything else stays neutral: off-white walls, warm oak, black metal for mullions, legs and pots, warm-charcoal sofas.
- **Retune neighbours when a surface changes.** New floors made oatmeal rugs vanish and taupe clash with smoked oak; concrete by the lift blew out under the lift lights. Check what sits next to anything you recolour.
- **Brand hex values only from brand tokens** (`tech.md` rule 2). A test enforces it.
- **Halloween is deferred.** New visuals must still work in both themes (no crash, nothing unreadable), but spend no polish time on Halloween until asked. Notes for later: the interior is too purple (flat neon purple reads cheap); mood should come from amber light pools on dark aubergine, not from darkening everything; there is no outdoor Halloween variant.

## Sky, sun, water, buildings

- **Sun near noon** (11:30 to 12:30 feel, short shadows): 62 degrees elevation.
- **The sky must look natural.** "Different" is not enough; keep iterating until it reads as real.
- **Glass towers: properly reflective and shining**, with real fins, crowns, rooftop plant, proper bases with entrances, clean road joins (no road that stops abruptly or leaks into a base), and no empty plaza centre.
- **Departments reuse existing towers.** Dress them (banners, totem, lawn landmark, lobby glow); never change tower meshes or add a new building for a department.
- **An entrance shows the inside before you arrive, and never freezes.** See `#3d-performance` for how.

## Characters

- **Microsoft Rocketbox avatars** (MIT). Make them sharper, not a different style. A stylized single-body kit (Creative Characters) was rejected: "the previous ones are better".
- Office clothing only: no police, fire or construction uniforms.
- No glasses or headset accessories.
- No recolour customization (colour leaked between garments and skin, hair tint hit only some strands). Pick a character instead.
- **Third-person controls are GTA-style:** hover to look (no drag), no zoom, character centred, camera never enters buildings, a real run clip (not a sped-up walk), smooth animated camera switches, feet never sink, cursor never sticks or escapes the window, Esc never exits fullscreen.

## Tablet and 2D/3D UI

- **Sticker + Puffy** is the 2D direction (`design-lab/DIRECTION.md`). Agent faces are sticker portraits rendered from the same Rocketbox GLBs.
- **Open question, don't act on it unasked:** whether to restyle the 3D world toward the toy look.
- **The tablet is generic.** No logo, notch or home button. Call it "tablet", not iPad.
- **No hands.** Capsule hands looked "horrible"; a realistic rigged hand clashed with the style and had a no-redistribution licence. If hands return, they must be stylized and properly licensed.
- **The tablet holds still and fills the window** to 16 px from each edge.

## Open look items (2026-11-18)

- **World:** blocky tower reflections up close; HQ plaza trees look small from high up; some short driveways; the CEO suite's loud purple velvet bench.
- **Interior:** office-floor pendants and feature walls unbaked; decor (floor lamps, pots) has no contact stamps; lift sill z-fighting risk; glare patch near the lobby entrance; rug audit incomplete; no wall-item overlap test.
- **Departments:** residents only sit; round and terraced towers (1, 3, 7, 12) can't be entered; no baked look for tower floors; the map doesn't list towers; Halloween inside towers never checked by eye.
- **Characters:** Rocketbox looks dated in full-screen face close-ups.
- **Models wanted:** wall task board, keyboard and mouse, lead desk, huddle table, headset, desk clutter, team sign, break corner.
- **Unused downloads worth a look:** `ultrawide_monitor.glb`, `Office+desk.zip`, the Minotti seating set, the `638…` CEO office zip.
- **New buildings** each need one special thing you'd walk over to watch: App Factory (phones on stands), Call Center, Research Library, Sound Stage ("ON AIR" booth), Game Studio (arcade cabinet), Money Office (vault door).

## Do not

- Do not ship a procedural box where a real model is expected.
- Do not use navy, clay, terracotta or crushed blacks indoors.
- Do not add motion to UI-like 3D for "life".
- Do not change tower meshes for departments.
- Do not add recolouring, uniforms, glasses or headsets to characters.
- Do not polish Halloween until asked.
