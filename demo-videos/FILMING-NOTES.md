# Filming the office (part 2 of the intro)

Notes for capturing scripted shots from the web build (Vite dev, http://localhost:5173/office.html).
Mapped on 2026-11-25, before the Game Room redesign; check the Game Room parts again before filming.

## Data
- Backend found from `?backend=http://127.0.0.1:PORT&token=TOK`, else the dev default 127.0.0.1:8765 / `dev`, else the in-page demo. `?backend=fake` forces the demo (tablet and departments; teams fall back after ~2 s).
- Scratch backend (keeps the real office untouched):
  `cd backend && POLLY_DATA_DIR=<scratch> POLLY_PORT=8765 POLLY_TOKEN=dev POLLY_PRACTICE_HARNESS=1 POLLY_DEFAULT_HARNESS=practice POLLY_CHIEF_HARNESS=practice POLLY_SKIP_ENV_FILE=1 POLLY_APPS_FAKE=1 POLLY_SANDBOX_FAKE=1 POLLY_VOICE_FAKE=1 uv run polly-backend`
  (`POLLY_SKIP_ENV_FILE=1` keeps backend/.env keys out; keep the parent process alive.)
- `settings.json` `{"harness":{"id":"practice","setupDone":true}}` skips the setup sheet; an empty `starting-staff` file stops Rhea/Sam/Elio being made.
- `agents.json` v2 records: id, name, harness, desk {level,index}, role, appearance (avatar id), title, banner. Desk levels 1-25 and 29+; 8 desks a floor. Or `POST /marketplace/<templateId>/hire`.
- Teams live in memory: `POST /teams/proposals` then `/approve`; the web fake (`teams/connect.ts` `teamsApi().propose(goal)` / `.approve(id)`) plays a whole team life on timers.
- Spaces: `POST /space-tools/space_write {"agentId","args":{"html","title"}}`; screens show the first h1, first p and up to 4 `data-stat`; charts via `data-chart`. `PUT /space-screens/{key}` picks a screen's space.
- Studios: the web demo (`departments/demo.ts`) has a full Media Studio (posters, teaser, recap videos) and UI Studio (4 designs); practical source for studio shots. Practice agent builds real designs/spaces/meeting boards from trigger words.

## Dev handles
- `__film` (title phase only): `seek(shot,t)`, `pause`, `view(pos,look)`; shots 0 flyover, 1 landing, 2 heli exit, 3 plaza, 4 lobby, 5 CEO floor, 6 seated.
- `__explore` {player, rig, camera, gl, scene, lotPoint, ...}; `playerControl.place/walk/view`; `rig.current = {yaw,pitch,dist}`.
- `__map.teleportTo({kind:'place',placeId})`: `floor:26` Game Room, `floor:27` CEO, `floor:28` Meeting, `tower:plot-tower-10:1` UI Studio, `entrance:<plot>`.
- `__interior` (dev panel mounted): `goTo(level)`, `photo({x,y,z,tx,ty,tz,fov})` pins the camera (HQ-local, y from floor).
- `__towers.towerVisit.enterAt(b, level, spot)`; `__departments.deptUi.openFullScreen/openDesign`.
- `__meeting`: `createOffice`, `joinOffice`, `api.start/bringAgent/putBoard/agentSay/brief`, `join()`.
- `__games`: store, send, seat, camera.shot (solo: chess vs agent only; others need the room).
- Tablet/talk via module imports: `hubUi.open(section)/openChat/openTalk` (`/src/office/hub/hubUi.ts`), `talkTo(id)` (`/src/office/talk/talkActions.ts`). Watch for `?t=` module stamps after HMR.
- Hide HUD: `.office-ui[data-hidden]`; also `.dev-panel`, `.intro-panel`, `.intro-scrim`.

## Capture
- `st = __explore.scene.__r3f.root.getState(); st.setFrameloop('never'); st.advance(tSeconds)`.
- Wall/studio/meeting screens are HTML behind holes in the canvas: capture full-page screenshots (CDP), not canvas pixels.
- DOM transitions and fake timers run on wall time, not `advance`. Pin DPR with `dprStore.set(2)`.
- Multiplayer: `make server-dev` (wrangler, :8787); second tab `/office.html?join=<code>`.

## Voice-over
ElevenLabs "Amy - Conversational Ad & Commercial", voice_id `V2eZElP7Lz5raPWtjrET`.
