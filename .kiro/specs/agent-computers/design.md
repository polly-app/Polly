# Design Document: agent-computers

## Overview

A new backend package `backend/src/polly_backend/sandboxes/` owns every Daytona call, behind a small interface. Computer tools reach the agent through the local tool server. The live screen reaches the tablet through a backend-held stream, so no Daytona token touches the web. The web adds one "Computer" pane per agent.

**To confirm in implementation (task 1):**

- Daytona docs (read, do not guess): `sandboxes.md`, `python-sdk.md`, `computer-use.md`, `vnc-access.md`, `preview.md`, `snapshots.md`, `network-limits.md`, `secrets.md`, `troubleshooting.md`.
- How the live screen can be streamed to our page without a public link. Candidates: Daytona computer-use screenshots polled at a low rate, or VNC through a private preview or SSH tunnel proxied by the backend. The design below assumes a backend WebSocket proxy; pick the real transport after reading.
- How the `agents` manager removes an agent and how it hosts tool servers (`chief/mcp_server.py`, `teams/mcp_server.py`, `teams/wiring.py`), so the computer tools join the same server.
- How the tablet People page is built (`hub/PeopleTab.tsx`, `ChatPane.tsx`) so the Computer pane fits in.

## Architecture

```mermaid
flowchart LR
  subgraph BE["backend/src/polly_backend/sandboxes"]
    PV[provider.py interface] --> DP[daytona_provider.py AsyncDaytona]
    PV --> FP[fake_provider.py]
    SV[service.py] --> PV
    SV --> ST[store.py computers.json]
    TL[tools.py computer tools] --> SV
    ST2[stream.py live view proxy] --> SV
    RT[routes.py] --> SV
  end
  AG[Agent CLI] -- MCP tools --> TL
  AM[agents manager] -- agent removed --> SV
  subgraph Web["web/src/office/computers"]
    CS[computerStore] --> CP[ComputerPane]
    CP --> LV[LiveView]
  end
  SV -- /ws computer.* events --> CS
  LV -- WebSocket --> ST2
  DP --> D[(Daytona)]
```

## Backend

### Provider interface

`provider.py` defines a `Protocol` so the service and tests never import the SDK:

```
create(agent_id, labels, snapshot, auto_stop_minutes, network) -> SandboxInfo
get(sandbox_id) -> SandboxInfo
find_by_label(labels) -> list[SandboxInfo]
start(id) / stop(id) / delete(id)
exec(id, command, cwd, timeout) -> ExecResult
read_file(id, path) / write_file(id, path, data)
browser_open(id, url) / browser_snapshot(id) / click(id, ref|x,y) / type(id, text) / screenshot(id)
open_stream(id) -> async byte/frame stream
send_input(id, event)
```

`DaytonaProvider` uses `AsyncDaytona` only (never the sync client inside `async def`). `FakeProvider` is in memory and is chosen by `POLLY_SANDBOX_FAKE=1`, like `POLLY_VOICE_FAKE`. `SandboxInfo` carries `id`, `state`, `labels`, never the key.

### Settings

`config.py` adds (all `POLLY_` prefix): `POLLY_SANDBOX_FAKE`, `POLLY_SANDBOX_SNAPSHOT`, `POLLY_SANDBOX_AUTOSTOP_MINUTES` (default 15, minimum 1), `POLLY_SANDBOX_ALLOW_DOMAINS` (comma list). `DAYTONA_API_KEY`, `DAYTONA_API_URL`, `DAYTONA_TARGET` are read by the SDK and are not renamed. The key may also be saved from the tablet Settings tab into the existing settings store (never in the repo), and passed to `DaytonaConfig` at start. `backend/.env.example` gets `DAYTONA_API_KEY=` and the new `POLLY_SANDBOX_*` lines, commented.

### Service

`service.py` keeps one record per agent: `{ agentId, sandboxId|null, state, control: "agent"|"user", lastActions[], lastError }`, saved to `computers.json` in the data folder, written atomically like `staff.json`.

