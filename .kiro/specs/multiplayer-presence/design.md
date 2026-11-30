# Design Document: multiplayer-presence

## Overview

A Cloudflare Worker in `server/` holds one Durable Object per office. Clients connect over a WebSocket, send their own state when it changes (at most 10 Hz), and get batched peer states back once per server tick. The web office draws peers that share its space with the existing Character code, smoothed by a 100 ms interpolation buffer. The Worker also serves `web/dist`, so a browser guest needs no Mac app.

```
 Mac app (polly://app)           Browser guest (workers.dev)
   office.html                     office.html?join=<code>
        \                               /
         wss  /parties/office/<code>   wss
                \                    /
              Worker (server/src/index.ts)
                 |  routePartykitRequest
              OfficeRoom Durable Object (one per code)
```

Agents are untouched. Nothing from the local backend goes to the server.

## Confirmed (task 1)

Checked against the installed packages and the code on 2026-11-17.

- **PartyServer 0.5.10.** As assumed: `Server` with `onStart`, `onConnect`, `onMessage`, `onClose`, `onError`, `onRequest`, `onAlarm`; `static options = { hibernate: true }`; `connection.setState` (up to 2 KB, read back as a deep-readonly copy); `routePartykitRequest` with `onBeforeConnect` / `onBeforeRequest`; `getServerByName`. The party name is the kebab-cased binding name, so the binding is `Office` (class `OfficeRoom`) to get `/parties/office/<code>`.
- **Test pool.** `@cloudflare/vitest-pool-workers` is deprecated and renamed `@cloudflare/vitest-plugin` (1.8.x, `cloudflareTest({ wrangler })`). `server/` uses vitest 4 with it; the helpers come from `cloudflare:test` (`SELF`, `env`, `runInDurableObject`, `runDurableObjectAlarm`).
- **Free plan.** SQLite-backed classes only (`new_sqlite_classes`), 100,000 requests a day, 5 GB storage. The 20-to-1 count for incoming WebSocket messages and whether auto-response pings are billed were not confirmed from the live pricing page; the budget table below still assumes 20-to-1.
- **Create-route limit.** No rate-limit binding is relied on: a tiny `CreateLimit` Durable Object per IP allows 20 offices an hour.
- **Static assets.** Need `html_handling: "none"`; by default `/office.html` answers 307 to `/office`, which would drop the page name from invite redirects.
- **The player.** `playerPose` (world metres, `explore/Explorer.tsx`). Clip, ground speed and jump tuck were private to `Explorer`; it now also writes `playerMotion` `{ clip, speed, air }` each frame. Space: `interiorSession.active` and `.level`, building from `interiorStore.get().building` ("hq", or `<plotId>:<departmentId>` for a tower).
- **Towers.** Department ids are each person's own, so a tower's space id is its plot id (`plot-tower-5`), the part before `:`.
- **Looks.** `Appearance` is `{ avatar, badge }`. The server checks the avatar is a plain id (letters, digits, `_`); the client maps any id through `avatarById`, which falls back to an installed avatar, so a look can never become a URL. Badges are not sent.
- **Characters and labels.** `Character` applies its own detail tiers per instance (frustum and distance), and its `label` prop goes through `LabelLayer`. Peers are mounted only while they share the player's space.
- **WKWebView.** Not checked yet: ATS for `ws://localhost:8787` and the `Origin` sent from `polly://app` need a run of the Mac app (task 8.2). The server allows `polly://app`.
- **Tablet spot.** A "Together" section at the top of the Settings tab.

### Changes from the design while building

- `PeerState` also carries `spd` (ground speed) and `air` (jump tuck), so a peer's walk and run play at the right rate and jumps show. `anim` is one of `idle`, `walk`, `run`, `sit`, `wave`, `talk`.
- No `web/.env.development` / `.env.production`: the root `.gitignore` ignores `.env.*`. `multiplayer/config.ts` holds the defaults (localhost:8787 in dev, `https://polly.pollyos.workers.dev` in builds), a page served by the Worker uses its own origin, and `VITE_POLLY_SERVER_URL` (for example in an ignored `web/.env.local`) or `?server=` override them.
- The interpolation delay is 120 ms. The server stamps each batch when it sends it, so a little over one tick keeps two states around render time.
- Peers appear and disappear without the 300 ms fade (the shared character materials would need per-instance copies). While reconnecting they freeze; after 5 s they hide.
- The join prompt for `?join=` shows once; after Leave it does not come back.

## Folder layout

