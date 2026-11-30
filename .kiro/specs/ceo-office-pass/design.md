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

Measured root motion: brisk walk ~1.5 m/s, run ~2.9 m/s, sprint 5.4 to 5.8 m/s. Walk at 3.3 plays the brisk clip about twice as fast. Run at 7.8 is past the sprint's own pace, so `dash` is all sprint, sped up by about a third. Clip rate already follows actual speed. The clip switch keeps a 0.5 m/s dead band (4.5 up, 4.0 down) so it does not flicker.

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
│   (face in    │    ~3/4 window wide    │
│   upper part) │    chat fills it       │
│               │                        │
└───────────────┴────────────────────────┘
       ▲ dim starts at the tablet's left edge
```

- `talkCamera.ts` reads where the tablet's left edge is, so the face is centred in what is left.
- `ShoulderRig`: `reach` caps distance to the face (2.25 m nook, 2.4 m desk); `lift` (0.22) holds the face above the middle of the window. There is no separate floor; the `reach` values keep the whole seated figure in the strip.
- Under 600 px wide the header's buttons already drop to icons (design steering).

## 4. Agents wall

### Data

| Wall part | From `hubStore` |
| --- | --- |
| Header and Team counts | agents by state: working, needs you, stuck, idle |
| Waiting on you | approvals and asks, oldest first, asker, age |
| Working now | working agents: portrait, current task, latest activity line (full screen only) |
| Activity log | the latest lines of `activityLog.ts`, with time, floor, status and how long (wall and full screen) |
| Team | all agents grouped by floor, with state |
| Departments | `departmentStore`: jobs in progress, items in review (hidden when none) |

A pure function `dashboardModel(hub, departments, now, floorOf, log)` returns a small plain object. The wall canvas and the full screen both read it, so their numbers match. It is tested with vitest.

### Wall canvas

- `wallScreenCanvas.ts` draws the model on the existing 2048×1024 canvas texture. Light: a soft grey page, white cards, ink text, a colour per state (green, amber, red, slate, blue) on chips and bars. The colours are `DASH_LOOK` in `wallScreenCanvas.ts`; only the purple comes from `brand`.
- Near enough to read, the same layout shows over the texture as live HTML (`interior/WallDashboard.tsx` through `ScreenHtml`); the texture is what shows from afar.
- Portraits come from `public/models/characters/portraits/*.webp`, `img.decode()`d before the first draw (perf rule 9).
- Redraw rule: compare a cheap key of the model (`dashboardKey`: counts, asks with ages to the minute, people, departments, log rows, date) with the last one; draw only on change. Subscriptions to `hubStore`, `departmentStore`, `deskStore` and `activityLog`, no `useFrame`. A 30 s timer redraws when the key has changed.
- Halloween: (Not built) no theme palette swap; every theme uses the one light `DASH_LOOK`.

### Full screen and key

```
near the wall (5 Hz check) ─▶ OfficeHint "F View the dashboard"
F ─▶ officeUi.open() ─▶ AgentsFullScreen over the 3D ─▶ Esc ─▶ close, mouse look re-armed
```

- New `interior/officeUi.ts` store (open flag, near flag) and `officeKey(e, editable)`, called from the same key path as `deptUi.departmentKey` in `hub/Hub.tsx`.
- New `interior/AgentsFullScreen.tsx`, built like `departments/StudioFullScreen.tsx`: resets explore input, frees the mouse, focuses itself, re-arms mouse look on close.
- Actions reuse what exists: open a chat (`hubUi.openChat`), answer an approval (`hubStore.resolve`), teleport (`teleportTo` in `map/teleport`), open a department (`deptUi.openFullScreen`).
- The hint (`OfficeHint` in `AgentsFullScreen.tsx`) sits next to `DepartmentHint` in `OfficeScene.tsx` with the same style. Reach: in front of the wall (more than 0.4 m out), within 4.6 m, on its floor (`REACH` in `WallScreen.tsx`).
- Before taking F: search `onShortcut(` and `code === "Key` in `web/src`. F is already full screen and the studio walls' key; this is the same "F at a wall" path, so only one can fire at a time.

## 5. Call in

- `talkStore` arrival is `"cut"` (both seated behind the dip) or `"call"` (appears and sits).
- `bindBrain.ts`: on `"call"`, burst at the old spot (the Chief), `appearBeside(guest chair)`, burst there, then the normal sit. Reduced motion skips the bursts.
- `Visitors.tsx` mounts visitors beside the chair, not in the lift. Leaving walks them back to the lift as before.
- Warm the dust material when the desk is staged: `TalkDirector.tsx` calls `mapUi.warmUp()`, and `map/MapScene.tsx` compiles the dust shader on a probe mesh with `compileAsync`, so the first burst compiles nothing.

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

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Walk and run speed 2.2 / 6.0 m/s -> 3.3 / 7.8 m/s; clip switch 3.4 / 2.9 -> 4.5 / 4.0 m/s; the sprint plays about a third fast. `web/src/office/explore/constants.ts`
- Talk tablet about two thirds wide -> about three quarters (`min(76cqw, …)`). `web/src/office/hub/device/device.css`
- `reach` 1.7 / 1.95 m -> 2.25 / 2.4 m; `lift` 0.3 -> 0.22; no separate head-to-knees floor. `web/src/office/talk/talkCamera.ts`
- Agents wall, fix 4, was not started -> built: `dashboardModel.ts`, `officeUi.ts`, `AgentsFullScreen.tsx`, `WallScreen.tsx`, `wallScreenCanvas.ts` in `web/src/office/interior/`.
- One accent and no status dots -> a colour per state on chips and bars, from `DASH_LOOK`. `web/src/office/interior/wallScreenCanvas.ts`
- Wall layout: header, KPI cards, "Activity log" and "Team"; "Working now" and the full team list are on the full screen only. `web/src/office/interior/wallScreenCanvas.ts`, `web/src/office/interior/AgentsFullScreen.tsx`
- `dashboardModel(hub, departments, now)` -> `dashboardModel(hub, departments, now, floorOf, log)`, with an activity log from `activityLog.ts`. `web/src/office/interior/dashboardModel.ts`
- Near the wall, live HTML (`WallDashboard.tsx` through `ScreenHtml`) shows over the texture. `web/src/office/interior/WallScreen.tsx`
- One-minute age timer -> a 30 s timer that redraws only on a changed key. `web/src/office/interior/WallScreen.tsx`
- Halloween palette swap -> not built; one look for every theme. `web/src/office/interior/WallScreen.tsx`
- Wall reach ~3 m -> 4.6 m, in front by more than 0.4 m. `web/src/office/interior/WallScreen.tsx`
- Full screen also opens a department. `web/src/office/interior/AgentsFullScreen.tsx`
- Dust warm-up: `compileAsync` plus a hidden draw -> `mapUi.warmUp()` at the desk, compiled on a probe mesh in `MapScene.tsx`. `web/src/office/talk/TalkDirector.tsx`, `web/src/office/map/MapScene.tsx`
