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
  package.json          its own pnpm project: partyserver, wrangler, vitest, @cloudflare/vitest-pool-workers
  wrangler.jsonc        DO binding OFFICE, sqlite migration, assets from ../web/dist
  tsconfig.json         path alias @polly/net -> ../web/src/shared/net
  vitest.config.ts      pool-workers config
  src/
    index.ts            fetch handler: /api/offices, /join/<code>, /parties/*, assets
    officeRoom.ts       OfficeRoom (PartyServer Server)
    origin.ts           allowed origins
    codes.ts            invite code make and parse
    limits.ts           size and rate limits (pure)
  test/
    officeRoom.test.ts  pool-workers tests
web/src/shared/net/     THE shared module (pure TS): imported by web and server
  protocol.ts           message types, version
  validate.ts           guards and clamps
  codes.ts              code alphabet and format (used by both sides)
  index.ts
web/src/office/multiplayer/
  connection.ts         partysocket wrapper, reconnect, resume
  presenceStore.ts      peers by id, self id, status
  localState.ts         reads the player, decides when to send (10 Hz cap, on change)
  space.ts              current space id
  interp.ts             interpolation buffer (pure)
  RemotePeople.tsx      draws peers in my space
  InvitePane.tsx        Invite people, join by code, leave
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
| server -> client | `error` | `code`: `full`, `no-office`, `bad-version`, `too-big`, `too-fast` |

```ts
type Space =
  | { k: "island" }
  | { k: "building"; id: string; level: number };   // HQ is id "hq"; level 0 is the lobby

type PeerState = {
  p: [number, number, number];   // world position, metres, rounded to 1 cm
  yaw: number;                   // radians, rounded to 0.01
  anim: "idle" | "walk" | "run" | "jump" | "fall" | "sit";   // from locomotionFor
  sp: Space;
  seq: number;                   // client counter, for order
};

type Peer = { id: string; name: string; look: Look; s: PeerState | null };
```

`Look` is the existing appearance type from `characters/appearance.ts`, sent as its id fields only (no URLs). The validator checks each field against the catalog ids, so a guest cannot point the client at an arbitrary model URL.

A `state` message is about 120 bytes. The size limit is 2 KB (a `hello` with a look fits in well under 1 KB).

`validate.ts` has one guard per message. It returns a clamped copy or `null`. Clamps: name trimmed to 24 characters with control characters removed; positions within the island bounds; yaw wrapped; `level` within 0 to the building's top.

## Invite codes (`shared/net/codes.ts`, `server/src/codes.ts`)

- 16 characters from a 32-letter alphabet without look-alikes (Crockford base32), so 80 bits. Shown as `XXXX-XXXX-XXXX-XXXX`.
- Made on the server with `crypto.getRandomValues`.
- `parseCode` accepts a bare code, with or without dashes and any case, or a full `/join/<code>` link.

## Server

### Routes (`server/src/index.ts`)

| Route | What it does |
| --- | --- |
| `POST /api/offices` | Make a code, tell that object to mark itself created, return `{ code, link }`. |
| `GET /join/<code>` | `302` to `/office.html?join=<code>`. The page is built with `base: "./"`, so serving it at `/join/<code>` would break its relative asset paths. |
| `/parties/office/<code>` | WebSocket upgrade, through `routePartykitRequest`. |
| anything else | Static assets from `web/dist`. |

Every route checks `Origin` against `polly://app`, the Worker's own origin, and `http://localhost:*` in dev (`origin.ts`). The CORS preflight answers only those. The Origin check stops other web pages from using the server from a visitor's browser. It is not access control. The code is the access control.

`POST /api/offices` is the one route that makes state. It is limited per IP (Workers Rate Limiting binding if the free plan has it; otherwise a small counter in a separate object). Check in task 1.

### OfficeRoom (`server/src/officeRoom.ts`)

A PartyServer `Server` with hibernation on.

- **Created flag.** Storage holds `created: true`, set only by `POST /api/offices`. `onConnect` with no flag sends `error no-office` and closes. A join never makes an office.
- **Join.** The first message must be `hello`, within 5 s, or the socket closes. On a valid `hello`: refuse with `full` if 16 people are already in; otherwise give an id and a resume token, keep `{ id, name, look, s, resume }` with `connection.setState` (it survives hibernation), send `welcome` with every peer, and send `joined` to the rest.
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

`import.meta.env.VITE_POLLY_SERVER_URL`. `web/.env.development` sets `http://localhost:8787`; `web/.env.production` sets the workers.dev URL. These hold no secrets. They are distinct from the ignored `.env`. When served from workers.dev, the page uses its own origin instead, so a deployed guest never depends on the build-time URL.

### Connection (`multiplayer/connection.ts`)

A `PartySocket` to `office/<code>`. It reconnects with backoff on its own. On each open it sends `hello` with the stored `resume` token (kept in `sessionStorage` per code). It parses messages with the shared guards and passes them to `presenceStore`. Status: `idle`, `connecting`, `live`, `reconnecting`, `refused(reason)`.

### Sending (`multiplayer/localState.ts`)

A small `useFrame` reader copies `playerPose`, yaw, `locomotionFor` and the space. It sends a `state` only when something changed past a threshold (2 cm, 0.02 rad, anim or space), and at most every 100 ms. A standing player sends nothing.

### Space (`multiplayer/space.ts`)

From `interiorStore` (`active`, `level`) and `towerVisit` (which building). Outside is `island`. Inside the HQ is `{ building: "hq", level }`. A department tower uses its own id.

### Interpolation (`multiplayer/interp.ts`, pure)

- Each peer keeps the last few states with their server time.
- Render time is `serverNow - 100 ms`, where `serverNow` is local time plus an offset estimated from `welcome` and `batch` `serverTime` (smoothed, never jumps back).
- Position: linear between the two states around render time. Yaw: shortest-arc lerp. Anim: the state at or before render time.
- Past the newest state: hold for up to 250 ms (no guessing ahead), then hold still.
- Snap, not slide, when the space changes or the jump is over 3 m.

### Drawing (`multiplayer/RemotePeople.tsx`)

- Mounted inside the office scene, outside the hub. For each peer whose space equals mine, render the existing `Character` with the peer's look and pose from `interp.ts`.
- Name tags go through the existing `LabelLayer.tsx`, styled as a person tag (different from agent tags), with brand tokens from `brand.ts` and `base.css`.
- Peers join the same detail-tier budget as agents (`detailTier.ts`), so 15 peers do not add a new full-detail class of character.
- No new materials or colors are hard-coded. Both themes are tested.
- A peer fades in on join and fades out on leave over 300 ms.

### Map dots

`map/mapSources.ts` gets `collectPeers` from `presenceStore`. `mapModel.ts` adds a `peer` dot kind: a hollow ring with the person's initial, so it differs from agent dots and the player arrow by shape, not only by color. Peers in other spaces show on their floor in the floor stack.

### Tablet (`multiplayer/InvitePane.tsx`)

- Solo: "Invite people" and "Join with a code".
- Invite: calls `POST /api/offices`, joins it, shows the link and the code, each with a copy button.
- Join: a field that accepts a code or a link (`parseCode`), plus the name field. The name and look default from the last use.
- In an office: the code, the people list with names, and "Leave".
- Errors show plain text: full, no such office, server not reachable, please update.
- In a browser opened with `?join=<code>`: the name prompt shows at once, then it joins.

Placement (People tab or Settings) is picked in task 1. It is added with `registerHubSlot` or inside an existing tab, not by restructuring `Hub.tsx`.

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
- Looks are catalog ids, never URLs.

## Testing

| Layer | Tool | Covers |
| --- | --- | --- |
| `shared/net` | vitest (web) | guards, clamps, code make and parse, version |
| `interp.ts` | vitest + fast-check | ordering, hold, snap, yaw wrap, clock offset |
| `limits.ts` | vitest (server) | buckets, size counts |
| `OfficeRoom` | `@cloudflare/vitest-pool-workers` | created flag, join, snapshot, cap 16, resume, leave, batch per tick, size and rate closes, ghost alarm |
| Routes | pool-workers | origin check, `/join` redirect, `POST /api/offices` |

No test needs an account or network.
