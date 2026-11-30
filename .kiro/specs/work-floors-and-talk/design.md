# Design Document

## Overview

Two parts: the work floors (layout and desk assignment) and the talk scene (a new feature folder, `web/src/office/talk/`).

## Work floors

- `interior/layout.ts`: two of the three outer edge cells (c21, c12, c01) are work areas, picked per floor from its seed. Each holds one pod of 4 desks parallel to the glass and, by the window beyond it, the talk nook (`talkNook`: rugAlt, two armchairs about 2.2 m apart facing each other, a coffee table). The other edge cell and the four corners get the kitchen, a meeting room and three of lounge, focus, library or a second meeting room. `DESKS_PER_FLOOR = 8`. `FloorLayout.nooks` carries each nook's two seats (`TalkNook`).
- `validateOfficeLayout`: two pods, exactly 8 desks, two nooks.
- `interior/assignment.ts`: `FIRST_FLOOR = 1`; floor 1 always counts as active, so the first New floor is the lowest free level from 2.
- `agents/stateBody.ts`: every state has `atDesk: true` (idle agents stay seated).
- `backend/.../agents/manager.py`: `DESKS_PER_FLOOR = 8`, taken from `backend/.../floors.py`.
- Team floors start at level 2 (`FIRST_TEAM_LEVEL` in `teams/teamFloors.ts` and in `backend/.../floors.py`), so floor 1 stays a general floor.
- Office-floor furniture is not in the lightmap bake (only the shell is), so no re-bake. The special floors are untouched.

## Talk scene

| File | Role |
| --- | --- |
| `talkStore.ts` | Phases `off → in → on → out → off`, plus `desk`. State only. |
| `talkPlaces.ts` | Seats: the nook by the agent's pod, the CEO lounge armchairs, the executive chair, the guest chair, the lift cabin; `pickNear` for E. Pure, tested. |
| `talkActions.ts` | `talkTo`, `callIn`, `stepBack`: work out seats, call the store. |
| `talkKeys.ts` | E, Esc, Tab, asked first by the tablet's key handler. |
| `TalkDirector.tsx` | In the canvas, priority -1 (before the Explorer). The probe for the hint, the dip, the user's body, opening and closing the tablet, ending on leaving the floor. |
| `talkCamera.ts` | Shots and the hand back to the follow camera. |
| `bindBrain.ts` | Ties an agent's brain to the store. |
| `Visitors.tsx` | Called-in agents on the top floor: a puff of dust beside the guest chair → guest chair → lift. |
| `TalkLayer.tsx`, `talk.css` | Hint, dip layer, desk bar, call list, name card. |
| `away.ts` | Agents on the top floor are hidden from their own floor. |

### Bodies

- The user: `playerControl.puppet` (new in `Explorer.tsx`) holds the body exactly at a pose with no physics, so it can sit inside an armchair's footprint. Getting up runs `seatBlend` backwards over `SEAT_TIME`, then a short walk to a walkable point (`UserSeat.out`) before the body is handed back.
- Agents: `AgentBrain.meetAt(spot, now)`, `standAt(x, z, yaw, now)`, `letGo()`. A meeting overrides duties; `now` seats them at the cut. `Spot.stand` names the standing point for a seat entered from the side (the guest chair). After `letGo` the agent rises and walks back to its desk.
- The Chief: `ChiefOffice` drives the Chief by a brain while it is in a talk or not yet back at its desk, else as before.

### Camera

- Talk shot: from behind the user's left shoulder (nook: 1.0 m back, 0.62 m left, 0.12 m up; desk: 0.45, 0.58, 0.36 so the line clears the monitor). The view is turned right so the agent's face lands at the centre of the free area left of the tablet (`talkView.leftEdge`, measured by `DeviceStage`), slightly above middle. Seated eye height 0.84 m above the seat.
- Desk shot: over the user's left shoulder from behind the executive chair, toward the guest chairs and the lift.
- Rise shot (ending in a nook): a pull back from behind the user's side, both seats in view.
- Shot changes dolly over 1.25 s (ease in-out); a cut snaps (behind the dip). Letting go leaves `handoff`, which `applyHandoff` eases the follow camera out of over 1.15 s; the rig yaw follows the staged camera's heading so there is no swing.
- `HubCamera`'s tablet tilt is off while the scene holds the camera.

### Tablet

- `hubUi.layout: "full" | "talk"`, `openTalk(agentId, isChief)`. The talk layout: the backdrop places the device at the right, landscape (16:10, `min(76cqw, (100cqh - 4px) * 1.48)` wide), only the side behind it dimmed, no blur. The screen shows only `ChatPane` with an End button; `AgentChat` hides Go to (`beside`). A container query drops header button labels to icons under 600 px.
- Closing the tablet (or opening it full) during a talk ends the talk.

### Timeline

| Step | Time |
| --- | --- |
| Dip down | 0.32 s |
| Hold dark | 0.14 s (cut: seats, camera snap) |
| Tablet up | 0.28 s after the cut |
| Dip up | 0.55 s |
| Called-in arrival → tablet | 0.75 s (camera dollies first) |
| End: agent rises after | 0.35 s |
| Desk talk end → desk view | 1.3 s |

## Not covered

- Department towers keep their own studio floors.
- Checked in the browser pane (headless GPU), not in the WKWebView app.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Floors 1 and 2 always exist (`MIN_FLOORS = 2`) -> only floor 1 always exists (`FIRST_FLOOR = 1`) (`web/src/office/interior/assignment.ts`).
- Team floors from level 3 (`TEAM_LEVELS.first`) -> from level 2 (`FIRST_TEAM_LEVEL`) (`web/src/office/teams/teamFloors.ts`, `backend/src/polly_backend/floors.py`).
- Work floors 1 to 25 -> 1 to 25, then 29 and up, with no top (`web/src/office/interior/officeLevels.ts`).
- Backend `DESKS_PER_FLOOR` set in `manager.py` -> taken from `floors.py` (`backend/src/polly_backend/agents/manager.py`).
- Called-in agent walks from the lift to the guest chair -> appears beside the guest chair in a puff of dust and sits; leaves through the lift (`web/src/office/talk/bindBrain.ts`, `web/src/office/talk/Visitors.tsx`).
- Talk tablet upright 3:4, at most 52% wide -> landscape 16:10, up to 76% wide (`web/src/office/hub/device/device.css`).
- Talk shot rise 0.2 m (nook) and 0.4 m (desk) -> 0.12 m and 0.36 m (`web/src/office/talk/talkCamera.ts`).
