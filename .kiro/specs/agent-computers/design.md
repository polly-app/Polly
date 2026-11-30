# Design Document: agent-computers

## Overview

A new backend package `backend/src/polly_backend/sandboxes/` owns every Daytona call, behind a small interface. Computer tools reach the agent through the local tool server. The live screen reaches the tablet through a backend-held stream, so no Daytona token touches the web. The web adds one "Computer" pane per agent.

**To confirm in implementation (task 1):**

- Daytona docs (read, do not guess): `sandboxes.md`, `python-sdk.md`, `computer-use.md`, `vnc-access.md`, `preview.md`, `snapshots.md`, `network-limits.md`, `secrets.md`, `troubleshooting.md`.
- How the live screen can be streamed to our page without a public link. Candidates: Daytona computer-use screenshots polled at a low rate, or VNC through a private preview or SSH tunnel proxied by the backend. The design below assumes a backend WebSocket proxy; pick the real transport after reading.
- How the `agents` manager removes an agent and how it hosts tool servers (`chief/mcp_server.py`, `teams/mcp_server.py`, `teams/wiring.py`), so the computer tools join the same server.
- How the tablet People page is built (`hub/PeopleTab.tsx`, `ChatPane.tsx`) so the Computer pane fits in.

**Confirmed in implementation (task 1, SDK `daytona` 0.232):**

- **Live screen transport: computer-use screenshots, polled by the backend.** `stream.py` asks the sandbox for a compressed JPEG (`sandbox.computer_use.screenshot.take_compressed(ScreenshotOptions(fmt="jpeg", quality=..., scale=..., show_cursor=True))`) at a capped rate and pushes each changed frame to the page over our own WebSocket. User input goes the other way through `computer_use.mouse` and `computer_use.keyboard`. Why not VNC: the docs do not give the noVNC port or say that WebSockets pass through a private preview link, and a standard preview token is sandbox-wide and cannot be revoked. Screenshots need no preview link at all, so no Daytona URL or token exists outside the backend. VNC through a backend proxy stays the upgrade path if the frame rate is not enough.
- **Frame rate and cost.** About 4 frames a second while the user drives, about 1.5 while watching, only while a page is connected. Polling pauses after 5 minutes with no change, input or agent action (the page shows "Paused" and resumes on a click), so an open pane cannot keep a sandbox awake forever.
- **Browser tools.** The docs describe no Playwright or CDP support. The browser is a normal window on the sandbox desktop, started with `process.exec` (first of `chromium`, `chromium-browser`, `google-chrome`, `firefox` that exists, or `POLLY_SANDBOX_BROWSER`). `browser_snapshot` reads the AT-SPI tree (`computer_use.accessibility.get_tree`), which gives each node an id, role, name and states. `browser_click(ref)` is `invoke_node`, `browser_type(ref, text)` is `focus_node` then `keyboard.type`. A node whose role is `password text` is a password field and is refused. This also means the user sees and drives the same browser the agent uses.
- **Python names that differ from the guide pages.** `daytona.list(ListSandboxesQuery(labels=...))` is an async iterator. `auto_stop_interval` is minutes. `network_allow_list` and `domain_allow_list` are comma-separated strings and cannot both be set. `fs.upload_file(bytes, path)`, `fs.download_file(path) -> bytes`. `process.exec(command, cwd=, timeout=)` returns `exit_code` and `result`. `sandbox.recover()` exists for an `error` sandbox with `recoverable`.
- **Tool server.** Each agent already gets stdio tool servers through `AgentManager.mcp_providers` (`chief/mcp_server.py` for the Chief, `teams/mcp_server.py` for team agents; both forward to backend routes). Only team agents get the team server, and every agent needs a computer, so the computer tools are a third entry of the same kind, `polly-computer` (`sandboxes/mcp_server.py`), given to every agent. Caller identity is the same as for team tools: the agent id the backend put in that process's environment, plus the backend token.
- **Agent removal.** `AgentManager.remove` publishes `agent.removed` on the event hub for every path (the API, a dismissed team). The service listens on the hub, so no manager code changes. Team agents dropped at startup are caught by the orphan pass.
- **Hand-back note.** The agent is told in the reply of the tool call that was waiting. If it was told to wait and has no call in flight, it gets a short message through `manager.prompt`. If the user took over while the agent was not using the computer, the note rides on the agent's next tool reply instead, so a look around does not start an agent turn.
- **Idle timer.** The 2 minute timer resets on user input in the live view, not on a heartbeat from an open page, so a forgotten pane also hands back. The page shows a countdown for the last minute with "Keep control".
- **Web folder.** `web/src/office/computers/` as below. The pane is a layer over the agent's chat in the People tab, opened from the chat header or the card.

**Found in the real-key check (task 7.4, 2026-11-17):**

