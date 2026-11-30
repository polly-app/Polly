# Design Document: connected-apps

## Overview

A new package `backend/src/polly_backend/apps/` owns every Composio call behind a small interface, plus the grant store and the permission check. All app calls from agents pass through one gate. Asks reuse the existing approval flow and `/ws` events. The web adds a "Connected apps" section in Settings and an "Access" screen.

**To confirm in implementation (task 1):**

- Composio docs for the installed `composio` version (`pyproject.toml` has `composio>=0.32.0`): how to list toolkits, start a connection (connected account) for a user id, get the sign-in URL, poll status, list and execute tools, and what tool metadata says about read-only or destructive actions. Use Context7 or the official docs; do not guess names.
- How the app opens a URL in the user's browser. Check `WebSurface.swift` and `bridge.ts` for an existing open-URL message. If none, add one message and handle it on the Swift side (this is the only Swift change, and it needs the user's OK).
- How approvals are built: `agents/manager.py` has `approval_resolvers` and `approval_sources` for asks not owned by one agent runtime (team sign-offs use them). The app asks join the same way. Read `teams/service.py` for the pattern.
- Where the Settings tab keeps the voice key (`chief/settings_store.py`, `hub/SettingsTab.tsx`) so the Composio key follows the same path.

## Findings (task 1)

Confirmed against the installed SDK source (`composio` 0.32.0 in `backend/.venv`) and the official docs (`docs.composio.dev`: authenticating tools, executing tools, toolkit versioning, connected accounts, migrating initiate to link).

**Composio**

