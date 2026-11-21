# Design Document: ceo-office-pass

## Overview

Five independent fixes. Only the agents wall (4) needs new UI; the rest change numbers, an asset, a layout and an arrival path. All web, no backend or Swift changes.

Source: `docs/plans/ceo-office-pass.md`. Code read on 2026-11-21 against `main` (`6aeeb7a`) plus the uncommitted working tree.

## State on 2026-11-21

The working tree already holds most of fixes 1, 2, 3 and 5 (uncommitted, not yet checked in the app). Fix 4 is not started.

| Fix | Code in the working tree | Left |
| --- | --- | --- |
| 1 Speed | `explore/constants.ts` has `WALK_SPEED 2.2`, `RUN_SPEED 6.0`, `ACCELERATION 15`, `DECELERATION 18`, `RUN_CLIP_ABOVE 3.4`, `WALK_CLIP_BELOW 2.9`; `rigTemplate.ts` and `catalog.ts` comments updated | Check by eye and tests |
| 2 Laptop | `build_laptop.py` (new), new `models/interior/laptop.glb`, `modelKit.ts` `LAPTOP` finishes, `CREDITS.md`; no `models-opt/interior/laptop.glb`, so the source loads | Confirm `decorLayout.ts` facing; run `pnpm assets` with `toktx`; check by eye |
| 3 Talk view | `device.css` `[data-layout="talk"]` 16:10 at `min(66cqw, …)`, `.hub-dim`; `talkCamera.ts` `reach` 1.7 / 1.95, `lift` 0.3 | Check at 1440×900 and 2000 px |
| 4 Agents wall | `WallScreen.tsx` still reads `rosterStore`; `wallScreenCanvas.ts` still draws "No agents" | All |
| 5 Call in | `appearBeside` in `agentBehavior.ts`; `bindBrain.ts` uses it with a `mapUi.burst` and reduced-motion guard; `talkStore` arrival `"cut" \| "call"`; `Visitors.tsx`; `talk.test.ts` covers `appearBeside` | Confirm dust warm-up at the desk; check by eye |

## 1. Speed

Measured root motion: brisk walk ~1.5 m/s, run ~2.9 m/s, sprint 5.4 to 5.8 m/s. Walk at 2.2 plays the brisk clip ~1.45× fast. Run at 6.0 reaches the sprint near its own pace, so `dash` becomes all sprint. Clip rate already follows actual speed. The clip switch keeps a 0.5 m/s dead band (3.4 up, 2.9 down) so it does not flicker.

## 2. Laptop

```
build_laptop.py (Blender -b) ─▶ models/interior/laptop.glb ─▶ pnpm assets (toktx) ─▶ models-opt/interior/laptop.glb
                                                     └──────── loaded directly while models-opt has no entry
```

- Cause of the bug: `models-opt/interior/laptop.glb` was built from an older laptop whose lid ran along its side. The source was replaced on Nov 16 and never re-optimized.
- `index.json` in `models-opt` falls back per file to the sources, so dropping the stale entry is enough until the pipeline reruns.
- Material names are the swap keys for `DECOR_SPECS.laptop`. The finishes are theme-independent (`LAPTOP` in `modelKit.ts`).
- Other interior models in `models-opt` are older than their sources too. The rerun fixes them together; check each looks the same or better afterwards.
- Follow `#3d-assets`: apply transforms, `+Z` front, no instancing, `CREDITS.md` line.

## 3. Talk view

```
┌──────────────── window ────────────────┐
│  clear strip  │    tablet 16:10        │
│   (face in    │    ~2/3 window wide    │
│   upper part) │    chat fills it       │
│               │                        │
└───────────────┴────────────────────────┘
       ▲ dim starts at the tablet's left edge
```

- `talkCamera.ts` reads where the tablet's left edge is, so the face is centred in what is left.
- `ShoulderRig`: `reach` caps distance to the face (1.7 m nook, 1.95 m desk); `lift` holds the face above the middle of the window. A floor stops it going tighter than head to knees.
- Under 600 px wide the header's buttons already drop to icons (design steering).

## 4. Agents wall

### Data

| Wall part | From `hubStore` |
| --- | --- |
| Header counts | agents by state: working, needs you, stuck, idle |
| Waiting on you | approvals and asks, oldest first, asker, age |
| Working now | working agents: portrait, current task, latest activity line |
| Team | all agents grouped by floor, with state |
| Departments | `departmentStore`: jobs in progress, items in review (hidden when none) |

A pure function `dashboardModel(hub, departments, now)` returns a small plain object. The wall canvas and the full screen both read it, so their numbers match. It is tested with vitest.

### Wall canvas

- `wallScreenCanvas.ts` draws the model on the existing 2048×1024 canvas texture. Light: card-2 page, white cards, ink text, purple only for counts and the "waiting" number. Uses `brand` / palette tokens, no hex.
- Portraits come from `public/models/characters/portraits/*.webp`, `img.decode()`d before the first draw (perf rule 9).
- Redraw rule: compare a cheap key of the model (ids, states, task text, approval ids, minute bucket) with the last one; draw only on change. Subscriptions to `hubStore` and `departmentStore`, no `useFrame`. A one-minute timer refreshes ages only while the floor is shown.
- Halloween: same layout, theme palette swap only.

### Full screen and key

```
near the wall (5 Hz check) ─▶ OfficeHint "F View the dashboard"
F ─▶ officeUi.open() ─▶ AgentsFullScreen over the 3D ─▶ Esc ─▶ close, mouse look re-armed
```

- New `interior/officeUi.ts` store (open flag, near flag) and `officeKey(e, editable)`, called from the same key path as `deptUi.departmentKey` in `hub/Hub.tsx`.
- New `interior/AgentsFullScreen.tsx`, built like `departments/StudioFullScreen.tsx`: resets explore input, frees the mouse, focuses itself, re-arms mouse look on close.
- Actions reuse what exists: open a chat (the tablet's chat route), answer an approval (the Needs you action), teleport (the map's teleport).
- The hint sits next to `DepartmentHint` with the same style. Reach: in front of the wall, within ~3 m, facing it.
- Before taking F: search `onShortcut(` and `code === "Key` in `web/src`. F is already full screen and the studio walls' key; this is the same "F at a wall" path, so only one can fire at a time.

## 5. Call in

- `talkStore` arrival is `"cut"` (both seated behind the dip) or `"call"` (appears and sits).
- `bindBrain.ts`: on `"call"`, burst at the old spot (the Chief), `appearBeside(guest chair)`, burst there, then the normal sit. Reduced motion skips the bursts.
- `Visitors.tsx` mounts visitors beside the chair, not in the lift. Leaving walks them back to the lift as before.
- Warm the dust material when the desk is staged (`compileAsync` + one hidden draw), so the first burst compiles nothing.

## Testing

| Fix | Automated | By hand (headless Chrome, `#3d-verification`) |
| --- | --- | --- |
| 1 | `slide.property.test.ts`, explore tests | Walk and run outdoors and on a floor; record foot slide and stops |
| 2 | interior tests | Screenshot each laptop from its chair |
| 3 | talk tests | Nook, Chief group, CEO desk at 1440×900 and 2000 px |
| 4 | `dashboardModel` tests; redraw-key test | Wall from the door; F and Esc; numbers vs tablet; no per-frame draws in the perf overlay |
| 5 | `talk.test.ts` `appearBeside` | Call the Chief and a floor agent; time to seated; no new programs |

## Risks

- `pnpm assets` needs `toktx`; without it the build silently ships sources (`#3d-assets`). Check for it first.
- The models-opt rerun touches every interior model, not only the laptop. Compare before and after.