- **Default snapshot.** It has the desktop (Xvfb, xfce4, x11vnc) and Chromium at `/usr/bin/chromium`, so no custom snapshot is needed to start. Daytona adds a `code-toolbox-language` label of its own; Polly's labels are kept as given.
- **Network.** On this account's tier, outbound HTTPS reached `github.com` and `pypi.org` but not `example.com` or `www.google.com`, and GitHub's asset host was blocked too (its pages load unstyled). That is the org's network tier, not Polly; the Computer view already says when no allow list is set.
- **Browser launch.** Chromium needs `--no-sandbox` in the container (with `--test-type` to hide the warning bar it brings) and `--disable-quic` (the firewall drops QUIC). `browser_open` waits up to 15 s for the page to finish loading before it reads it.
- **Page snapshot.** `accessibility.get_tree(scope="focused")` returns the window manager, not the browser. Polly reads `scope="all"` and keeps the browser application's subtree. Chromium reports password inputs with the role `password text`, so the password refusal works on real pages (checked on GitHub's sign-in page).
- **Delete.** `sandbox.delete()` returns before the sandbox is gone unless `wait=True`; Polly waits, so "deleted" never means "still billing".
- **Auto-stop and the live view.** Screenshots do not count as use: a sandbox stops on schedule even while someone watches it. While the user drives, Polly calls `refresh_activity()` at most once a minute so it does not stop mid-login. When it stops anyway, the live view reads the new state and the pane shows its "asleep" screen.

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

`service.py` keeps one record per agent: `{ agentId, sandboxId|null, state, control: "agent"|"user", lastActions[], lastError }`, saved to `computers.json` in the data folder, written atomically like `agents.json`.

- `ensure(agent_id)`: find by labels first (restart safe), create if none, start if stopped. One lock per agent so two tools never create two sandboxes.
- `stop`, `delete`, `takeover`, `handback`.
- A cleanup pass at startup (Requirement 2.4): list this install's sandboxes (`polly=1` and `polly_home=<install id>`), delete those without a live agent. Runs once, logs counts only.
- Delete also runs when the service hears `agent.removed` on the event hub.
- All state changes emit `computer.state` on the hub.

### Control model

`control` is `agent` or `user`. `takeover` sets `user` and starts a 2 minute "lost user" timer that resets on user input in the live view or Keep control. `handback` or a timeout sets `agent`, emits an event, and queues a short note to the agent ("The user finished. Control is yours."). While `control == user`, tools return `{ waiting: true, reason: "user in control" }` after waiting up to a short limit, so the agent turn is not stuck forever.

### Tools

Served by `polly-computer` (`sandboxes/mcp_server.py`), which forwards each call to `POST /computer/tools/{name}`. Caller identity is the agent id the backend put in its environment (`POLLY_AGENT_ID`) plus the backend token.

| Tool | Effect |
| --- | --- |
| `computer_run(command, cwd?)` | Shell command, timeout 60 s default, output capped. |
| `computer_read_file(path)`, `computer_write_file(path, text)` | Files in the sandbox. |
| `browser_open(url)`, `browser_snapshot()`, `browser_click(ref)`, `browser_type(ref, text)`, `browser_screenshot()` | Browser actions. `browser_type` refuses password fields. |
| `request_login(site, why)` | Same as `ask_user_on_computer` with "Sign in to <site>". Creates a Needs you ask and waits. Returns when the user hands back, or after 4 minutes says the ask is still waiting. |

Output is truncated and wrapped as data. Tool replies never contain secrets or stream tokens.

### Login ask

`request_login` uses the existing approvals flow (additions only): the service keeps its own ask (id `login-<hex>`) in the shape of an approval, with one option "Open computer" and one "Not now", listed through `approval_sources` and answered through `approval_resolvers`. Pressing "Open computer" opens the Computer pane and starts take over. The ask resolves on hand back.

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

- The pane is a layer over the agent's chat in the tablet (`ComputerLayer` in `Hub.tsx`), opened from the chat header (`ComputerButton`) or the chip beside the agent's card in `PeopleTab` (`ComputerChip`). It is a flat 2D view, not 3D.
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

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Startup cleanup lists every `polly=1` sandbox -> only this install's, by the extra label `polly_home`, so two Macs on one account never delete each other's computers. `backend/src/polly_backend/sandboxes/provider.py` (`labels_for`, `home_labels`), `backend/src/polly_backend/sandboxes/service.py` (`cleanup_orphans`)
- Computer tools on the same tool server as the Chief and team tools -> their own stdio server `polly-computer`, forwarding to `POST /computer/tools/{name}`, caller fixed by `POLLY_AGENT_ID`. `backend/src/polly_backend/sandboxes/wiring.py` (`mcp_config`), `backend/src/polly_backend/sandboxes/routes.py`
- Delete from the manager's remove path -> the service follows `agent.removed` on the hub. `backend/src/polly_backend/sandboxes/wiring.py` (`_follow_removals`)
- Lost-user timer resets on input or heartbeat -> on input or Keep control only. `backend/src/polly_backend/sandboxes/service.py` (`touch`, `_watch_idle`), `backend/src/polly_backend/sandboxes/stream.py`
- `request_login` waits until hand back -> it is an alias of `ask_user_on_computer` and returns "waiting" after 4 minutes while the ask stays open. `backend/src/polly_backend/sandboxes/tools.py`, `backend/src/polly_backend/sandboxes/service.py` (`LOGIN_WAIT`)
- Login ask as an engine `Approval` -> the service's own `login-` ask, through `approval_sources` and `approval_resolvers`. `backend/src/polly_backend/sandboxes/service.py` (`_ask_wire`), `backend/src/polly_backend/sandboxes/wiring.py`
- Pane as a tab in `PeopleTab` -> a layer over the agent's chat, opened from the chat header or a chip in People. `web/src/office/computers/ComputerEntry.tsx`, `web/src/office/hub/Hub.tsx`
- "Like `staff.json`" -> the staff file is `agents.json`. `backend/src/polly_backend/agents/store.py`, `backend/src/polly_backend/sandboxes/store.py`