```
server/
  package.json          its own pnpm project: partyserver, wrangler, vitest, @cloudflare/vitest-plugin
  wrangler.jsonc        DO bindings Office and CreateLimit, sqlite migration, assets from ../web/dist
  tsconfig.json         path alias @polly/net -> ../web/src/shared/net
  vitest.config.ts      cloudflareTest (@cloudflare/vitest-plugin) config
  src/
    index.ts            fetch handler: /api/offices, /join/<code>, /parties/*, assets
    officeRoom.ts       OfficeRoom (PartyServer Server)
    origin.ts           allowed origins
    createLimit.ts      CreateLimit: offices made per IP (codes are made and parsed in shared/net/codes.ts)
    limits.ts           size and rate limits (pure)
  test/
    officeRoom.test.ts  Workers tests (@cloudflare/vitest-plugin)
web/src/shared/net/     THE shared module (pure TS): imported by web and server
  protocol.ts           message types, version
  validate.ts           guards and clamps
  codes.ts              code alphabet and format (used by both sides)
  index.ts
web/src/office/multiplayer/
  session.ts            partysocket, reconnect, resume, and the presence store (peers by id, self id, status)
  localState.ts         decides when to send (10 Hz cap, on change; pure)
  space.ts              current space id
  interp.ts             interpolation buffer (pure)
  RemotePeople.tsx      draws peers in my space; PresenceSender reads the player and sends
  InvitePane.tsx        Invite people, join by code, leave (TogetherSection, JoinPrompt, PresenceChip)
  config.ts             VITE_POLLY_SERVER_URL
  __tests__/
```

**Why the shared module sits in `web/src/shared/net/`.** `web/` already has `shared/`, and there is no pnpm workspace. The server reaches it through a tsconfig path alias, and wrangler's bundler follows it. The module must stay pure (no DOM, Three.js or Workers types) so both sides compile it. The alternative, a workspace package under `packages/`, means a root `pnpm-workspace.yaml` and is more change than this needs. Revisit if a third consumer appears.

## Protocol (`shared/net/protocol.ts`)

JSON over the socket. Every message has a `t` field. `PROTOCOL_VERSION` is sent on connect; a mismatch closes with a "please update" reason.

| Direction | `t` | Fields |
| --- | --- | --- |
| client -> server | `hello` | `v`, `name`, `look`, `resume?` |
| client -> server | `state` | `s` (a `PeerState`) |
| server -> client | `welcome` | `selfId`, `resume`, `peers: Peer[]`, `serverTime` |
| server -> client | `joined` | `peer: Peer` |
| server -> client | `left` | `id` |
| server -> client | `batch` | `serverTime`, `states: [id, PeerState][]` |
| server -> client | `error` | `code`: `full`, `no-office`, `bad-version`, `bad-hello`, `too-big`, `too-fast`, `replaced` |

```ts
type Space =
  | { k: "island" }
  | { k: "building"; id: string; level: number };   // HQ is id "hq"; level 0 is the lobby

type PeerState = {
  p: [number, number, number];   // world position, metres, rounded to 1 cm
  yaw: number;                   // radians, rounded to 0.01
  anim: "idle" | "walk" | "run" | "sit" | "wave" | "talk";   // PEER_ANIMS
  spd: number;                   // ground speed, m/s
  air: number;                   // 0 on the ground, up to 1 in the air (jump tuck)
  sp: Space;
  seq: number;                   // client counter, for order
};

type Peer = { id: string; name: string; look: Look; s: PeerState | null };
```

`Look` is `{ avatar: string }`, the avatar id only (no URLs, no badge). The validator checks it is a plain id (letters, digits, `_`), and the client maps it through `avatarById`, so a guest cannot point the client at an arbitrary model URL.

A `state` message is about 120 bytes. The size limit is 2 KB (a `hello` with a look fits in well under 1 KB).

`validate.ts` has one guard per message. It returns a clamped copy or `null`. Clamps: name trimmed to 24 characters with control and bidi characters removed; positions within ±1000 m (`WORLD_LIMIT`) and rounded to 1 cm; yaw wrapped; `spd` 0 to 20; `air` 0 to 1; `level` within 0 to 99.

## Invite codes (`shared/net/codes.ts`)

- 16 characters from a 32-letter alphabet without look-alikes (Crockford base32), so 80 bits. Shown as `XXXX-XXXX-XXXX-XXXX`.
- Made on the server with `crypto.getRandomValues`, by `makeCode` in the shared module.
- `parseCode` accepts a bare code, with or without dashes and any case, a full `/join/<code>` link, or a link with `?join=<code>`. It folds `O` to `0` and `I`, `L` to `1`.

