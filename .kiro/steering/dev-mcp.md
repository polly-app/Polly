---
inclusion: auto
name: dev-mcp
description: Run, drive, screenshot and measure the Polly office from a coding agent with the polly-dev MCP server - stack, page, look, scene, perf, agents (real ACP agents and wire traces), peers (multiplayer bots), scenarios and seeds. Use when verifying UI, 3D, agents, meetings or multiplayer in the running app, or when editing tools/dev-mcp or web/src/office/dev.
---

# polly-dev (the dev tool server)

How to run Polly, drive it, look at it and measure it from a coding agent, then fix what you find in the same turn. Written from `tools/dev-mcp/src/`, `web/src/office/dev/` and `backend/src/polly_backend/agents/` (`practice_script.py`, `acp_tap.py`), 2026-11-30. Tool groups are listed once, in `tools/dev-mcp/src/tools.ts`.

## What it is and is not

- A stdio MCP server in its own pnpm project, `tools/dev-mcp/` (Node, TypeScript, run with `tsx`).
- For the agent building Polly. The 14 `*/mcp_server.py` tool servers are for Polly's own agents; this is not one of them.
- Dev only. Not in `make build`, `make web-build`, the app bundle or `web/dist`.
- It drives headless Google Chrome on the Vite dev server. It does **not** drive the Mac app or its `WKWebView`.
- It owns processes, pages and bots. The page owns its state and shows it through one hook, `window.__polly`. No store logic lives in the tool server.

## Connect

| Where | How |
| --- | --- |
| Kiro in this repo | `.kiro/settings/mcp.json` already lists `polly-dev`: `pnpm --dir tools/dev-mcp start`, env `POLLY_REPO_ROOT=.` |
| Kiro Crew | Add the same command on the dashboard's MCP Servers page. Set the working folder to the repo root |
| `pnpm` not found | The client's PATH may lack it. pnpm lives in `~/Library/pnpm`; use `~/Library/pnpm/pnpm` as the command, or add that folder to the server's `PATH` |

First time: `cd tools/dev-mcp && pnpm install`. Chrome must be installed (`channel: "chrome"`); nothing is downloaded at tool time.

Every tool returns short JSON. A failure is `{ ok: false, error: "<words>" }`, never a stack trace. Results are scrubbed (backend token, API keys, full invite codes) and clipped to 20,000 characters.

## Tools

Most tools take `page`, a page id from `page_open`. Default: the most recently opened page.

### stack

| Tool | Args | Does |
| --- | --- | --- |
| `stack_up` | `parts?` (`backend`, `web`, `server`; default all), `fakes?: { off?: string[] }`, `dataDir?`, `webPort?` (default 5173), `seed?` (a folder in `tools/dev-mcp/seeds/`, copied into a fresh data folder before the backend starts) | Starts the stack, returns each address when ready. Backend: random `127.0.0.1` port, fresh token, data in `<run>/data`. Web: Vite on 5173. Server: `pnpm --dir server dev` on 8787 (the in-memory local runner, same paths as AWS). A Polly server already on a port is reused (`owned: false`) and never stopped |
| `stack_down` | none | Stops every process group polly-dev started, and only those |
| `stack_status` | none | What runs, where, since when, owned or not, fakes in use |

### page

