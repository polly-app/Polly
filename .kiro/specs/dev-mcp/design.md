# Design: dev-mcp

## Overview

```
Kiro (dev agent) ──stdio MCP──► polly-dev (tools/dev-mcp, Node)
                                   ├─ stack/   spawns: backend (uv), web (vite), server (pnpm dev)
                                   ├─ page/    playwright-core ─► headless Chrome ─► office.html?dev
                                   │                                   └─ window.__polly (web/src/office/dev/)
                                   ├─ agents/  HTTP + /ws ─► backend (127.0.0.1, token)
                                   └─ peers/   partysocket + @polly/net ─► multiplayer server
                                   run files ─► tools/dev-mcp/.runs/<run>/
```

The tool server owns processes, pages and bots. The page owns its state and exposes it through one hook. No store logic is copied into the tool server.

## Why Node, not Python

| Choice | For | Against |
| --- | --- | --- |
| Node + TypeScript (chosen) | Same language as the page and `@polly/net`; Playwright's main client; bots reuse the real protocol code | One more pnpm project |
| Python in `backend/` | Next to the other `mcp_server.py` | Bots would need a second copy of the protocol; Playwright for Python is a second runtime |

## Package layout (`tools/dev-mcp/`)

| File | Job |
| --- | --- |
| `package.json` | `@modelcontextprotocol/sdk`, `playwright-core`, `partysocket`, `zod`; pinned |
| `tsconfig.json` | `@polly/net` path alias to `web/src/shared/net/` (as in `server/`) |
| `src/main.ts` | The MCP server; registers each tool group |
| `src/run.ts` | The run folder, ids, size clipping, scrubbing (token, keys, codes) |
| `src/stack/` | `spawn.ts` (process groups, ready lines, kill on exit), `backend.ts`, `web.ts`, `server.ts`, `fakes.ts` |
| `src/page/` | `browser.ts` (one Chrome, many pages), `hook.ts` (typed calls to `__polly`), `tools.ts` |
| `src/look/` | `screenshot.ts`, `contactSheet.ts` (tiles with `sharp`) |
| `src/perf/` | `tools.ts`, `budgets.ts` (from `#3d-performance`), `compare.ts` |
| `src/agents/` | `client.ts` (HTTP and `/ws`), `turn.ts` (wait for turn end, fold steps), `tools.ts` |
| `src/peers/` | `bot.ts` (one bot: socket, hello, resume, state loop), `paths.ts`, `tools.ts` |
| `test/` | vitest: scrubbing, budgets, turn folding, bot message shapes. No Chrome, no network |

Commands: `cd tools/dev-mcp && pnpm install`, `pnpm test`, `pnpm typecheck`. Kiro starts it with `pnpm --dir tools/dev-mcp start` (`tsx src/main.ts`).

## Workspace config

`.kiro/settings/mcp.json`:

```json
{ "mcpServers": { "polly-dev": {
  "command": "pnpm", "args": ["--dir", "tools/dev-mcp", "start"],
  "env": { "POLLY_REPO_ROOT": "." }
} } }
```

In Kiro Crew the same server is added from the dashboard's MCP Servers page.

## Stack

| Part | Command | Ready when | Port |
| --- | --- | --- | --- |
| backend | `uv run --project backend polly-backend` with `POLLY_PORT=0`, `POLLY_TOKEN=<uuid>`, `POLLY_DATA_DIR=<run>/data`, fakes | `POLLY_BACKEND_READY port=<n>` | random |
| web | `pnpm --dir web dev` | HTTP 200 on `/office.html` | 5173 (strict) |
| server | `pnpm --dir server dev` (`PORT=8787`) | 405 `{"error":"method"}` on `GET /api/offices` | 8787 |

- Each child runs in its own process group; `stack_down` and exit kill the group.
- Port 5173 or 8787 in use: probe it; if it answers as Polly, reuse and mark `owned: false` (never killed); else fail with the port named.
- The server's LiveKit secrets: present in `server/.dev.vars` means voice works; absent means `no-voice`, reported, not an error.
- After `aws-move` the `server` part becomes that project's local runner; bots and pages take the address only.

## The page hook (`web/src/office/dev/`)

| File | Job |
| --- | --- |
| `enabled.ts` | True when `?dev` and (`import.meta.env.DEV` or `VITE_POLLY_DEV_HOOK=1`) |
| `install.ts` | Loaded by `import()` from `main.tsx` only when enabled; sets `window.__polly` |
| `areas.ts` | `registerDevArea(name, read)`; `state(area)` calls `read()` and copies to plain JSON |
| `go.ts` | `goTo(place)` through the map's teleport (`parsePlace`), resolves on arrival |
| `view.ts` | Named cameras: `follow`, `place:<id>`, `free {pos, target}`; restores the follow camera after |
| `settle.ts` | Resolves when `useProgress` is idle, no texture upload is pending, and N frames have drawn |
| `perfBridge.ts` | `sample(seconds)` from `perf/frameStats.ts`, `renderStats.ts`, `textureMemory.ts`; `benchmark()` from `benchmarkRun.ts` |

Areas registered from their own folders: `player` (explore), `tablet` (hub), `map`, `meeting`, `voice`, `multiplayer`, `games`, `departments`, `agents`. Input for `do` goes through Playwright's keyboard and mouse on the page, so it uses the real key paths (`onShortcut`, `hubKeys`, `seatKeys`).

## Tools