## Server

### Routes (`server/src/index.ts`)

| Route | What it does |
| --- | --- |
| `POST /api/offices` | Make a code, tell that object to mark itself created, return `{ code, link }`. |
| `GET /join/<code>` | `302` to `/office.html?join=<code>`. The page is built with `base: "./"`, so serving it at `/join/<code>` would break its relative asset paths. |
| `/parties/office/<code>` | WebSocket upgrade, through `routePartykitRequest`. |
| anything else | Static assets from `web/dist`. |

Every route checks `Origin` against `polly://app`, the Worker's own origin, and `http://localhost:*` in dev (`origin.ts`). The CORS preflight answers only those. The Origin check stops other web pages from using the server from a visitor's browser. It is not access control. The code is the access control.

`POST /api/offices` is the one route that makes state. It is limited per IP by a small `CreateLimit` Durable Object per address (`server/src/createLimit.ts`): 20 offices an hour, then `429`.

### OfficeRoom (`server/src/officeRoom.ts`)

A PartyServer `Server` with hibernation on.

- **Created flag.** Storage holds `created: true`, set only by `POST /api/offices`. `onConnect` with no flag sends `error no-office` and closes. A join never makes an office.
- **Join.** The first message must be `hello`. A socket with no hello after 5 s is closed by the next 5 s alarm; any other first message closes it with `bad-hello`. On a valid `hello`: refuse with `full` if 16 people are already in; otherwise give an id and a resume token, keep `{ id, name, look, s, resume }` with `connection.setState` (it survives hibernation), send `welcome` with every peer, and send `joined` to the rest.
- **Resume.** A `hello` with a known `resume` token takes over the old id. The old socket, if still open, is closed without a `left`. So a reconnect never shows a person twice.
- **State.** A valid `state` with a newer `seq` replaces the stored state and marks the id dirty in memory. If no flush is waiting, a 100 ms `setTimeout` is set. The flush sends one `batch` with every dirty state to every socket, then clears. With nobody moving, no timer runs and the object can hibernate. If the object wakes from hibernation, the in-memory dirty set is empty, which is correct.
- **Leave.** `onClose` and `onError` send `left` to the rest.
- **Ghosts.** The client sends `ping` every 2 s. The auto-response answers `pong` without waking the object. While anyone is connected, an alarm runs every 5 s. It reads `getWebSocketAutoResponseTimestamp` and the last message time for each socket, and closes any socket silent for more than 6 s. That sends `left`. The alarm stops when the room is empty.
- **Limits (`limits.ts`, pure).** Over 2 KB: drop and count. Three in a minute: close with `too-big`. Rate: a token bucket per socket, 20 per second with a burst of 30. Over it: drop. Over 60 per second for 2 s: close with `too-fast`. Anything that fails the guard: drop.

### Free plan budget

Assumes the 20-to-1 count for incoming WebSocket messages; task 1 confirms the numbers.

| Case | Incoming msgs/s | Requests/hour |
| --- | --- | --- |
| 16 people all walking, 10 Hz | 160 | about 28,800 |
| 16 people, 2 Hz average (send on change) | 32 | about 5,800 |
| Pings, 16 people | 8 (auto-response) | not billed if confirmed |
| Ghost alarm | 0.2 | 720 |

Outgoing messages are not billed. The free daily request limit (about 100,000) covers several hours of a full, busy office per day. That is enough for v1. The tablet shows nothing about limits; the server logs when a room passes a threshold.

## Web client

### Config (`multiplayer/config.ts`)

In order: `?server=<url>` on the page; the page's own origin when the Worker serves it over http(s); `import.meta.env.VITE_POLLY_SERVER_URL`; then the defaults in `config.ts`, `http://localhost:8787` in dev and `https://polly.pollyos.workers.dev` in builds. There are no `web/.env.development` or `web/.env.production` files. Nothing here is a secret. A deployed guest never depends on the build-time URL.

### Connection (`multiplayer/session.ts`)

A `PartySocket` to `office/<code>`. It reconnects with backoff on its own (0.5 s to 8 s). On each open it sends `hello` with the stored `resume` token (kept in `sessionStorage` per code). It parses messages with the shared guards and keeps the presence store in the same file (`presence`, `usePresence`, `peers`). Closes in `FINAL_CLOSES` stop the reconnecting. Status: `idle`, `creating`, `connecting`, `live`, `reconnecting`, `refused`, with the reason as plain text in `error`.