- `ensure(agent_id)`: find by labels first (restart safe), create if none, start if stopped. One lock per agent so two tools never create two sandboxes.
- `stop`, `delete`, `takeover`, `handback`.
- A cleanup pass at startup (Requirement 2.4): list `polly=1`, delete those without a live agent. Runs once, logs counts only.
- Delete is also called from the agents manager's remove path.
- All state changes emit `computer.state` on the hub.

### Control model

`control` is `agent` or `user`. `takeover` sets `user` and starts a 2 minute "lost user" timer that resets on any input or heartbeat. `handback` or a timeout sets `agent`, emits an event, and queues a short note to the agent ("The user finished. Control is yours."). While `control == user`, tools return `{ waiting: true, reason: "user in control" }` after waiting up to a short limit, so the agent turn is not stuck forever.

### Tools

Served on the local tool server, caller identity from the per-session token (same as team tools).

| Tool | Effect |
| --- | --- |
| `computer_run(command, cwd?)` | Shell command, timeout 60 s default, output capped. |
| `computer_read_file(path)`, `computer_write_file(path, text)` | Files in the sandbox. |
| `browser_open(url)`, `browser_snapshot()`, `browser_click(ref)`, `browser_type(ref, text)`, `browser_screenshot()` | Browser actions. `browser_type` refuses password fields. |
| `request_login(site, why)` | Creates a Needs you ask and waits. Returns when the user hands back. |

Output is truncated and wrapped as data. Tool replies never contain secrets or stream tokens.

### Login ask

`request_login` uses the existing approvals flow (additions only): an `Approval` with one option "Open computer" and one "Not now". Pressing "Open computer" opens the Computer pane and starts take over. The ask resolves on hand back.

### Routes (all `require_token`)

`GET /agents/{id}/computer`, `POST /agents/{id}/computer/start`, `/stop`, `/takeover`, `/handback`, `DELETE /agents/{id}/computer`, `WS /computer/stream?token=&agentId=`. Events: `computer.state`, `computer.action`.

### Live view

`stream.py` bridges the sandbox screen to the page. The backend holds any Daytona token. The page sends input events (move, click, key, scroll) only while `control == user`; the backend drops input otherwise. Frame rate and size are capped. Closing the page ends the bridge and starts the 2 minute timer.

### Security

- Create with `network_allow_list` / `domain_allow_list` from settings. No setting means Daytona default and a visible note.
- Credentials for agents are not put in the sandbox. If an agent needs an LLM key inside the sandbox, use Daytona Secrets (placeholder plus proxy), never a real value.
- Labelled sandboxes only. `ephemeral` is not used because logins must persist across stop.
- Preview and stream links are private.

## Web

New folder `web/src/office/computers/`.

| File | Job |
| --- | --- |
| `computerApi.ts`, `computerStore.ts` | HTTP, WS reducer, selectors. |
| `ComputerPane.tsx` | State line, Start / Stop / Delete, last actions, live view, control buttons. |
| `LiveView.tsx` | A canvas or image that draws frames, sends input while the user holds control. |
| `controlState.ts` | Pure: which buttons show for a given state and control. |

- The pane is a tab inside an agent's page in `PeopleTab`. It is a flat 2D view, not 3D.
- Needs you shows the login ask as any approval, with the "Open computer" button wired to the pane.
- In a plain browser or with no backend, the pane shows the offline state.
- Colors: `var(--polly-*)` in CSS. No brand hex.

## Error handling

| Case | Result |
| --- | --- |
| No key | Pane says "Add your Daytona key in Settings". Tool reply says the same. |
| Create fails | `error` state with reason and Retry. Nothing half-created is kept: delete by label. |
| Sandbox in Error state | Try start once. If it still fails, show Retry and Delete. |
| Stream drops | Pane shows "Reconnecting". Timer starts if user held control. |
| Stopped on tool call | Auto-start, then run. |
| Agent removed while running | Sandbox deleted. If delete fails, label sweep at next start. |

## Testing

- Pure tests: `controlState`, control timer, label building, cleanup selection.
- Backend tests with `FakeProvider`: create once under two parallel tool calls, auto-restart a stopped computer, delete on agent removal, orphan cleanup, takeover blocks tools, handback notes the agent, password field refused.
- Route tests need the token. WS stream test drops input when `control == agent`.
- Real Daytona is never used in unit tests. A manual check with a real key is the last task.
