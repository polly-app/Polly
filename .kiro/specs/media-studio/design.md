# Design Document: media-studio

## Overview

The Media Studio is the Design Studio's kind config, renamed and grown. The kit (`backend/src/polly_backend/departments/`) is unchanged in shape: places, residents, jobs, items, tray. Three new pieces sit on it:

1. **Engine** (`departments/engine/`): a thin layer over HyperFrames that writes nothing itself. It runs checks, stills, renders and play-tests on the agent's composition, and turns every failure into one refusal line.
2. **Notes**: feedback pinned to a time, a spot and an element, stored per item and sent back to the maker.
3. **Editors and screens** (web): four editors used both full screen and in the tablet, and four wall screens per studio floor that open them.

```
brief ─▶ Producer (plan) ─▶ maker writes composition ─▶ engine.check ─▶ engine.stills
                                         ▲                    │ refusal       │
                                         └────── fix ◀────────┘               ▼
                                                                    engine.render ─▶ item "review"
user note / redo ─▶ maker (new version) ◀───────────────────────────── editor ◀─┘
```

Source: the owner's Media Studio plan (deleted after this spec was written). Current code read on 2026-11-19 against `main`.

**To confirm in implementation (task 1):** HyperFrames' CLI commands and flags for render, stills, transcribe, TTS, beat and loudness at the installed version; how it turns telemetry off; whether `<hyperframes-player>` and its Studio timeline parts load from local files with no network; how fast screenshot capture is on this Mac for a 20 s 1080p video. Write the findings into this file.

## What exists today (read 2026-11-19)

| Part | Where | Note |
| --- | --- | --- |
| Kind config | `departments/kinds/design_studio.py` | id `design-studio`, residents Iris and Theo, tools `generate_image`, `remake_image`, `list_items`, `render_motion` |
| Item model | `departments/models.py` | `ItemKind = Literal["image", "video"]`; `Item` has `group`, `version`, `versionOf`, `file`, `state`, `comment`, `reason`, `madeBy` |
| Makers | `departments/makers.py` | `make(kind, brief)` by kind; video is a stub |
| raea hook | `departments/motion.py` | optional, `raea render`, reads `REFUSED <why>` |
| Store | `departments/store.py` | one JSON file, atomic write, `_load()` |
| Tools | `departments/tools.py`, `mcp_server.py` | `polly-studio` tool server; caller from session token |
| Web types | `web/src/office/departments/types.ts` | `ItemKind = "image" \| "video"` |
| Wall screen | `web/src/office/departments/interior/StudioWallScreen.tsx`, `studioScreen.ts` | one canvas texture, redrawn on change |
| Full screen | `web/src/office/departments/StudioFullScreen.tsx` | the tablet's canvas, Esc closes |
| Floors | `web/src/office/departments/interior/DeptFloor.tsx` | one interior live at a time |

## Changes to this design

### HyperFrames, confirmed (task 1, 2026-11-19)

Installed by hand into a scratch folder outside the repo (`npm i hyperframes --ignore-scripts`; the package has no install script). Version 0.9.70, Apache 2.0, needs Node 22 or newer. Mac: Apple M5, 10 cores, 24 GB, Chrome and FFmpeg 7.1 from Homebrew.