- Client: `Composio(api_key=...)`. No key raises `ApiKeyNotProvidedError`. The SDK is synchronous, so every call runs in `asyncio.to_thread`.
- One Composio user per install: a random id kept in `settings.json` (`apps.userId`). Every account is linked and every action runs under that id (Requirement 5.1).
- Link: `composio.connected_accounts.link(user_id, auth_config_id)` returns a request with `id` and `redirect_url` (the hosted sign-in page). `initiate()` and `toolkits.authorize()` use the endpoint Composio is retiring for managed OAuth, so they are not used. The auth config comes from `composio.auth_configs.list(toolkit_slug=...)`, or is created once with Composio-managed auth.
- Status: `composio.connected_accounts.get(id).status` is one of `INITIALIZING`, `INITIATED`, `ACTIVE`, `FAILED`, `EXPIRED`, `INACTIVE`, `REVOKED`. `ACTIVE` is linked; `FAILED`, `EXPIRED`, `REVOKED` end the wait. An unfinished link expires after 10 minutes on Composio's side.
- Linked apps: `composio.connected_accounts.list(user_ids=[id], toolkit_slugs=[...], statuses=["ACTIVE"]).items`. Each item has `toolkit.slug`, `alias` and a `state` that holds tokens: the state is never read, logged or sent on.
- Unlink: `composio.connected_accounts.delete(id)` for each active account of the app.
- Actions: `composio.tools.get_raw_composio_tools(toolkits=[slug], search=query, limit=n)` and `composio.tools.get_raw_composio_tool_by_slug(slug)`. A tool has `slug`, `name`, `description`, `input_parameters`, `version`, `toolkit.slug` and `tags`.
- Metadata for classifying: `tags` carries the hints `readOnlyHint`, `createHint`, `updateHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` (the SDK's `ToolRouterTag`). The public docs do not describe them, so they are used as hints only: a destructive hint or a send or delete word in the name always wins, and with no hint the name decides.
- Execute: `composio.tools.execute(slug, arguments, user_id=..., version=...)` returns `{data, error, successful}`. Manual execution refuses the version `latest` (`ToolVersionRequiredError`), so the version of the tool that was described and classified is passed; when a tool reports none, `dangerously_skip_version_check=True` is used.
- Toolkit slugs: `gmail`, `notion`, `slack`, `linear`, `googledrive`. An app's slug in Polly is its toolkit slug.

**Opening the sign-in page**

- The bridge has no open-URL message (`bridge.ts`, `WebSurface.swift`, `OfficeView.swift` handle only `office.backendRequest` / `backend.get`). The user could not be asked from the build session, so no Swift was changed.
- Inside the app `window.open` and `target="_blank"` do nothing: the web view has no `createWebViewWith` handler. So the backend, which runs on the user's Mac, opens the sign-in page itself with `webbrowser.open` (https URLs from Composio only, never a URL from a request). The link route answers `{linkUrl, opened}`; the page shows "Open the sign-in page" and "Copy link" as the fallback, which is also what a plain browser uses. A bridge message can replace this later without touching the backend.

**Approvals**

- `AgentManager.approval_sources` are callables that return pending approvals as wire dicts for `GET /approvals` and the `/ws` hello. `approval_resolvers` are tried by `POST /approvals/{id}` for ids the manager does not own, and return True when handled (`teams/wiring.py` does this for sign-offs). App asks join both. Their ids start with `appask-`.
- A resolver gets the `Decide` body: `decision` is `allow`, `deny` or an option id. App asks read `allow` as "allow once".
- Agents' CLIs also ask ACP permission before calling an MCP tool. Like the team tools, the `polly-apps` tools are answered by an `auto_approvers` entry, so the gate's ask is the only one the user sees.
- The tablet drops fields it does not know from an approval, so the ask's structure (app, action, content fields) is served by `GET /apps/asks` and the `app.ask` event; title and detail stay complete plain text for any other reader.

**Settings key**

- `chief/settings_store.py` keeps the voice key in `settings.json` (mode 0600) and returns only `hasKey` and `source`. The Composio key follows the same path under `apps.apiKey`; `COMPOSIO_API_KEY` in the environment or `backend/.env` wins over the file.

**Project**

- "This project" is the agent's `teamId`: the grant is saved for the team, so every member has it, and it goes when the team is dismissed. An agent with no team is its own project.

## Architecture

```mermaid
flowchart LR
  subgraph BE["backend/src/polly_backend/apps"]
    PV[client.py interface] --> CP[composio_client.py]
    PV --> FK[fake_client.py]
    GT[gate.py permission check] --> GR[grants.py store]
    GT --> PV
    GT --> AS[asks.py approvals]
    TL[tools.py app tools] --> GT
    CN[connections.py link state] --> PV
    RT[routes.py] --> CN
    RT --> GR
  end
  AG[Agent CLI] -- MCP tools --> TL
  AS -- approval.requested --> NY[Needs you]
  subgraph Web["web/src/office/apps"]
    AST[appsStore] --> CA[ConnectedApps in Settings]
    AST --> AC[AccessScreen]
  end
  BE -- /ws app.* events --> AST
  CP --> C[(Composio)]
```

## Data model

```
App        { slug, name, state: not_linked|linking|linked|error, account?: string, error?: string }
Grant      { id, subject: {kind: "agent"|"team", id}, app, level: "read"|"write",
             scope: "project"|"always" , createdAt }
ActionClass: read | write | ask      (ask = always-ask)
```

Stored in `grants.json` in the data folder, atomic write like `agents.json`. "Once" answers are kept in memory only and consumed by the one call that waited. App link state comes from Composio, cached briefly for display only.

## Backend

### Client interface

`client.py` is a `Protocol`: `list_apps()`, `start_link(app) -> {url, linkId}`, `link_status(linkId)`, `list_actions(app, query)`, `describe(app, action)`, `execute(app, action, args)`, `unlink(app)`. `ComposioClient` wraps the SDK. `FakeClient` serves canned apps and actions and is picked by `POLLY_APPS_FAKE=1`. `COMPOSIO_API_KEY` comes from the process environment or the settings store, never the repo (`.env.example` already lists it as a later key; add the comment line).

### Classifying an action

`classify.py` is pure. Input: app slug, action name, optional tool metadata. Output: `read`, `write` or `ask`.

1. A destructive hint means `ask`.
2. A sending or deleting word in the name (`send`, `reply`, `forward`, `delete`, `remove`, `trash`, `archive` and more, or posting a message) means `ask`, unless a read-only hint is on an action whose first word is a reading verb.
3. A read-only hint means `read`; a create or update hint means `write`.
4. With no hint, the first word decides: `list`, `get`, `search`, `read`, `fetch`... are `read`; `create`, `update`, `add`, `edit`... are `write`.
5. Anything else is `ask`. Unknown never becomes allowed.

Table-driven tests cover each app.

### Gate

`gate.py` `check(agent, app, action, args)`:

1. Classify the action.
2. If the app is not linked, create an ask with "Connect now" and wait.
3. If class is `ask`, create an ask with options once or deny, and wait. Never saved.
4. Else look for a grant: the agent's own, then the agent's team. If level covers the class, run.
5. Else create an ask with four options and wait. The answer saves a grant (`project` or `always`) or runs once.
6. Run: execute through the client, return a size-capped result wrapped as data.

The grant check runs at the moment of every call. A call that waits re-checks after the answer and after any removal (Requirement 4.3).

"Project" means the agent's `teamId`. For an agent with no team it means the agent itself. If the design check finds a better project notion in the agents data, change it here.

### Asks

`asks.py` builds `Approval` objects (same model as other asks) with kind `approval`, a title like "Mia wants to send an email in Gmail", a detail line with the content, and options. The "Connect now" button is an option of kind `other` whose id is `connect:<app>`. The manager's `approval_resolvers` hook handles `POST /approvals/{id}` for these ids, so nothing new is needed in the web ask list beyond showing the button's result. After Connect the gate polls link status, then continues without a second ask.

### Tools

Served on the local tool server, caller identity from the session token.

| Tool | Effect |
| --- | --- |
| `app_list()` | Linked apps and what this agent may do, in short form. |
| `app_find_actions(app, query)` | Search actions. Needs no grant. |
| `app_run(app, action, args)` | Goes through the gate. |

One generic `app_run` keeps the tool list small and puts every check in one place.

### Routes (all `require_token`)

`GET /apps`, `POST /apps/{slug}/link`, `POST /apps/{slug}/unlink`, `GET /grants`, `POST /grants`, `DELETE /grants/{id}`, `PUT /teams/{id}/defaults`, `GET/PUT /apps/settings` (key set or not, never the key). Events: `app.state`, `grant.added`, `grant.removed`.

### Removal is immediate

`DELETE /grants/{id}` removes the grant, emits `grant.removed`, and cancels any waiting call for that agent and app that depended on it. The next call checks again.

### Link flow

`POST /apps/{slug}/link` returns a URL. The web asks the app (bridge) to open it. The backend polls link status every 2 seconds for up to 5 minutes and emits `app.state`. In a plain browser the web opens it with a normal link.

## Web

New folder `web/src/office/apps/`.

| File | Job |
| --- | --- |
| `appsApi.ts`, `appsStore.ts` | HTTP, WS reducer, selectors. |
| `ConnectedApps.tsx` | Parts of the "Apps" section in `SettingsTab` (`AppActions` for link and unlink, `KeyField`, `AccessLayer`); `SettingsTab` draws the list itself as app cards. |
| `AccessScreen.tsx` | Rows by agent and team, columns by app, remove button, add grant, team defaults. |
| `accessRows.ts` | Pure: grants and staff to rows and cell labels. |
| `askText.ts` | Pure: plain wording for an ask. |

- The ask joins Needs you through the existing ask list. The new option kinds fit the existing option list. If the existing list cannot show a button that links, add one small case and keep the rest.
- Access is a screen reached from Settings, not a new tab, so the tablet's tab list stays as it is.
- Colors: `var(--polly-*)`. No brand hex.
- Plain browser: both views show an offline state.

## As built

### Interfaces for other stages

`apps.wiring.install(app, require_token, manager, token=...)` returns an `Apps` object (also kept as
`apps.wiring.installed`). A stage that sets or checks app access (the departments spec: a
department's `allowedApps` as its residents' default) uses these and nothing lower:

| Call | What it does |
| --- | --- |
| `apps.gate.add_grant(subject, app, level, scope="always")` | Saves a grant and publishes `grant.added`. `subject` is `Subject(kind="agent" \| "team", id)`, `level` is `"read"` or `"write"`, `scope` is `"project"` or `"always"`. One grant per subject and app: a new one replaces the old. Calls waiting on an ask that the grant now covers go on at once. |
| `apps.gate.remove_grant(grant_id)` | Removes it and publishes `grant.removed`. Calls waiting on it are refused; the next call asks again. Returns the grant, or None. |
| `apps.grants.find(subject, app)` | That subject's own grant, or None. |
| `apps.grants.level_for(agent_id, team_id, app)` | The level that decides for an agent: its own grant, else its team's, else None. |
| `apps.grants.allows(agent_id, team_id, app, action_class)` | The grant that covers a `read` or `write` action, or None. Always None for `ask`. |
| `apps.gate.run(agent_id, app, action, args)` | Runs one app action through every check (asks the user when it must). Returns `Outcome(ok, text)`, never raises for a refusal. An agent's own `app_run` comes through here. |
| `apps.connections.apps()` / `is_linked(slug)` | The apps and their link state (the second asks Composio, never a cache). Use it to cap a default at what is linked. |
| `apps.staff.team_namers.append(fn)` | `fn(team_id) -> str \| None`: names a team that is not one of the engine's (a department), for "for this project" in asks. |
| `apps.staff.subject_checks.append(fn)` | `fn(Subject) -> bool`: True keeps the grants of a subject with no agents yet (a department before its residents are hired). Without it, such grants are pruned. |

How a department maps on: give it a team id (its residents get `teamId` = that id), then call
`add_grant(Subject(kind="team", id=department_id), app, level, "project")` for each allowed
app. Residents inherit it; a resident's own grant still wins; sending and deleting still ask.
"Not more than the user granted" is the caller's rule: only add defaults for apps that are
linked, and never above the level the user chose.

Events on `/ws`: `app.state {app}`, `app.ask {ask}`, `grant.added {grant}`, `grant.removed {id,
grant}`, `grant.once {once}`, `grant.changed` (reload), plus the shared `approval.requested` /
`approval.resolved` for the asks (ids start with `appask-`).

### Where it departs from the plan above

- **Opening the sign-in page.** No bridge message was added and Swift is unchanged (the user
  could not be asked from the build session). The backend opens the page with `webbrowser.open`
  (https only, URL from Composio, never from a request), and the tablet shows "Open the sign-in
  page" and "Copy link" as the fallback. In a plain browser "Open" uses `window.open`. A bridge
  message can take over later without a backend change.
- **Its own tool server.** The app tools are a separate stdio MCP server, `polly-apps`
  (`apps/mcp_server.py`), given to every agent, not tools added to the Chief's or the team's
  server. An `app_run` can wait for the user a long time: the server polls
  `POST /app-tools/calls/{id}/wait` in 20 second slices, answers pings meanwhile, and a
  `notifications/cancelled` or the agent's exit withdraws the ask. Who is calling comes from a
  per-agent secret in its environment (`POLLY_APPS_SESSION`), not from an agent id it sends.
- **The CLI's own permission ask** for these three tools is answered by an `auto_approvers` entry,
  so the user sees one ask (the gate's, with the content), not two.
- **"Connect now" on a send or delete** does not send. After the sign-in the card is replaced, in
  the same place, by an "Allow once / Deny" card with the same content. For a read or a write,
  "Connect now" counts as "allow once" for that call, as planned.
- **A late answer.** If the agent stopped waiting before the user answered, nothing runs; the
  agent gets a message with the answer, and an "allow once" is kept for that exact call only.
- **A "no" is final for a minute.** The same call (same app, action and arguments) from the
  same agent is refused without a new ask for 60 seconds.
- **Extra routes.** `GET /apps/asks` (the asks' structure; the tablet's approval reader drops
  fields it does not know), `POST /apps/{slug}/cancel-link`, the `/app-tools` routes, and
  `POST /apps/fake/call`, which exists only with `POLLY_APPS_FAKE=1` (to make an agent ask while
  trying the screens).
- **The key.** `config.py` (from `main`) loads `backend/.env` into the environment; the provider
  reads `COMPOSIO_API_KEY` from there, else `apps.apiKey` in `settings.json` through
  `chief/settings_store`'s `_read` and `_write`, so that file keeps one writer.
- **Web.** Files are in `web/src/office/apps/` as planned, plus `AppAsk.tsx` (the ask's card body),
  `appsState.ts` (the pure reducer), `appsKeys.ts` (arrow keys), `appIcons.tsx` and `apps.css`. The
  Access screen is opened from the section ("Who can use what") and drawn over the Settings tab
  by a portal (`AccessLayer`). `SettingsTab.tsx` draws the "Apps" section itself, as app cards,
  with `AppActions` and `KeyField` from `ConnectedApps.tsx`. The apps store loads and listens only while one
  of its views is mounted.
- **Keys on these screens.** Tab closes the tablet, so these screens move focus with the arrows
  (nearest control in that direction), Enter or Space press, Delete removes the focused access, Esc
  leaves Access. In Needs you an app ask uses the same keys as every ask: A is "allow once", D is
  "deny", left and right and Enter reach "for this project" and "always".

### Real-key check (task 6.4, read-only)

Run on 2026-11-17 with the real `COMPOSIO_API_KEY`, loaded into one process only and never
printed, under a throwaway Composio user id (not this install's). Nothing was signed in to,
sent, written or deleted in any real account.

- `ComposioClient.list_apps()` answers (no apps linked for a new user).
- `list_actions` returns real actions for all five apps, with `tags` and a dated `version`
  (for example `20261116_00`), so `execute` gets a pinned version.
- The tags are the MCP-style hints the SDK names (`readOnlyHint`, `createHint`, `updateHint`,
  `idempotentHint`, `openWorldHint`) mixed with free labels (`important`, `messages`,
  `deprecated`). No `destructiveHint` was seen on the sampled actions. **Sending carries
  `createHint` only** (`GMAIL_SEND_EMAIL`, `SLACK_CHAT_POST_MESSAGE`), so the hints alone would
  have made a send a "write". The name rule catches both as always-ask. These real tag sets are now
  rows in `test_classify`.
- One read is over-asked: `GMAIL_SETTINGS_SEND_AS_GET` (read-only hint, but "send" comes before
  the reading verb). Left that way on purpose: asking too often is the safe side.
- `describe` refuses an action of another app (`SLACK_SEND_MESSAGE` asked of Gmail).
- `start_link("linear")` returns an https sign-in page on `connect.composio.dev` and a
  connected-account id (`ca_...`); its status reads "pending". The sign-in was not opened or
  finished; Composio lets an unfinished link expire after 10 minutes. If the project had no auth
  config for Linear, this step created one with Composio-managed auth (the same as linking from
  the tablet would).

Not checked (needs the user's own sign-in): a finished link and the account name shown for it,
running an action, unlinking, and an agent's ask answered against a real account.

## Error handling

| Case | Result |
| --- | --- |
| No key | Section says how to add it. Tool reply says the same. |
| Link fails or times out | App shows error with Retry. A waiting ask stays open. |
| Composio down | Tool reply explains. No grant changes. |
| Grant removed while waiting | The waiting call is refused with a plain reason. |
| Unknown action | Treated as always-ask. |
| Huge result | Cut and marked as cut. |

## Testing

- Pure tests: `classify`, grant matching and level order, `accessRows`, `askText`.
- Gate tests with `FakeClient`: each path in the Gate list, always-ask never saved, remove while waiting, unlink drops grants, two agents ask separately.
- Route tests need the token. Restart test: grants stay, "once" does not.
- Real Composio is never used in unit tests. A manual check with a real key is the last task.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Five apps (Gmail, Notion, Slack, Linear, Drive) -> the list in the catalog, those five first, grouped by kind. `backend/src/polly_backend/apps/catalog.py`
- A "Connected apps" section -> an "Apps" section under Connections in Settings, drawn by `SettingsTab.tsx` as app cards; `ConnectedApps.tsx` gives its parts. `web/src/office/hub/SettingsTab.tsx`, `web/src/office/apps/ConnectedApps.tsx`
- Classify by metadata first, then name words -> a destructive hint, then a sending or deleting word (with one read-only exception), then the read-only, create and update hints, then the first word. `backend/src/polly_backend/apps/classify.py`
- "Like `staff.json`" -> the staff file is `agents.json`. `backend/src/polly_backend/agents/store.py`