| Tool | Args | Does |
| --- | --- | --- |
| `page_open` | `query?` (extra query, e.g. `"perf"`), `join?` (join `office_share`'s office), `width?` (1440), `height?` (813), `scale?` (2), `name?`, `timeoutMs?` (90 s, 240 s on SwiftShader), `engine?` (`chrome` or `webkit`) | `engine: "webkit"` opens Playwright's WebKit, the engine the Mac app's WKWebView shares (no fake mic or camera there). Not installed by polly-dev: once, in `tools/dev-mcp`, `pnpm exec playwright-core install webkit`. Opens `office.html?skipIntro&dev&backend=…&token=…` in its own headless Chrome with a fake mic tone and camera card, waits for `__polly.ready`. Returns id, load and ready ms, GPU path, console errors. Needs `web`; without `backend` the page shows demo data. `join: true` adds `join=<code>&server=<local server>`, answers the join prompt with the page's name and waits until the session is live; the result shows `joined: { status, people, peers, server, codeHint }` |
| `page_close` | `id` | Closes one page and its Chrome |
| `go_to` | `page?`, `place`: a place id or `{ agent: id }` | Teleports through the map's own teleport, waits for arrival and for the camera to settle. Place ids: `spawn`, `plaza`, `scooter`, `entrance:hq`, `entrance:<plotId>`, `floor:<level>`, `tower:<plotId>:<level>` |
| `do` | `page?`, `steps` (1 to 100) | Runs steps in order through real keyboard and mouse input. Stops at the first failure and names it |
| `state` | `page?`, `area?` | JSON from `__polly.state`: `player`, `tablet`, `map`, `meeting`, `voice`, `multiplayer`, `games`, `departments`, `agents`, `people`, or all |
| `logs` | `since?` (epoch ms or ISO), `level?` (`debug`..`error`), `source?` | Last 200 lines, tagged `page:<id>`, `backend`, `web`, `server`, `bot:<id>`, `polly-dev`. `source` matches by prefix |

The `people` area lists every person the page can place, in world metres, nearest to the player first: agents on the mounted floors (`kind: "agent"`, `floor`, `building`) and multiplayer peers (`kind: "peer"`), each with `distance`. Long lists are clipped, so the far ones drop off. `look` resolves `person:<id>` (or a name) from it.

`do` steps (keys are `KeyboardEvent.code` names):

| Step | Example |
| --- | --- |
| key | `{ key: "Tab" }` |
| hold | `{ key: "KeyT", ms: 2000 }` |
| walk | `{ walkTo: { x, z, timeoutMs? } }` (holds W and steers to within 0.5 m, 10 s default) |
| look | `{ look: { at: { x, z } } }` or `{ look: { at: "person:<id>" } }` (mouse drag toward a point or a person from `state('people')`) |
| click | `{ click: { selector: "[data-hub-section=meetings]" } }` |
| type | `{ type: { text: "hello" } }` |
| wait | `{ wait: { ms } }` or `{ wait: { until: { area, path, equals }, timeoutMs? } }` (10 s default) |
| expect | `{ expect: { area, path, equals? \| near: { value, tol } \| exists? \| matches: "regex" \| gt? \| lt? } }` checks `state(area)` once (no polling); a failure names the value it found |

### look

| Tool | Args | Does |
| --- | --- | --- |
| `screenshot` | `page?`, `element?` (CSS selector), `view?`, `name?`, `keepUi?` | Waits for loading to settle, sets the camera, saves a PNG in `<run>/shots/`, returns its absolute path. The follow camera comes back after. The "Interior (dev)" panel and the perf overlay are hidden unless `keepUi` (default false, true with `element`) |
| `contact_sheet` | `page?`, `views` (1 to 16), `cols?`, `name?` | Shoots each view settled, tiles them into one labelled PNG, returns its path |

`view`: `"follow"`, `"place:<id>"` or `{ place }` (the shot a player gets landing there), or `{ pos, target }` in world metres (`[x, y, z]` or `{ x, y, z }`).

| Tool | Args | Does |
| --- | --- | --- |
| `screenshot`, `contact_sheet` (more args) | `debug?`, `freeze?`; a sheet's view can be `{ view, debug }` | `debug`: `wireframe` (exact), `collision` (interior blockers, walls, tower footprints and built mesh colliders as boxes; colliders still queued for their BVH do not show), `lightmap` and `ao` (only `material.lightMap` or `aoMap`, unlit; dark slate means none), `normals` and `overdraw` (approximate), `none`. Each result says how exact its mode is. Everything is put back after the shot |
| `baseline_save` | `name`, `page?`, `view?`, `debug?` | A frozen shot kept in `tools/dev-mcp/baselines/<name>.png` (committed) with a `.json` beside it holding the view, debug mode, freeze time and page size |
| `screenshot_diff` | `name`, `page?`, `view?`, `threshold?` (0.5 %), `tolerance?` (12) | Shoots the baseline's view again, frozen, and compares: changed %, the box around the changes, pass or fail. Saves the new shot and a diff PNG (changes red over grey, box yellow) in `shots/` |
| `clip` | `page?`, `seconds?` (5, max 20), `fps?` (10), `steps?` (as `do`), `name?`, `width?` (720), `format?` (`webp`, `gif`), `keepUi?` | Records the page (CDP screencast) while the steps run: an animated WebP or GIF and a strip of 6 frames with their times, to look at motion (walking, rides, doors) |

Freeze: the canvas clock stops (no frame time, a fixed elapsed time; 60 s for baselines). Not frozen: timers on `performance.now` or `Date.now`, backend events, CSS animation and video, and anything that adds up frame times by itself (mixers, sway, sky drift, walking agents), which holds still but is not reset. A lobby baseline diffs at about 0.2 %, all foliage through the glass.

### scene

| Tool | Args | Does |
| --- | --- | --- |
| `scene_query` | `page?`, `name?` (substring or `/re/flags`), `near?: { x, y?, z, radius }`, `type?`, `shownOnly?`, `limit?` (20); at least one of name, near, type | Objects in the office scene: id, name, type, short path, position, box, shown, triangles, materials, lightMap and aoMap, userData keys, collider, building and floor |
| `pick` | `page?`, `x`, `y` (CSS px) or `ndc`, `limit?` (5), `all?` | A ray from the camera through that point: the hits with the same fields plus distance, point, normal, the face's material and instance id. Use it on a screenshot: "what is this?" |
| `asset_check` | `only?`, `limit?` (30), `maxTriangles?` (50k), `maxTexture?` (2048), `maxFileMB?` (25), `maxPrimitives?` (48) | No page needed. Each model in `web/public/models/` against the manifest (`web/scripts/assets/manifest.json`), `models-opt/index.json` and its optimised copy (missing or older than the source): triangles, meshes, primitives, materials, textures and their largest size, file size, for both copies. The fix it names is `pnpm assets` in `web/` |

Most merged and instanced meshes have no name, so rows lean on path, material and position.

### perf

| Tool | Args | Does |
| --- | --- | --- |
| `perf` | `page?`, `seconds?` (5, 1 to 60), `place?` (a `go_to` place), `name?`, `warmupMs?` (2000) | Goes to `place` if given, settles, waits `warmupMs` so shader compiles and loading frames are not counted, then samples: draw calls and triangles (every pass, shadows and probes; counters reset once a frame), frame P50, P95 and max, long frames over 50 ms, new programs, texture memory. Each number carries its `#3d-performance` budget (indoors or outdoors from `state('player').indoors`) and says within or over. Saves `<run>/perf/<name>.json`; the result has `path`, `where`, `floor`, `warmupMs`, `budgets` |
| `benchmark` | `page?`, `seed?` (1), `tower?` (a tower plot id), `timeoutMs?` (10 min), `name?` | Runs the perf overlay's benchmark (`perf/benchmarkRun.ts`) and returns its report, saved like `perf`. Takes minutes |
| `perf_compare` | `a`, `b` (report names from this run, or paths) | Each metric for a and b, the change and the percent, plus a table |
| `perf_top` | `page?`, `place?`, `warmupMs?` (2000), `seconds?` (2) or `frames?`, `by?` (`object`, `name`, `parent`, `material`, `geometry`), `n?` (20), `name?` | Who draws the frame: every draw of the office renderer is counted against its object, by pass (main, shadow, other: probes and render targets), grouped and ranked by draw calls and by triangles per frame. Each row: name, path, material, objects, instances, calls and triangles with the shadow and other shares, shown and in-frustum, world position, building and floor. `by: "geometry"` hints where instancing would help. Exact on any GPU (counts, not timing). Saves every object in `perf/<name>.json` |

Every perf result says it is headless Chrome. On SwiftShader `perf` and `benchmark` refuse to run.

### agents

| Tool | Args | Does |
| --- | --- | --- |
| `agents_list` | none | Office harness, and each agent's id, name, harness, role, state, current task |
| `agent_send` | `agentId?`, `text`, `wait?` (true), `timeoutMs?` (120 s) | Sends as the user. With `wait`, returns the folded turn `{ reply, steps, plan, approvals, ended }`. Returns early, without `ended`, when an approval is raised. No `agentId`: a "Practice" agent on the practice harness (made if missing; switches the office harness to practice in this run's data folder) |
| `agent_events` | `agentId`, `since?` (seq), `limit?` (200), `raw?` | The `/ws` events heard for that agent, oldest first. Pass the last `seq` as `since` |
| `agent_cancel` | `agentId` | Stops the turn like the stop button, returns the turn once it ends (10 s) |
| `approvals_list` | none | Pending permissions and question cards (`kind: "question"`) with options or fields |
| `approval_answer` | `id`, `choice`, `wait?`, `timeoutMs?` | Permission: `allow`, `deny`, or an option id or label. Question: the answer text (an option, a JSON list, form values as JSON by label). With `wait`, returns the turn after |

Practice harness: a message with write, make, create or file asks a permission and writes a note. A message with `slow` runs 30 s (to try `agent_cancel`). A message `script:<name>` plays a scripted turn (below).

### agents: scripts, traces and the ACP wire

| Tool | Args | Does |
| --- | --- | --- |
| `agent_script` | `agentId?`, `steps` or `replay`, `name?`, `wait?`, `timeoutMs?` | A practice-harness agent plays the steps over real ACP; returns the folded turn like `agent_send`. Default: the Practice agent |
| `office_trace` | `text` or `steps`, `agentId?` (default the Chief), `quietMs?` (4 s), `timeoutMs?` (180 s) | Sends one message and follows every agent until the office is quiet: turns, tool steps, replies, approvals, and who handed work to whom as a tree. Returns early on an approval |
| `acp_log` | `agentId?` or `file?`, `method?`, `dir?` (`in`, `out`, `err`), `last?` (120), `full?` | No args: the tap files (agent, harness, pid, exit code). With one: its JSON-RPC lines in a few words, or as sent with `full` |
| `acp_replay_make` | `name`, `agentId?` or `file?`, `turn?` (-1), `replace?` | Turns one recorded turn into `tools/dev-mcp/replays/<name>.json` for `agent_script({ replay })` |
| `harness_check` | `harnesses?` (`["practice"]`, or `["installed"]`), `prompt?`, `real?`, `timeoutMs?` | The same ACP check on each harness, straight from polly-dev: initialize, session/new, capabilities, sign-in methods, modes and options, timings, as one table. `prompt` adds a prompt and a cancel |
| `agent_kill` | `agentId`, `signal?` (`SIGKILL`), `waitMs?` (3 s) | Kills the agent's harness process (from its tap) and returns the agent's state and events after |

Script steps, one key each (`backend/src/polly_backend/agents/practice_script.py`, checked first by `src/agents/script.ts`):

| Step | Plays |
| --- | --- |
| `{ say: "text" }`, `{ think: "text" }` | Streamed reply text, a thought |
| `{ plan: [{ content, status }] }` | The plan |
| `{ tool: { title, kind?, status?, output?, diff?: { path, old?, new } } }` | A tool step, shown as the chat shows it |
| `{ file: { path, text } }` | Writes a file in the agent's folder, as an edit step |
| `{ permission: { title, options?, onDeny?, diff?, output? } }` | Asks the user; `onDeny: "stop"` (default) ends the turn when denied |
| `{ mcp: { server, tool, args, title?, required? } }` | A real call to one of the session's tool servers: `polly` for the Chief (`give_studio_work`, `propose_team`...), `polly-ui` for cards (`ui_choice` raises a question card), `polly-team`, `polly-studio` |
| `{ wait: ms }`, `{ hang: true }` | A pause; a turn that never ends until `agent_cancel` |
| `{ fail: "words" }` | The prompt fails; the chat shows "<harness> failed: words" ("auth" in the words reads as signed out) |
| `{ crash: code }` | The harness process exits mid-turn |
| `{ stop: "max_tokens" }` | Ends with that stop reason (`refusal`, `max_turn_requests`...) |

The ACP tap: under polly-dev every harness process runs through `agents/acp_tap.py` (`POLLY_ACP_TAP=<run>/acp`), which passes bytes through unchanged and writes each JSON-RPC line to `<run>/acp/<agent>-<harness>-<time>-<pid>.jsonl`. Values under any `env` or `headers` key are hidden. The app never sets `POLLY_ACP_TAP`.

Hand-offs in `office_trace`: the backend sends no "from" on a message one agent passes to another, so it is read from timing. A message polly-dev did not send, arriving while another agent is inside a tool step, is credited to the agent whose step began last (`how: "timing"`). A message with `via` (`voice`, `companion`) says so (`how: "via"`).

Replays: a real harness turn the owner ran once (with the tap on, so under polly-dev with `fakes.off: ["practice"]` and their go-ahead) becomes a script with `acp_replay_make`, then plays again on the practice harness with no model call. Tool calls replay as tool steps; MCP calls are not made again.

### peers

| Tool | Args | Does |
| --- | --- | --- |
| `office_share` | none | `POST /api/offices` on the local server. Keeps the code in polly-dev, shows `codeHint` only. A new one drops the old office and its bots |
| `peers_add` | `count` (1 to 15), `names?`, `avatars?` | Bots on the real presence socket, `@polly/net` messages, 100 ms change-only loop. Start in the HQ lobby. Returns ids `b1`, `b2`... |
| `peers_do` | `id`, `steps` (1 to 50), `wait?` (true), `replace?`, `timeoutMs?` (30 s) | One action per step, see below. Messages are checked with the server's own guards first |
| `peers_list` | none | Each bot: position, space, clip, what it does and what it hears (others, meeting, screen holder, asks) |
| `peers_remove` | `id?` | One bot, or all |

`peers_do` actions: `walk: [[x, z], ...]` (`run?`, `speed?`), `floor: n` (`building?`, `at?`, `y?`; 28 is the Meeting floor, 27 the boardroom), `talk: bool`, `sit: bool` (`yaw?`), `seat: 1..11 | "mine"`, `wait: ms`, `meeting: start | invite | let-in | join | leave | ask | end` (`title?`, `invite?`, `ids?`), `screen: claim | release` (`n?` 1 to 4).

### scenarios and seeds

| Tool | Args | Does |
| --- | --- | --- |
| `scenario_list` | none | The scenarios in `tools/dev-mcp/scenarios/` with their descriptions and tags |
| `scenario_run` | `name?`, `names?`, `all?`, `tags?`, `stopOnFail?` | Runs them: pass or fail and ms per step, the failing step's words, a screenshot on failure. Writes `report.json` and `junit.xml` to `<run>/scenarios/<time>/`. A scenario that lists `backend` gets a fresh backend on its own data folder; web and server are reused. Tagged scenarios run only when named or asked for by tag |
| `seed_list` | none | The seeds in `tools/dev-mcp/seeds/` |
| `seed_save` | `name`, `from?` (`current` or a path), `description?`, `replace?` | Copies the running backend's data folder into `seeds/<name>/data/`, leaving out output, uploads, logs, binaries, files over 512 KB and anything secret (key vaults, call and share setups, key-shaped fields and text; from `settings.json` only `harness`, `profile` and `answers`). Refuses the app's own data folder |

From a terminal: `pnpm --dir tools/dev-mcp scenarios [id ...] [--tags perf] [--stop-on-fail]` prints a summary, exits 1 on a failure and stops the stack.

A scenario is a JSON file: `{ name, description, tags?, stack: { parts, fakes?, seed? }, page?: { query?, join?, width?, height?, engine? }, steps }`. A step is any `do` step, `{ goTo }`, `{ screenshot }`, `{ state, save? }`, `{ tool, args?, expect?, save?, allowFail? }` for any polly-dev tool, or `{ expectLogs: { source?, level?, none?, contains?, ignore? } }` over the lines since the scenario began. `expect` takes the `expect` step's matchers with `path` into the tool's result, one or a list. `"${key.path}"` in args or expect fills in a value saved earlier.

Scenarios now: `office-loads`, `teleport`, `practice-agent`, `chief-handoff`, `agent-crash-recovery`, `multiplayer-bots` (needs `server`), `seeded-practice-office`, and `perf-entrance-hq` (tag `perf`; it fails today, the office is over its outdoor budget there). Seeds: `fresh` (the office right after its first start) and `practice-office` (with a Practice agent that has talked).

Add a scenario for each bug fixed or feature that could break again, and run them all before a change ships.

### resources and prompts

Resources: `polly-dev://guide` (this file), `polly-dev://places` (place ids, from an open page or read from `map/mapModel.ts`), `polly-dev://areas`, `polly-dev://scenarios`, `polly-dev://run` (the newest shots, perf reports and logs) and `polly-dev://shots/latest` (the newest PNG). Prompts: `check_3d_look`, `check_3d_perf`, `check_acp_agents`, `check_multiplayer`, the loops below as steps.

## Run folder

`tools/dev-mcp/.runs/<yyyymmdd-hhmmss>/` (git-ignored), or under `POLLY_DEV_OUT`.

| Folder | Holds |
| --- | --- |
| `data/` | The backend's `POLLY_DATA_DIR` |
| `shots/` | Screenshots and contact sheets |
| `perf/` | Perf reports |
| `logs/` | One `<source>.log` per source, scrubbed |
| `media/` | Each page's fake mic WAV and camera Y4M |
| `acp/` | The ACP tap: one JSON-lines file per harness process (`acp_log`) |
| `scripts/` | Practice-agent scripts (`agent_script`, `office_trace` with steps) |

The last 10 runs are kept; `stack_up` deletes older ones.

## Fakes on by default

`stack_up` sets all of `POLLY_PRACTICE_HARNESS`, `POLLY_VOICE_FAKE`, `POLLY_SANDBOX_FAKE`, `POLLY_APPS_FAKE`, `POLLY_IMAGES_FAKE`, `POLLY_COMPANION_FAKE`. With the practice fake on it also sets `POLLY_DEFAULT_HARNESS`, `POLLY_CHIEF_HARNESS` and `POLLY_COMPANION_HARNESS` to `practice`.

Why: the practice fake alone only lists the practice harness. The office, the Chief and the companion's brain still defaulted to Claude Code, and a real Claude Code turn ran once in testing on the owner's account. Forcing the default harnesses to practice stopped that.

Turn one off only by name in `fakes.off` (env name or alias: `practice`, `voice`, `sandbox`, `apps`, `images`, `companion`). The result lists the real services now in use. Only do it when the owner asks.

The custom agents in `.kiro/agents/` start polly-dev with `POLLY_DEV_FAKES_ONLY=1`. That polly-dev refuses any `fakes.off`, from `stack_up` or a scenario's `stack`, unless the owner started the agent with `POLLY_DEV_ALLOW_REAL=1` (`realRunRefusal` in `src/stack/fakes.ts`). The polly-dev from `.kiro/settings/mcp.json` has no such lock.

## Check loops

### 3D look

1. `stack_up({ parts: ["web"] })` (add `backend` for real staff), `page_open()`.
2. `go_to("entrance:hq")` or the place you changed.
3. `screenshot()` for one view, or `contact_sheet({ views: ["follow", "place:plaza", { pos, target }] })` for the preview loop in `#3d-assets`.
4. Open the PNG, judge it against `#3d-art-direction`, fix, repeat from 2. The page hot-reloads; reopen it if the world broke.
5. Something looks wrong and you do not know what it is: `pick({ x, y })` at that spot, or `scene_query({ near })`. Dark patches or missing shadows: `screenshot({ debug: "lightmap" })` or `"ao"`. Getting stuck: `debug: "collision"`. Motion: `clip({ steps })`.
6. A look that must not change: `baseline_save` once, then `screenshot_diff` after each change. A new or changed model: `asset_check({ only })` first.

### 3D perf

1. `page_open()`, `go_to(place)`, `perf({ seconds: 5, name: "before" })` before the change. Note the saved report.
2. Over budget? `perf_top({ place })` names what draws most; `by: "material"` or `"geometry"` shows what to merge or instance.
3. Make the change, wait for Vite to reload (or `page_close` and `page_open`), `go_to` the same place, `perf` again.
4. `perf_compare(a, b)`. Any number over budget, or worse than before, needs an answer before the change ships (`#3d-performance` rule 21).
5. `benchmark()` for the full run. Numbers are headless Chrome on ANGLE Metal only. Never quote them as real-display or ProMotion numbers.

### ACP agents

1. `stack_up({ parts: ["backend"] })` (add `web` and `page_open` to see the chat too).
2. `agent_send({ text: "make a file" })`. The turn returns early with a pending approval.
3. `approvals_list()`, then `approval_answer({ id, choice: "allow" })`. It returns the rest of the turn.
4. `agent_events({ agentId, since })` for the raw `/ws` events. `agent_send({ text: "slow", wait: false })` then `agent_cancel` to test stopping.
5. `logs({ source: "backend", level: "warn" })` for engine errors.
6. Anything else a harness can do: `agent_script` with the steps for it. A question card: `{ mcp: { server: "polly-ui", tool: "ui_choice", args: { question, options } } }`, then `approvals_list` shows it. A failure: `{ fail }`, `{ crash: 1 }`, or `agent_kill` mid-turn, then `agent_send` to see the next session start.
7. Hand-offs: `office_trace({ steps: [{ mcp: { server: "polly", tool: "give_studio_work", args: { studio: "ui", brief: "A login screen" } } }] })` makes the Chief hand work on and follows the studio agent who takes it. `office_trace({ text })` does the same from a plain message.
8. Wire-level bugs: `acp_log({ agentId, method: "session/prompt" })`, or `dir: "err"` for the harness's stderr.
9. Harness differences: `harness_check({ harnesses: ["installed"] })`. No model call unless `prompt` and `real`.

### Multiplayer

1. `stack_up()` (needs `server`), `office_share()`, `peers_add({ count: 3 })`.
2. `peers_do({ id: "b1", steps: [{ walk: [[2, 4], [6, 4]] }, { talk: true }] })`, then `peers_list()` to see what each bot hears.
3. A page joins with `page_open({ join: true })` after `office_share`. The page gets `?join=<code>&server=http://localhost:8787` (`multiplayer/config.ts` would otherwise take the page's own origin on 5183); results show `codeHint` only.
4. Once joined: `state({ area: "multiplayer" })` for the peers the page sees, `screenshot()` for how they look.

### Meetings

1. Shared office and bots as above. Host with a bot: `peers_do({ id: "b1", steps: [{ meeting: "start", title: "Standup", invite: ["b2", "b3"] }] })`.
2. Guests: `peers_do({ id: "b2", steps: [{ meeting: "join" }] })` (rides to 28, walks in, takes its seat). Try `ask` and `let-in`, `leave`, `end`.
3. A page joined with `page_open({ join: true })`, on the Meeting floor: `go_to("floor:28")`, `do([{ wait: { until: { area: "meeting", path: "phase", equals: "running" } } }])`, `state({ area: "meeting" })`, `screenshot()`.
4. Screen locks: `peers_do` with `screen: "claim"`. A real share, a voice or captions need a page, not a bot.

## What it cannot test

| Not covered | Use instead |
| --- | --- |
| The Mac app's `WKWebView`, the bridge, `polly://` | `page_open({ engine: "webkit" })` for the engine; the app itself for the bridge and `polly://` |
| Swift code | XCTest (`PollyTests/`), Xcode |
| Real displays, ProMotion 120 Hz, real GPU timing in the app | The owner's Mac with `?perf` in the app |
| Real media from bots (voice, camera, screen share) | A page (fake mic tone and camera card) |
| Real LiveKit audio quality | By hand, two real browsers |
| Real harnesses, Gemini, Daytona, Composio | Off by default on purpose; only with `fakes.off` and the owner's go-ahead |

## The page hook

`window.__polly` exists only with `?dev` in the URL and a dev server build or a build with `VITE_POLLY_DEV_HOOK=1` (`dev/enabled.ts`). `main.tsx` loads `dev/install.ts` by dynamic `import()`, so a normal build has none of it in the main chunk. The tools use only `__polly`; the old `window.__*` hooks may stay.

| Member | Does |
| --- | --- |
| `version` | `2` (a page on version 1 is told to reload) |
| `ready` | True once the world is mounted and the title screen is done |
| `whenReady(timeoutMs?)` | Resolves on ready (60 s default), else rejects with what it waited for |
| `state(area?)` | One area as plain JSON, or all |
| `areas()` | Registered area names |
| `goTo(place)` | The map's teleport; resolves on arrival |
| `view(camera)` | Holds a named camera; `"follow"` lets go |
| `settle({ frames?, timeoutMs?, stillMs? })` | Resolves when loading is idle, frames have drawn and the camera is still |
| `perf.sample(seconds)`, `perf.benchmark()` | Numbers from `perf/` |
| `perf.top(opts)` | Draws counted per object (`dev/drawTop.ts`) |
| `scene.query(opts)`, `scene.pick(opts)` | Objects and ray hits (`dev/sceneInfo.ts`) |
| `debug(mode)` | A debug view until `debug("none")` (`dev/debugViews.ts`) |
| `freeze({ time? })`, `unfreeze()` | Holds the canvas clock (`dev/freeze.ts`) |

A new feature adds its own area next to its store, like `registerHubSlot`:

```ts
import { registerDevArea } from "../dev/areas";
registerDevArea("myFeature", () => ({ open: myStore.get().open }));
```

Keep the reader small and plain (no class instances, no Three.js objects). `areas.ts` has no other imports, so it costs the main chunk almost nothing.

## Do not

- Do not deploy, push, or run `cdk`, `make server-deploy` or anything that touches AWS from or through polly-dev.
- Do not use real keys or turn fakes off unless the owner asks. Never read `settings.json`, `.env` or `server/.dev.vars` values.
- Do not kill processes polly-dev did not start (a reused port is `owned: false`). Stop with `stack_down`.
- Do not point it at anything but `127.0.0.1` or `localhost`.
- Do not write to stdout in the server code. Stdout is the MCP channel; log with `ctx.log` or `console.error`.
- Do not read a store from the tools. Add a `registerDevArea` reader instead.
- Do not build a tool result by hand; return through `ctx.result` or `ctx.fail` so scrubbing and clipping run.