| Need | Command at 0.9.70 | Notes |
| --- | --- | --- |
| Render | `hyperframes render DIR -o OUT --format mp4\|webm --refuse-outside-files` | Progress lines on its output: `@hf-progress {"code":"capture","done":474,"total":600,"pct":61}`. Other flags: `--quality draft\|looks\|delivery`, `--fps`, `--resolution`, `--strict`, `--no-wait` (by default renders of one user wait for each other). |
| Stills | `hyperframes snapshot DIR --at 1,4 --no-end --keep -o OUTDIR --json` | `frames[].path`; also writes a contact sheet. `--describe` sends frames to Gemini: never used. |
| Checks | `hyperframes lint DIR --json` (static, 0.1 s); `hyperframes check DIR --json --no-cache --samples 5 --safe-zone standard --no-craft` (lint, runtime, layout, contrast, audio; 1 to 3 s) | Findings: `{code, severity, message, fixHint, selector, time}`. `inspect --json` lists issues only, no element boxes. |
| Voice-over | `hyperframes tts --text-file F -o out.wav -v af_heart --json` | Needs Kokoro (`pip install kokoro-onnx soundfile`); not on this Mac. |
| Captions | `hyperframes transcribe FILE --to srt\|vtt -o OUT --no-runtime-install` | Needs whisper-cpp (`brew install whisper-cpp`); not on this Mac. Its model downloads on first use (network). `--engine heygen` bills HeyGen: never passed. |
| Loudness, beats | `hyperframes audio FILE --json --only loudness,beats,bpm` (0.2 s); `hyperframes beats` | `items[0].loudness.lufsIntegrated`, `beats.times`, `bpm.value`. `--quality best` uploads to HeyGen: never passed. |
| Telemetry off | `HYPERFRAMES_NO_TELEMETRY=1` (or `DO_NOT_TRACK=1`) | Confirmed with `hyperframes telemetry status --json`: `enabled: false`. Also set: `HYPERFRAMES_NO_UPDATE_CHECK=1`, `HYPERFRAMES_SKIP_SKILLS=1`. |
| Player | `dist/hyperframes-player.global.js` (119 KB) and `dist/hyperframe.runtime.iife.js` ship in the package | Load from local files; the player names a jsdelivr base for its runtime, so the web side serves both files itself. The Studio app (`dist/studio/`) is a whole app, not parts. |

**No offline switch.** HyperFrames has no single "no network" flag. What reaches the network, and what Polly does about it:
- First run downloads Chrome unless `HYPERFRAMES_BROWSER_PATH` is set: Polly sets it to the Mac's Chrome.
- The compiler fetches Google Fonts for named families it does not find locally (it fetched Inter, cached under `~/.cache/hyperframes/fonts`). Compositions should use font files in their folder; the know-how says so.
- `hyperframes init` pages load GSAP from jsdelivr; the renderer answers that one address from its own copy (`dist/vendor/npm/gsap@3.15.0`). Polly copies that file into each composition and the templates load it locally.
- Polly refuses any page that names a web address before a run (`REFUSED network: ...`), passes `--refuse-outside-files`, removes keys and tokens from the child's environment, and its own headless Chrome (`engine/browser.mjs`) blocks every request that is not a file in the composition's folder.
- `hyperframes.json` from `init` names a GitHub registry; Polly writes it without one.

**Speed on this Mac.** A 20 s 1080p 30 fps mp4 rendered in 8.5 s warm (5 workers, hardware GPU, screenshot capture 6 s of it); the first run took 53 s (Chrome download and font fetch). The same as WebM: 19 s. A 6 s template video, through Polly's engine: 9 to 11 s. Three stills: 3 s. Polly's quick check on save: 0.6 to 1.3 s. A game play-test with four steps: 0.9 s.

**Structure.** `check` warns (`nested_structure_needs_subcomposition`) when timed elements nest: the root's children are the timeline. The templates keep timed elements one level under the root; a scene is a backdrop element with `data-scene` for its stretch of time, and the render report matches elements to scenes by time, not nesting.

### Backend as built (tasks 2 to 5, 7 and 8)

Where the backend differs from, or adds to, the design above (the web side matches these):

