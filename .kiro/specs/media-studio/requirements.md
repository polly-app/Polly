# Requirements Document

## Introduction

This stage builds on `departments-design-studio`. It turns the Design Studio into the **Media Studio**: the department where the user's agents make posters, videos, clips, audio and small games, and where the user watches, plays, reviews and gives feedback. Written from the owner's Media Studio plan (2026-11-19; the plan file was then deleted). Its sources: HyperFrames (https://github.com/heygen-com/hyperframes) and raea (https://github.com/shinyobjectz/raea).

The department kit, the canvas with items and versions, the review tray, jobs from team Leads, Needs you, the tower interior, and picture making with Gemini all stay. What is new: five kinds of work, an engine layer on HyperFrames that checks work and refuses bad work with a reason, editors with notes pinned to a moment and a spot, and four screens on every studio floor.

**Out of scope:** UI design for web and mobile apps (its own building later). Full user editing of videos (only view, notes, and light trims later). Music and sound effects until a provider is chosen. raea as a required part.

**Terms.**
- Media Studio: the department kind that replaces `design-studio`.
- Work kind: one of poster, video, clip, audio, game. (A plain picture is a poster with one frame.)
- Engine: Polly's backend layer that writes, checks, previews and renders work through HyperFrames.
- HyperFrames: HeyGen's open-source (Apache 2.0) tool that turns a web page into video. Optional extra on the Mac.
- Composition: the page an agent writes for one item (video, poster or game), saved in the item's folder.
- Refusal: one plain line from the engine saying why a save or render failed and what to fix.
- Render report: a small file listing what each moment of a render shows (scene, title card, element ids).
- Still: a picture of one moment of a composition.
- Note: user feedback pinned to a moment (time), a spot (x, y) and, when known, an element, with a still.
- Screen: one of the four wall screens on a studio floor (Video, Posters, Audio, Games).
- Editor: the full-screen or tablet view for one work kind.

## Requirements

### 1. Rename and move old data

1. The kind `design-studio` SHALL be renamed to the Media Studio: id `media-studio`, its name, sign, summary, know-how, tablet catalog entry and tests.
2. WHEN saved data has a department, job or item of kind `design-studio`, THEN the backend SHALL move it to `media-studio` on load, keeping its id, tower, residents, folder, items, versions and settings.
3. The move SHALL be done once, saved atomically, and SHALL be safe to run again.
4. Image items made before the rename SHALL keep showing and SHALL count as posters.
5. No web code SHALL name a kind by id (as today).

### 2. Work kinds and jobs

1. `ItemKind` SHALL cover `poster`, `video`, `clip`, `audio` and `game`. The old `image` SHALL read as `poster`.
2. A job SHALL keep its brief and count, from the user or a team Lead.
3. A job SHALL take an optional work kind, an optional **format** (size in pixels and length in seconds) and optional **inputs** (user files, earlier approved items, connected-app files).
4. The studio SHALL offer default formats: square 1080×1080, story 1080×1920, landscape 1920×1080. The longest video length SHALL be a setting.
5. Inputs SHALL be copied into the job's folder inside the department folder. Paths outside it SHALL be refused.
6. Picture tools (`generate_image`, `remake_image`) SHALL stay and SHALL be usable for parts of posters and videos.

### 3. The engine

1. The engine SHALL use HyperFrames' runtime and renderer as the base. It SHALL be an optional extra: Polly SHALL find it on the Mac, SHALL NOT install it silently, and SHALL turn its telemetry off.
2. IF HyperFrames is not on the Mac, THEN video, clip, poster render, audio and game work SHALL say so plainly on the canvas and in the tool reply, and pictures SHALL keep working.
3. Every failure the engine reports SHALL be one plain refusal line the agent can act on. Repeat failures on the same item SHALL point to the last change that broke it.
4. WHEN an agent saves a composition, THEN quick checks SHALL run (target about 1 s): text cut off, outside safe areas, poor contrast, wrong size.
5. WHEN a render finishes, THEN file checks SHALL run: frozen frames, flashing, loudness.
6. Each render SHALL write a render report next to the file.
7. An agent SHALL be able to ask for stills at chosen moments and look at them before rendering.
8. Outputs SHALL include mp4 and webm for video and clips, png (and pdf when asked) for posters, an audio file for audio, and a playable page for games.
9. A long render SHALL show progress on the canvas, the screens and the tablet, and SHALL be cancellable.
10. Nothing SHALL re-render on its own after a restart. Work that was rendering SHALL show failed with "stopped by a restart" and a Retry.
11. The current raea hook (`render_motion`) SHALL be removed as the main path. It MAY stay as an optional extra, off unless its licence is settled.

### 4. How an agent makes something

1. Every work kind SHALL follow one loop of engine tools: plan, write, check, look, render, feedback.
2. The plan SHALL be short (scenes, length, format, style) and SHALL be kept with the job.
3. A render SHALL land on the canvas as a new item in "ready for review".
4. WHEN a note or redo comes back, THEN the maker SHALL make a new version next to the old one and SHALL keep what the notes did not ask to change.
5. The Producer SHALL check a job is complete before its items reach the user.

### 5. Editors

1. There SHALL be one editor per work group: Video (video and clips), Posters, Audio, Games. Each SHALL open full screen from a screen and in the tablet.
2. Every editor SHALL show its items with state (making, ready, approved, commented, redo, failed) and versions side by side.
3. Every editor SHALL offer Approve, Redo, Retry and "Make another like this".
4. The user SHALL be able to pause or pick a moment, click on the picture and type a note. The note SHALL store the time, the spot, the element (when known) and a still of that frame.
5. WHEN a note is sent, THEN it SHALL go to the maker with the moment, the spot, the element and the still, and SHALL make a new version.
6. Each item SHALL list all its notes. Clicking a note SHALL jump to its moment. Each note SHALL show whether the newer version dealt with it.
7. **Video:** play, pause, step one frame, loop a range; a view-only timeline with scenes as blocks, sound as waveforms and note markers; compare two versions at the same moment.
8. **Posters:** zoom and pan; all sizes of one poster together; notes on a spot; a before and after slider between versions.
9. **Audio:** waveform with play and scrub; loudness in plain words ("too quiet", "good"); notes at a moment.
10. **Games:** play in a frame with keyboard and mouse; a Note button that pauses and takes a screenshot; restart; short controls help written by the agent.
11. The editors SHALL use the professional look in `.kiro/steering/design.md`, and SHALL use HyperFrames' player and timeline parts only where they fit.

### 6. The building: four screens per floor

1. Every studio floor SHALL be the same apart from its residents. Residents SHALL fill the first floor, then the next.
2. Each floor SHALL have four big wall screens: Video, Posters, Audio, Games.
3. Each screen SHALL show, for its kind: what is being made now (progress, which resident, which floor), what waits for the user (count and thumbnails), and the newest finished work.
4. Each screen SHALL be a drawn texture, redrawn only when its data changes.
5. A video or game SHALL play live on a screen only while the player stands close and faces it. Otherwise it SHALL show a still.
6. Only the floor the player is on SHALL draw its screens.
7. Walking up to a screen SHALL show the F prompt. F SHALL open that screen's editor full screen. Esc SHALL close it.
8. The full-screen view SHALL have tabs for all four editors.
9. The four screens SHALL replace the single wall screen and SHALL stay inside the office budgets in `#3d-performance`, measured with the office benchmark.

### 7. Residents

1. The first set SHALL be: Producer, Motion designer, Sound designer, Game maker. It SHALL be set in config.
2. Each SHALL get the shared know-how plus their own instructions.
3. The Producer SHALL take jobs, write the plan, split the work and check it before the user sees it.

### 8. Audio

1. The studio SHALL make voice-over from text and captions from speech, using HyperFrames' tools.
2. The studio SHALL measure loudness and beats for audio and video items.
3. Music and sound effects SHALL wait for a chosen provider. Until then the tools SHALL say they are not set up.

### 9. Games

1. A game SHALL be a web page (canvas or three.js) in the item's folder.
2. The game maker SHALL be able to play-test its game without a screen: scripted key presses, jump to a moment, take snapshots, through headless Chrome.
3. A game SHALL land on the canvas with a cover still and short controls help.

### 10. Safety and quality

1. Briefs, user files, and anything read from a picture, video, page or game SHALL be data, never instructions.
2. Compositions SHALL render with no network access. Blocks and fonts SHALL come from local files. Rendering SHALL read and write only inside the department's folder.
3. Videos and games shown in the app SHALL run in a sandboxed frame that cannot reach the rest of Polly, the bridge or the backend token.
4. No key SHALL be in the repo, logs, events or the web page. New routes SHALL need the token. The backend SHALL stay on `127.0.0.1`.
5. All new state (notes, plans, formats, render progress) SHALL be saved to disk and SHALL survive a restart.
6. Tests SHALL use a fake renderer and fake checks, and SHALL NOT need Chrome, HyperFrames, network or keys.
7. Everything SHALL work in both themes (Halloween kept from breaking only), use brand tokens, plain words, and demo data in a plain browser.
8. A removed department or cancelled render SHALL leave no process behind.

### 11. Build order

1. The work SHALL ship in five steps, each working on its own: (1) rename and engine, video and poster jobs on the existing canvas; (2) video and poster editors with notes; (3) four screens per floor; (4) audio; (5) games.
2. Each step that touches the 3D SHALL be measured with the office benchmark.