### Sending (`multiplayer/localState.ts`)

`PresenceSender` (in `RemotePeople.tsx`) runs in `useFrame` and copies `playerPose`, `playerMotion` (clip, speed, air) and the space. `localState.ts` decides: send a `state` only when something changed past a threshold (2 cm, 0.02 rad, anim, air, moving or standing, space), and at most every 100 ms. A standing player sends nothing. A moving player resends every 2 s so a lost message heals.

### Space (`multiplayer/space.ts`)

`spaceFor(active, building, level)`, from `interiorSession` and `interiorStore`. Outside is `island`. Inside the HQ is `{ building: "hq", level }`. A department tower uses its plot id (the part of the building id before `:`).

### Interpolation (`multiplayer/interp.ts`, pure)

- Each peer keeps the last few states with their server time.
- Render time is `serverNow - 120 ms` (`INTERP_DELAY_MS`), where `serverNow` is local time plus an offset estimated from `welcome` and `batch` `serverTime`: the largest offset seen, eased down 2 ms a second, so render time never runs back.
- Position: linear between the two states around render time. Yaw: shortest-arc lerp. Anim: the state at or before render time.
- Past the newest state: hold still at it (no guessing ahead).
- Snap, not slide, when the space changes or the jump is over 3 m.

### Drawing (`multiplayer/RemotePeople.tsx`)

- Mounted inside the office scene, outside the hub. For each peer whose space equals mine, render the existing `Character` with the peer's look and pose from `interp.ts`.
- Name tags go through the existing `LabelLayer.tsx` (the `Character` `label` prop), styled as a person tag (different from agent tags), with brand tokens from `brand.ts` and `base.css`.
- Peers join the same detail-tier budget as agents (`detailTier.ts`), so 15 peers do not add a new full-detail class of character.
- No new materials or colors are hard-coded. Both themes are tested.
- (Not built) A peer fades in on join and fades out on leave over 300 ms. Peers appear and disappear at once; while reconnecting they freeze, and after 5 s they hide.

### Map dots

`map/mapSources.ts` has `collectPeers`, which reads `peers` from `session.ts` and returns `PeerMarker`s. There is no `peer` dot kind in `mapModel.ts`: `MapTab.tsx` places the markers and `OtherMarker` in `IslandMap.tsx` draws each one (`.map-peer`): a ring with the person's initial, so it differs from agent dots and the player arrow by shape, not only by color. Peers in the HQ show on their floor's plan; everyone else, towers included, shows on the island.

### Tablet (`multiplayer/InvitePane.tsx`)

- Solo: "Invite people" and "Join with a code".
- Invite: calls `POST /api/offices`, joins it, shows the link and the code, each with a copy button.
- Join: a field that accepts a code or a link (`parseCode`), plus the name field. The name defaults from the last use; the look is the current avatar.
- In an office: the code, the people list with names, and "Leave".
- Errors show plain text: full, no such office, server not reachable, please update.
- In a browser opened with `?join=<code>`: the name prompt shows at once, then it joins.

Placement: the "Together" section (`TogetherSection`) at the top of the Settings tab (`hub/SettingsTab.tsx`), not a restructured `Hub.tsx`. `JoinPrompt` and `PresenceChip` (a small status line while in an office) are mounted by `OfficeScene.tsx`.

## Mac app

No Swift change expected. The page opens the socket itself. Task 1 checks ATS for `ws://localhost:8787` in Debug and the `Origin` value. If ATS blocks it, add a Debug-only exception in `apps/macos/project.yml` (Info.plist settings) and run `make project`.

## Makefile and steering

```
server-dev:      cd server && pnpm wrangler dev --port 8787
server-deploy:   $(MAKE) web-build && cd server && pnpm wrangler deploy
```

`make setup` also runs `cd server && pnpm install`. `tech.md` gets a `server` stack row, the two commands, the test command, and a "How the pieces connect" bullet for the Worker. `structure.md` gets `server/`, `web/src/shared/net/` and `office/multiplayer/`.

## Security

- The server is public on the internet, unlike the backend. It holds no secrets in v1 and touches no agent data.
- The invite code is the only access check. 80 bits makes guessing impractical. Codes are never logged in full (first 4 characters only).
- All input is validated and clamped on the server. The client validates again before drawing (a name is drawn as text, never HTML).
- Looks are plain avatar ids, never URLs.