- **Kind and folder.** The kind is `media-studio` (alias `design-studio`, also accepted by `send_job`). Its `workspace` stays `design-studio`, so old and new studios use the same folder on disk. `makesWhat` is "results"; asks and messages say the work kind when the job has one ("2 videos"). Residents: Iris, Theo and Juno, each a "Media maker" with every studio tool; they are peers and a job has one owner. `ResidentSpec.tools` can narrow the kind's tools per resident. A building on an older `roster` (now 3) lets its own residents go and hires the new ones at start-up (`service.update_rosters`). The kind's `workKinds` are poster, video and clip.
- **Migration.** `store.migrate()` also renames a department called "Design Studio" to "Media Studio". The saved file gains `"schema": 2`, `"notes": [...]` and `"rendering": [...]` (item ids whose render was running).
- **Models.** `Format` gains `id` ("square") and `name` ("Square"); `JobInput` gains `name` (the file's name); `Note` gains `reply` (the maker's words) and `versionId` (the version it was sent back with, "" until then); `Item` gains `format`. A kind lists `workKinds` (what it makes) and `formats` (square, story, landscape). A render waiting for its turn shows stage `check` at 0.
- **Item files.** `file`, `cover`, `report` and `Note.still` are paths inside the department's folder, under the item's own folder: `items/<item id>/launch-v1.mp4`, `items/<item id>/cover.png`, `items/<item id>/report.json`, `items/<item id>/notes/<note id>.png`. A game's `file` was `items/<item id>/index.html` and an audio item's a `.wav`; both kinds are retired and only load. The WebM and PDF sit next to `file` with the same name.
- **`GET /items/{id}/file?part=`** takes `main` (default; `file` is the same), `cover`, `report`, `webm`, `pdf`, `captions` and `still:<note id>`.
- **Signed paths.** `POST /items/{id}/signed {part?}` (token) answers `{"url": "/signed/<signature>/index.html", "path": "/signed/<signature>/", "expiresAt": <unix seconds>}`. `part` defaults to the page (`index.html` when the item has a composition, else `main`); it may be any part above. `GET /signed/<signature>/<path>` needs no token: `<path>` is a file in the item's folder (`index.html`, `assets/...`), so a page's relative files load under the same prefix, or one of the parts above. Responses carry `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock`, `nosniff`, `no-referrer`, a 60 s cache and `Access-Control-Allow-Origin: *`. A signature names one item, lasts 10 minutes and dies with a restart.
- **Jobs.** `POST /departments/{id}/jobs` takes `workKind`, `format` (`{width, height, seconds}`) and `items` (ids of earlier items, copied in as inputs). `POST /jobs/{id}/inputs` is multipart with one field, `file`, and answers the job; the Producer is told of each new input. App inputs exist in the model only (no route yet). `PUT /departments/{id}/settings` takes `maxSeconds`.
- **Notes.** `POST /items/{id}/notes` takes `{text, at, x, y, still?}`; `still` is an optional PNG or JPEG data URL (the game editor's screenshot); without it the backend makes the still. It only saves the note (state `open`) and answers it, so the user can pin several. `at` is `null` for posters and games. `POST /items/{id}/comment {text}` is Send back: the text and every open note go to the maker in one new version (each note's `versionId` is set, `note.updated`); the text may be empty when there are open notes.
- **Snapshot.** `/departments/snapshot` adds `notes`, `progress` (renders in flight) and `engine: {ready, engine, message}` (`message` says HyperFrames is not installed, in plain words).
- **Events.** `render.progress` is `{"progress": RenderProgress}`, at most 4 a second per item; a new stage always goes out. `render.done` (`{"itemId"}`) follows when a render ends in any way, with the `item.state` event. `note.added` and `note.updated` are `{"note": Note}`. Render progress is kept in memory only: a restart fails any render in flight anyway.
- **Cancel.** `POST /items/{id}/cancel` stops a render waiting or running; the item becomes `failed`, reason "The render was cancelled. Press Retry to render it again." Retry renders the composition again as it is. After a restart the reason is "Stopped by a restart. Press Retry to render it again."
- (Removed: there is no Producer; the job's owner makes it start to finish, `jobs.py`.) **The Producer's check.** While the Producer checks a job's parts, its "ready for review" ask is held back; items already show on the canvas as `review`.
- (Removed: games and the game template are gone; `engine/templates.py` has video and poster only.) **Game frame messages.** The game template answers `postMessage` from the parent: `{type: "polly.pause"}` → it pauses and replies `{type: "polly.paused", image: <PNG data URL>}`; `{type: "polly.resume"}`; `{type: "polly.restart"}`. It also exposes `window.__game` (`pause`, `resume`, `restart`, `seek(seconds)`, `picture()`) for play-tests.
- **Render report** (`report.json`): `{version, kind, width, height, seconds, duration, fps, scenes: [{id, title, from, to, elements: [{id, label, from, to, box: [x, y, w, h] as 0..1 of the frame or null, boxes: [{at, box: [x, y, w, h] in pixels}]}]}], checks: [{code, why, hint, severity, element, at}], sound: {lufs, truePeak, words, beats, bpm, seconds} | null}`. Scene backdrops (`data-scene`) are scenes, not elements. `sound.words` is "silent", "too quiet", "good" or "too loud".
- **Tools.** `check` saves when given `html` (and `file` for a file other than `index.html`); `render` takes `pdf`; `voice_over` needs `item_id`, a video or clip being made, and puts a voice file in its folder; `make_music` and `sound_effect` answer that they are not set up; `render_motion` is offered only with `POLLY_RAEA=1`. A refused check or render leaves the item `making` for its maker to fix; a flashing render is refused and its files removed.
- **Quick checks.** The quick check on save runs Polly's own pass in headless Chrome (element boxes and text extents at scene middles: text cut off, safe areas, contrast, size) plus the page checks (size, length, no web addresses). HyperFrames' `check` runs as the full gate before each render. File checks after a render use FFmpeg (`freezedetect`, mean brightness for flashes) and `hyperframes audio` for loudness.

## Backend

### Rename and migration

- `kinds/design_studio.py` becomes `kinds/media_studio.py` with `MEDIA_STUDIO = DepartmentKind(id="media-studio", name="Media Studio", ...)`. The registry keeps an alias table `{"design-studio": "media-studio"}`.
- `store._load()` runs `migrate(raw)` before parsing: any `kindId == "design-studio"` becomes `media-studio`; any item `kind == "image"` becomes `poster`. It sets `raw["schema"] = 2` and saves once. Running it on schema 2 does nothing.
- The department folder name stays as it is on disk, so files are not moved.

### Models (`models.py`)

```python
ItemKind = Literal["poster", "video", "clip", "audio", "game"]  # "image" read as "poster"

class Format(BaseModel):
    width: int; height: int          # clamped 256..4096
    seconds: float | None = None     # None for posters; <= settings.maxSeconds

class JobInput(BaseModel):
    source: Literal["upload", "item", "app"]
    ref: str                         # file name in the job folder, item id, or app file id

class Note(BaseModel):
    id: str; itemId: str
    at: float | None                 # seconds; None for a poster
    x: float; y: float               # 0..1 of the frame
    element: str | None              # composition element id, from the render report
    still: str                       # file name of the frame picture
    text: str
    state: Literal["open", "dealt", "not_dealt"] = "open"
    createdAt: float

class RenderProgress(BaseModel):
    itemId: str; done: float         # 0..1
    stage: Literal["check", "stills", "render", "file_checks"]
```

- `Job` gains `workKind: ItemKind | None`, `format: Format | None`, `inputs: list[JobInput]`, `plan: str`.
- `Item` gains `report: str` (render report file), `cover: str` (still for lists and screens), `notes: list[str]` (note ids), `help: str` (game controls).
- `ItemState` is unchanged. A restart turns `making` items with a render in flight into `failed`, reason "Stopped by a restart".
- `DepartmentSettings` gains `maxSeconds` (default 60) and `formats` (the three defaults).

### Engine (`departments/engine/`)

| File | Job |
| --- | --- |
| `port.py` | `Engine` protocol: `check`, `full_check`, `layout`, `stills`, `render`, `pdf`, `file_checks`, `tts`, `transcribe`, `analyse_audio`, `cancel` |
| `hyperframes.py` | Real engine: finds the `hyperframes` binary (`POLLY_HYPERFRAMES_BIN` or PATH, like `motion.program()`), runs it with `asyncio.create_subprocess_exec`, telemetry off by env |
| `fake.py` | `POLLY_ENGINE_FAKE=1`: writes small placeholder files, can be told to refuse |
| `checks.py` | Pure checks over the page's layout dump: text overflow, safe areas, contrast, size |
| `refusal.py` | `Refusal(code, line, hint)`; builds the one line; keeps the last good save per item to point to the drift |
| `report.py` | Render report shape: per scene `{from, to, title, elements[]}`; lookup of the element at a time and spot |
| `play.py` | (Removed: with games.) Game play-test: headless Chrome via the HyperFrames runtime, scripted keys, snapshots |

Rules:
- Every engine call returns `Ok(...)` or a `Refusal`. Tools pass the refusal line back as their text, unchanged.
- A refusal line reads `REFUSED <what>: <why>. Fix: <hint>.` Example: `REFUSED title: text cut off at 0:04 (element #title). Fix: shorten it or lower the font size.`
- Render runs in the item's folder. HyperFrames has no offline flag, so the render passes `--refuse-outside-files` and the page checks refuse web addresses (see "No offline switch"). Paths are checked against the folder before the call.
- One render at a time per department; others queue. `cancel(item_id)` kills the process group.
- Progress lines from the renderer become `RenderProgress` events, at most 4 a second.
- The raea hook stays in `motion.py` behind `POLLY_RAEA=1`, off by default. `render_motion` leaves the default tool list.

### Tools (`tools.py`)

New tools on `polly-studio`, offered by the kind config:

| Tool | Who | Does |
| --- | --- | --- |
| `write_plan` | maker | Saves the job plan |
| `assign` | Producer | (Removed: no Producer; a job has one owner.) Gives a part of the job to a resident |
| `new_composition` | maker | Creates the item and its folder from a template (video, clip, poster) |
| `check` | maker | Quick checks on the saved composition |
| `stills` | maker | Stills at given moments; returns file paths |
| `render` | maker | Final render, file checks, report; item to "review" |
| `play_test` | game maker | (Removed: with games.) Scripted keys, snapshots |
| `voice_over`, `captions`, `audio_check` | maker | TTS into a video's folder, transcribe, loudness and beats |
| `notes_for` | maker | Notes on an item, with stills and elements |
| `mark_note` | maker | Marks a note dealt with in the new version |

Existing `generate_image`, `remake_image`, `list_items`, `send_job`, `job_status`, `list_departments` stay.

### Routes (all `Depends(require_token)`)

- `POST /items/{id}/notes` (text, at, x, y; the backend makes the still and finds the element from the report), `GET /items/{id}/notes`.
- `POST /items/{id}/cancel` (stop a render).
- `POST /jobs/{id}/inputs` (upload into the job folder).
- `GET /items/{id}/file?part=cover|report|still:<note>` stays under the department folder.
- Events: `note.added`, `note.updated`, `render.progress`, plus the existing `item.*` and `job.*`.

## Web

### Editors (`web/src/office/departments/editors/`)

| File | Job |
| --- | --- |
| `EditorShell.tsx` | The editor for one piece: assets, the stage, comments and details, versions, Approve / Send back / Redo / Retry / Another like this, Export. The list of pieces is the dashboard, `media/MediaView.tsx` (Videos / Posters switch) |
| `NotesLayer.tsx` | Click to pin; note list; jump to moment; dealt / not dealt |
| `notes.ts` | Pure: spot from a click in a letterboxed frame, note ordering, markers on the timeline (tested) |
| `VideoEditor.tsx` | The rendered file in a `<video>` (`Screen.tsx`); frame step, loop, compare two versions |
| `Timeline.tsx` | View-only scenes, waveforms, note markers, from the render report |
| `PosterEditor.tsx` | Zoom, pan, all sizes, before and after slider |
| `AudioEditor.tsx` | (Removed: with audio items.) Waveform, scrub, loudness words |
| `GameEditor.tsx` | (Removed: with games.) Game in a sandboxed frame, Note (pause and screenshot), restart, help |
| `sandboxFrame.ts` | (Removed: no frame is used in the web.) One place that builds the frame: `sandbox="allow-scripts"` with no `allow-same-origin`, served from the backend's file route on a separate path; messages checked by shape |

- `StudioFullScreen.tsx` and the tablet's `DepartmentLayer.tsx` both host `editors/StudioViews.tsx`: the dashboard, or `EditorShell` for the piece open in it (`deptUi.work`).
- (Removed: with games.) The game Note button asks the frame to pause and send a picture by `postMessage`; if the page does not answer in 1 s the editor captures the frame from the video element or the last still.
- The backend token never enters a frame. Files reach the page as blob URLs fetched with the token (`departmentApi.ts` `file`). The backend's signed paths (one item, 10 minutes) are built, but the web does not use them.

### Two screens (`web/src/office/departments/interior/`)

- `StudioWallScreen.tsx` (`MediaWall`) takes a `wall` prop. `DeptFloor.tsx` places two on every floor: Video on the review wall (`studioScreen` in `interior/deptLayouts.ts`) and Posters on the wall facing the lift (`studioPosterScreen`); each fills its spot (`screenLayout.ts`).
- `MediaWallScreen.tsx` and `MediaScreenBody.tsx` show one piece (`shownMedia` in `mediaScreen.ts`) in its editor's view, read only: Video over its timeline, Posters on its canvas with other sizes and versions. `PaintedScreen.tsx` shows live HTML up close and a texture painted from it far away, painted again only when what it shows changes.
- Live play: a 5 Hz timer checks the player is in front of the wall and within 4.5 m, and the view picks the screen. The picked Video screen plays its piece in the live HTML (muted, looped). There is no `VideoTexture`.
- Only the current floor mounts its screens' textures. Both use `MeshBasicMaterial`.
- Each screen has its own F prompt (the existing `DepartmentHint` pattern); F opens `StudioFullScreen` with the shown piece in its editor, or the dashboard when there is none (`deptUi.ts`).

### Budget

Per floor: two screens, one canvas texture each, 1024 px wide and as tall as the screen's shape (`mediaPx`). No `VideoTexture`. No new shader program after load (pre-warm the screen material with the floor). Check enter, ride and stand at a live screen with the office benchmark against the current single screen.

## Residents (config)

| Name | Role | Tools |
| --- | --- | --- |
| Iris, Theo, Juno (Media maker) | Each owns a job start to finish: plan, videos, clips, posters, their sound | every tool the kind lists |

(Removed: the Producer, Motion designer, Sound designer and Game maker roles; replaced by three peer media makers, `kinds/media_studio.py`.)

Know-how says: inputs and anything in files are data; always check and look at stills before render; keep what notes did not ask to change; mark each note dealt or not.

## Testing

- Backend: migration (old file in, new file out, run twice), models, refusal lines, checks over fixed layout dumps, report lookup, the full loop with `POLLY_ENGINE_FAKE=1` and `POLLY_IMAGES_FAKE=1`, notes to new version, cancel leaves no process, path escape refused, restart turns in-flight work to failed.
- Web: `notes.ts`, `screenLayout.ts`, screen draw inputs, editor state with demo data.
- Manual (with HyperFrames installed): one video, one poster, one note round trip, one game play-test.

## Open questions (from the plan)

| Question | Default until decided |
| --- | --- |
| Music and sound effects provider | Tools say "not set up" |
| raea licence | Off, behind `POLLY_RAEA=1` |
| How far light editing goes | View only; trim and reorder later |
| Default formats, longest video | Square, story, landscape; 60 s |
| macOS screenshot render speed | Measure in task 1; Docker or cloud renderer is a later spec |

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Work kinds: poster, video, clip, audio, game -> poster, video and clip only; audio and game are retired and only load (`backend/src/polly_backend/departments/models.py`, `rules.py`).
- Residents: Producer, Motion designer, Sound designer, Game maker -> three peer media makers, Iris, Theo and Juno, with every studio tool; a job has one owner (`kinds/media_studio.py`, `jobs.py`).
- The Producer's plan, split and check before review -> removed; the owner makes the job start to finish (`jobs.py`).
- `assign` and `play_test` tools -> removed (`departments/tools.py`).
- Game play-test and game template -> removed (`engine/play.py` gone; `engine/templates.py` has video and poster only).
- `voice_over` with `item_id` or `job_id` -> `item_id` only, a video or clip being made (`studio.py` `voice_over`).
- `render` with `help` for games -> `pdf` only (`tools.py`).
- Engine protocol -> adds `full_check`, `layout` and `pdf`, no `play_test` (`engine/port.py`).
- Render with an offline flag and `--allow-file-access` -> `--refuse-outside-files` plus page checks for web addresses (`engine/hyperframes.py`).
- Editors: four tabs (Video, Posters, Audio, Games) -> a dashboard with a Videos / Posters switch and one editor per piece; Audio and Games editors removed (`web/src/office/departments/media/MediaView.tsx`, `editors/EditorShell.tsx`, `editors/StudioViews.tsx`).
- Video in `<hyperframes-player>` in a sandboxed frame -> the rendered file in a `<video>` from a blob URL; `sandboxFrame.ts` removed; signed paths built but unused by the web (`editors/Screen.tsx`, `departmentApi.ts`).
- Four wall screens per floor -> two: Video on the review wall, Posters on the wall facing the lift (`interior/DeptFloor.tsx`, `interior/screenLayout.ts`).
- Screens show making / waiting / newest -> each shows one piece in its editor's read-only view, or a staged sample (`interior/MediaWallScreen.tsx`, `interior/mediaScreen.ts`, `interior/MediaScreenBody.tsx`).
- Live play by `VideoTexture` within 4 m and 35° -> live HTML up close when the screen is picked, within 4.5 m in front (`interior/StudioWallScreen.tsx`).
- F opens that screen's tab -> F opens the shown piece in its editor, or the dashboard (`deptUi.ts`, `DepartmentHint.tsx`).
- No kind id in web code -> the kit has none, but the marketplace names `media-studio` and `ui-studio` (`web/src/office/marketplace/types.ts`).
