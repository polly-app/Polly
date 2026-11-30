# Requirements Document

## Introduction

Five fixes that make the office practical to use, starting from the CEO office on the top floor of the HQ. Written from the owner's plan `docs/plans/ceo-office-pass.md` (2026-11-21).

**Out of scope:** new avatar clips, a new laptop for any desk other than the meeting tables and the executive desk, changes to the tablet's own sections, a new key for the studio walls.

**Terms.**
- Player body: the user's avatar and every remote person in a shared office.
- Talk view: the layout while the user sits with someone (a floor's talk nook, the Chief's sitting group, or someone called to the CEO desk).
- Agents wall: the big screen on the CEO office wall (`interior/WallScreen.tsx`).
- Call in: asking someone to the CEO desk from the "At your desk" bar.
- Guest chair: the chair across the executive desk from the CEO.

## Requirements

### 1. Faster walking and running

**User story:** As the user, I want to cross a floor or the plaza quickly, so moving around does not waste time.

1. Every player body SHALL walk at 3.3 m/s and run at 7.8 m/s.
2. Acceleration SHALL be 15 m/s² and deceleration 18 m/s².
3. The run clip SHALL take over above 4.5 m/s and hand back to the walk clip below 4.0 m/s.
4. The run SHALL play the sprint clip (`dash` in `rigTemplate.ts` all sprint at run speed), sped up by about a third.
5. Clip playback SHALL follow actual speed, so feet do not slide while walking, running or stopping.
6. The follow camera SHALL keep up at the new speeds.
7. `slide.property.test.ts` SHALL still pass.

### 2. Laptops face their user and look like laptops

**User story:** As the user, I want laptops on the meeting tables and the CEO desk to look real, with the screen facing whoever sits there.

1. The app SHALL NOT load a stale optimized laptop. Until the asset pipeline runs, the source `public/models/interior/laptop.glb` SHALL load.
2. The laptop SHALL be built by a headless Blender script, `web/scripts/agents/build_laptop.py`: 14-inch class aluminium body, 11.5 mm base, 4.6 mm lid, softened edges, a dark keyboard well with a full layout (function row, five rows, inverted-T arrows), a large trackpad, a hinge, the lid open about 110° with a thin black bezel.
3. The model SHALL be about 5.9k triangles, with no textures and no branding.
4. Parts SHALL be split by material: `Body`, `Trackpad`, `Keys`, `Well`, `Hinge`, `Bezel`, `Screen`.
5. `DECOR_SPECS.laptop` in `interior/modelKit.ts` SHALL give: brushed aluminium body and trackpad, satin black keys and well, gloss black bezel, the office's screen content on `Screen`.
6. Keyboard and display SHALL face +Z; `decorLayout.ts` SHALL turn each laptop toward the chair it serves (meeting tables) and toward the CEO (executive desk).
7. From the chair it serves, the lid SHALL be at the back, the display facing the sitter, keys readable as keys, and no z-fighting.
8. After `pnpm assets` (needs `toktx`), `models-opt` SHALL match the sources for every interior model.
9. `web/public/models/interior/CREDITS.md` SHALL say the laptop is built by the script.

### 3. Talk view: landscape tablet and a close-up

**User story:** As the user, I want to see the person I talk to up close, with a wide chat beside them.

1. In the talk view the tablet SHALL lie landscape (16:10) on the right, about three quarters of the window wide (`hub/device/device.css`, `[data-layout="talk"]`), with the chat filling it.
2. The person SHALL sit in the clear strip on the left.
3. The camera SHALL start from the user's left as before, then move in along its line of sight to at most 2.25 m from the face in a nook or sitting group, and 2.4 m across the CEO desk (`talk/talkCamera.ts`, `ShoulderRig.reach`).
4. The face SHALL be held in the upper part of the left strip (`ShoulderRig.lift`).
5. The framing SHALL NOT be tighter than head to knees, and the whole head SHALL be in frame.
6. The dimming behind the tablet SHALL start further left, at the tablet's new left edge.
7. Nothing SHALL be cut off at 1440×900 or in a 2000 px wide window.

### 4. Agents wall shows a live dashboard; F opens it

**User story:** As the user, I want the CEO office's big screen to show how the office is doing, and to open it full screen to act.

1. The agents wall SHALL draw from the tablet's live data (`hubStore`: agents, state, current task, latest activity, approvals waiting), not the old demo roster (`interior/roster.ts`).
2. With staff on the books it SHALL NOT read "No agents".
3. The wall SHALL be light and calm: white cards on a soft grey canvas, generous type. Each state has its own colour (green working, amber needs you, red stuck, slate offline, blue idle) on chips and bars; brand purple comes from `brand.ts` (`DASH_LOOK` in `interior/wallScreenCanvas.ts`).
4. It SHALL show:
   1. A header: greeting, "Your office", the date, and how many agents are working.
   2. "Waiting on you": the oldest approvals and questions, who asks, how long ago.
   3. On the wall, an "Activity log" of the latest lines (time, agent, activity, floor, status, for how long). The full screen also has "Working now": each working agent's portrait, current task and latest activity.
   4. "Team": counts for working, need you, stuck and idle; the full screen also lists everyone by floor and state.
   5. Departments, when any have work on: jobs being made and items waiting for review (one line on the wall).
5. The wall SHALL redraw only when what it shows changes, never per frame. Relative times ("4 min ago") MAY refresh at most once a minute.
6. In front of the wall and within reach, a hint SHALL say "F View the dashboard", placed like `DepartmentHint`.
7. F SHALL open the same dashboard full screen over the 3D, like `StudioFullScreen`. Esc SHALL close it.
8. The full screen SHALL be interactive: open an agent's chat, answer an approval, teleport to someone, open a department.
9. While it is open, the world SHALL hear no keys and the mouse SHALL be free.
10. Its numbers SHALL match the tablet's People and Needs you, with the fake hub and with the backend.
11. It SHALL work in both themes; `default` is the one to polish.

### 5. Called-in people appear by the guest chair

**User story:** As the user at my desk, I want someone I call in to arrive at once, so calling people is worth it.

1. A called-in person SHALL appear on their feet beside the guest chair in the same dust puff as the user's teleport (`map/DustEffect`, `mapUi.burst`), then turn and sit as before.
2. The Chief SHALL also leave a puff where it was.
3. `talkStore`'s arrival `"walk"` SHALL be renamed `"call"`.
4. `AgentBrain.appearBeside(spot)` in `interior/agentBehavior.ts` SHALL place the person; `talk/bindBrain.ts` SHALL use it for a `"call"` arrival.
5. `talk/Visitors.tsx` SHALL NOT start visitors in the lift.
6. The dust shader SHALL be warmed when the user sits at the desk, so the first puff compiles nothing.
7. Each called person SHALL be seated within about a second; the tablet SHALL come up once they are seated.
8. Leaving SHALL be unchanged: they stand and walk out (visitors to the lift).
9. With reduced motion there SHALL be no puff; they still appear.
10. `talk.test.ts` SHALL cover `appearBeside`: seated at the guest chair within a couple of seconds.

### 6. Shared rules

1. No new shader program SHALL compile after load; the frame budgets in `#3d-performance` SHALL hold.
2. `pnpm typecheck`, `pnpm test` and `make web-build` SHALL pass.
3. No brand hex SHALL be hard-coded outside `brand.ts`, `base.css` and `Brand.swift`.