| Group | Tools |
| --- | --- |
| stack | `stack_up`, `stack_down`, `stack_status` |
| page | `page_open`, `page_close`, `go_to`, `do`, `state`, `logs` |
| look | `screenshot`, `contact_sheet` |
| perf | `perf`, `benchmark`, `perf_compare` |
| agents | `agents_list`, `agent_send`, `agent_events`, `agent_cancel`, `approvals_list`, `approval_answer` |
| peers | `office_share`, `peers_add`, `peers_do`, `peers_remove` |

`do` steps:

| Step | Example |
| --- | --- |
| `key` | `{ key: "Tab" }` |
| `hold` | `{ key: "KeyT", ms: 2000 }` |
| `walkTo` | `{ x, z }` (holds W and steers until within 0.5 m or 10 s) |
| `look` | `{ at: "person:theo" }` |
| `click` | `{ selector: "[data-hub-section=meetings]" }` |
| `type` | `{ text: "hello" }` |
| `wait` | `{ ms }` or `{ until: { area: "meeting", path: "phase", equals: "running" }, timeoutMs }` |

## Chrome

- `playwright-core` with the installed Chrome (`channel: "chrome"`), else Chrome for Testing if present; never a download at tool time.
- Flags: `--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`, `--disable-features=AudioServiceOutOfProcess`, `--use-file-for-fake-audio-capture=<tone.wav>`, `--use-file-for-fake-video-capture=<card.y4m>` (both generated per run, one picture per page so cameras differ), `--autoplay-policy=no-user-gesture-required`.
- GPU: task 1 picks the flags (Metal through ANGLE, else SwiftShader) and records draw-time numbers for both.

### Probe findings

Run on 2026-11-30: Apple M5, Google Chrome 158.0.8127.38 (`channel: "chrome"`, `headless: true`, which is new headless), `playwright-core`, Vite dev server, `office.html?skipIntro&perf` with no backend (demo data), 1280x800, DPR 1. The player spawns outdoors by the HQ. Signals: first frame = `perfState.frames.length > 0` (`perf/state.ts`, read through `import("/src/office/perf/state.ts")` in the page); ready = `window.__explore` set and `introStore.warm()` true (they land within 50 ms of each other). Frame times are rAF deltas over 10 s; draw calls and triangles are the median of `perfState.last`.

| GPU flags | Renderer | First frame | Ready | Frames in 10 s | P50 / P95 frame | Draw calls | Triangles | Textures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `--use-angle=metal --enable-gpu --ignore-gpu-blocklist` | ANGLE Metal, Apple M5 | 0.57 s (1.08 s cold Vite) | 4.8 s | 576 | 16.7 / 16.8 ms (vsync 60) | 245 | 1.35 M | 854 MB |
| `--use-angle=swiftshader --enable-unsafe-swiftshader` | SwiftShader (Vulkan, LLVM) | 0.55 s | 98.7 s | 11 | 1450 / 2750 ms | 251 | 1.74 M | 804 MB |

- Metal through ANGLE works headless and runs at the display rate. SwiftShader renders the same picture but is unusable for perf or interaction (under 1 fps, ~100 s to ready); keep it only as a last resort for still screenshots, with long timeouts.
- Fake media with the flags below: `getUserMedia({ audio, video })` returns live tracks `Fake Default Audio Input` and `fake_device_0` (640x480). An AnalyserNode on the mic reads RMS 0.08 from a 440 + 660 Hz tone WAV, so the audio is not silent. LiveKit itself was not exercised.
- No page errors in either run.

Chosen launch: `chromium.launch({ channel: "chrome", headless: true, args })` with

```
--use-angle=metal
--enable-gpu
--ignore-gpu-blocklist
--use-fake-ui-for-media-stream
--use-fake-device-for-media-stream
--disable-features=AudioServiceOutOfProcess
--use-file-for-fake-audio-capture=<tone.wav>
--use-file-for-fake-video-capture=<card.y4m>
--autoplay-policy=no-user-gesture-required
```

Fallback when the Metal renderer string is missing: `--use-angle=swiftshader --enable-unsafe-swiftshader`, with `perf` and `benchmark` refusing to run.

## Agents

- `client.ts` uses the stack's backend address and token.
- `turn.ts` folds `/ws` events for one agent into: reply text, steps (`kind`, `title`, `status`, `+/-` counts for edits), plan entries, approvals raised. It ends on the turn-end event, a cancel, or `timeoutMs` (default 120 s).
- Large step bodies (diffs, command output) are clipped to the last 14 lines, as in the chat.

## Bots

- One `PartySocket` per bot to `/parties/office/<code>`, `hello` with a name and a resume token, then a 100 ms loop that sends state only past the change threshold (`@polly/net` guards build each message, so a bad message fails in the tool, not on the server).
- Movement is a straight line at walking speed between path points; floors change by the same message a lift ride sends.
- Meeting actions use the `meeting.ts` messages; a screen claim uses `screen-claim` (no media; a share needs a page).

## Run folder

`tools/dev-mcp/.runs/<yyyymmdd-hhmmss>/`: `data/` (backend), `shots/`, `perf/`, `logs/`, `media/`. Kept last 10 runs; older ones deleted at `stack_up`. `.runs/` is in `.gitignore`.

## Risks

| Risk | Answer |
| --- | --- |
| Headless WebGL on macOS is slow or differs from the app | Task 1 measures it; every perf result says "headless" |
| The hook leaks into a user build | Dynamic import behind `?dev` plus a build flag; task 3 checks the main chunk has no `__polly` |
| Stores change and areas break | Each area's reader lives next to its store and is typed |
| Ports clash with the owner's own dev servers | Reuse, never kill what it did not start |
| A real key used by mistake | Fakes on by default; off only by name, reported |