## Testing

| Layer | Tool | Covers |
| --- | --- | --- |
| `shared/net` | vitest (web) | guards, clamps, code make and parse, version |
| `interp.ts` | vitest + fast-check | ordering, hold, snap, yaw wrap, clock offset |
| `limits.ts` | vitest (server) | buckets, size counts |
| `OfficeRoom` | `@cloudflare/vitest-plugin` | created flag, join, snapshot, cap 16, resume, leave, batch per tick, size close, ghost alarm (the rate close is tested in `limits.ts`) |
| Routes | `@cloudflare/vitest-plugin` | origin check, `/join` redirect, `POST /api/offices` |

No test needs an account or network.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Server folder: `@cloudflare/vitest-pool-workers`, binding `OFFICE` and `server/src/codes.ts` -> `@cloudflare/vitest-plugin`, bindings `Office` and `CreateLimit`, `server/src/createLimit.ts`, and codes made in the shared module. `server/package.json`, `server/wrangler.jsonc`, `server/src/index.ts`
- Client files: `connection.ts` and `presenceStore.ts` -> one `multiplayer/session.ts` (socket and presence store); the player reader is `PresenceSender` in `RemotePeople.tsx`. `web/src/office/multiplayer/session.ts`, `web/src/office/multiplayer/RemotePeople.tsx`
- `error` codes: five -> also `bad-hello` and `replaced`. `web/src/shared/net/protocol.ts`
- `PeerState.anim`: `idle, walk, run, jump, fall, sit` -> `PEER_ANIMS` (`idle, walk, run, sit, wave, talk`), plus `spd` and `air`. `web/src/shared/net/protocol.ts`
- Looks: checked against catalog ids -> `{ avatar }`, a plain-id pattern, mapped through `avatarById` on the client. `web/src/shared/net/validate.ts`, `web/src/office/multiplayer/RemotePeople.tsx`
- Clamps: island bounds and the building's top level -> ±1000 m (`WORLD_LIMIT`) and level 0 to 99. `web/src/shared/net/validate.ts`
- `parseCode`: code or `/join/` link -> also `?join=` links, and `O`, `I`, `L` folded. `web/src/shared/net/codes.ts`
- Create limit: "rate-limit binding or a counter, check in task 1" -> `CreateLimit` Durable Object, 20 an hour per IP. `server/src/createLimit.ts`
- Hello timeout: closes at 5 s -> closed by the 5 s alarm once past 5 s. `server/src/officeRoom.ts`
- Config: `web/.env.development` / `.env.production` -> `?server=`, own origin, `VITE_POLLY_SERVER_URL`, then defaults in `config.ts`. `web/src/office/multiplayer/config.ts`
- Status values: `refused(reason)` -> `idle, creating, connecting, live, reconnecting, refused` with the reason in `error`. `web/src/office/multiplayer/session.ts`
- Sending: `locomotionFor`, thresholds on anim and space -> `playerMotion`, thresholds also on air and moving or standing, and a 2 s resend while moving. `web/src/office/multiplayer/localState.ts`
- Space: from `towerVisit` -> `spaceFor` from `interiorSession` and `interiorStore`, a tower by plot id. `web/src/office/multiplayer/space.ts`
- Interpolation: 100 ms delay, 250 ms hold -> 120 ms (`INTERP_DELAY_MS`), hold still at the newest state. `web/src/office/multiplayer/interp.ts`
- Fade in and out over 300 ms -> not built: appear and disappear at once, hide 5 s into a reconnect. `web/src/office/multiplayer/RemotePeople.tsx`
- Map dots: a `peer` dot kind in `mapModel.ts` and a floor stack -> `PeerMarker`s from `collectPeers`, drawn by `OtherMarker` (`.map-peer`) on the island or the HQ floor plan. `web/src/office/map/mapSources.ts`, `web/src/office/map/MapTab.tsx`, `web/src/office/map/IslandMap.tsx`
- Tablet spot: "People tab or Settings, picked in task 1" -> `TogetherSection` in the Settings tab, with `JoinPrompt` and `PresenceChip` in `OfficeScene.tsx`. `web/src/office/hub/SettingsTab.tsx`, `web/src/office/OfficeScene.tsx`
- Room tests: pool-workers, size and rate closes -> `@cloudflare/vitest-plugin`, size close in the room tests, rate close in the pure `limits.ts` tests. `server/test/officeRoom.test.ts`, `server/test/limits.test.ts`
