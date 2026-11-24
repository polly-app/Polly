---
inclusion: manual
---

# Cloudflare Worker (multiplayer server)

How Polly uses Cloudflare Workers and Durable Objects, what changed while building it, and the rules to keep. Written from the code in `server/`, the specs `multiplayer-presence`, `voice-and-boardroom` and `game-floor`, and Cloudflare's docs (checked 2026-11-18).

Docs: https://developers.cloudflare.com/ . Any page as markdown: add `index.md` to the page URL (for example `https://developers.cloudflare.com/durable-objects/platform/pricing/index.md`). Indexes for LLMs: `https://developers.cloudflare.com/durable-objects/llms.txt` and `https://developers.cloudflare.com/workers/llms.txt`. PartyServer: https://github.com/cloudflare/partykit/tree/main/packages/partyserver . Read the page before using an API you are unsure about.

## What is built

- `server/` is its own pnpm project. Worker name `polly`, `https://polly.pollyos.workers.dev`. `compatibility_date` 2026-11-01, no `nodejs_compat`.
- Pinned: `wrangler` 4.164.0, `partyserver` 0.5.10, `livekit-server-sdk` 2.20.0, `@cloudflare/workers-types` 5.20261117.1, `@cloudflare/vitest-plugin` ^1.8.4 with vitest 4. Web side: `partysocket` 1.3.0.
- Commands: `make server-dev` (port 8787), `make server-deploy`, `cd server && pnpm test`, `cd server && pnpm typecheck`.

| Durable Object | Binding (party) | One per | Kind | Storage |
| --- | --- | --- | --- | --- |
| `OfficeRoom` | `Office` (`office`) | invite code | PartyServer `Server`, hibernation on | `created`, `screen` holder, the table, the meeting, its boards (`board:<id>`, spec `meeting-agent`) |
| `GameRoom` | `Game` (`game`) | match | PartyServer `Server`, hibernation on | match setup, deleted at shutdown |
| `CreateLimit` | `CreateLimit` | client IP | plain `DurableObject` with an RPC method `take()` | creation times |

Migrations: `v1` `new_sqlite_classes: [OfficeRoom, CreateLimit]`, `v2` `[GameRoom]`. A new class gets a new tag with `new_sqlite_classes`. Never edit an old tag.

| Route | Job |
| --- | --- |
| `POST /api/offices` | New code, marks the room created, `{ code, link }`. 20 an hour per IP |
| `GET /join/<code>` | 302 to `/office.html?join=<code>` |
| `/parties/office/<code>` | Presence socket |
| `POST /livekit/token` | LiveKit token for a live ticket (see `#livekit-voice`) |
| `/parties/game/<match>?t=<token>` | Match socket |
| `GET /paddle/<code>`, `POST /api/paddle/redeem` | Phone paddle pairing |
| anything else | `web/dist` static assets |

PartyServer names the party by kebab-casing the binding name, so binding `Office` gives `/parties/office/<name>`. `onBeforeConnect` gets `lobby.className` to tell the two parties apart.

## Patterns to keep

1. **One object per unit of coordination.** Office, match, IP. Never a global singleton. One object handles roughly 500 to 1,000 simple requests a second.
2. **Hibernation first.** `static options = { hibernate: true }`. Per-socket data lives in `connection.setState` (under 2 KB; it comes back as a deep-readonly copy, so cast it as `stateOf` does). Anything that must survive hibernation goes to `ctx.storage`. In-memory fields are fine only when losing them is harmless: the dirty set, tickets, rate limiters.
3. **No timers when idle.** A pending `setTimeout` or `setInterval` stops hibernation and bills duration. The office sets its 100 ms flush timer only when something is dirty. The game's 60 Hz `setInterval` runs only while a match is live, and shutdown clears every timer.
4. **Free pings.** `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))` in `onStart`. The runtime answers without waking the object. The ghost alarm reads `ctx.getWebSocketAutoResponseTimestamp(conn)`.
5. **Alarms only while needed.** `ensureAlarm()` checks `getAlarm()` before setting. `onAlarm` re-arms only if a socket is still open.
6. **Batched, change-only traffic.** Clients send state at most every 100 ms and only past a change threshold. The server sends one `batch` per tick with only the changed states.
7. **Canonical names.** `onBeforeConnect` lets a name in only if `parseCode(name) === name`, so two spellings never make two offices. `onBeforeRequest` answers 404, so outside HTTP never reaches `onRequest`.
8. **Joining never creates.** Only `POST /api/offices` sets `created`. A socket to an unknown code gets `no-office` and closes.
9. **Internal calls.** `getServerByName(env.X, name)`, then either `.fetch()` to `/parties/<party>/<name>/...` (create, `/internal/start`, `/internal/ended`, `/internal/redeem`) or an RPC method (`redeemTicket`). Internal paths are reachable only from inside the Worker.
10. **Resume, not duplicates.** A `hello` with a known resume token takes over the id and closes the old socket with no `left`. A returning player gets their match ticket again.
11. **Validate everything with shared pure code.** `web/src/shared/net/` (`@polly/net`) and `shared/net/games/` (`@polly/games`): guards that return a clamped copy or `null`, no DOM or Workers types, `lib: ES2022`. Aliases live in both `server/tsconfig.json` `paths` and `server/vitest.config.ts` `resolve.alias`. Plus per-socket size and token-bucket limits with close codes.
12. **Origin check is not auth.** `origin.ts` allows `polly://app`, the Worker's own origin and localhost. The 80-bit code is the access check. Log only `codeHint(code)` (first 4 characters).
13. **Static assets.** `assets.directory: ../web/dist`, `html_handling: "none"`, and `run_worker_first` for `/api/*`, `/join/*`, `/parties/*`, `/livekit/*`, `/paddle/*`. Add any new Worker route prefix there.
14. **Secrets.** Optional fields on `Cloudflare.Env` in `src/env.d.ts`. A route answers 503 (`no-voice`) when its secret is missing, so the Worker still runs without them.
15. **Server owns the outcome.** Clients claim (a hit), the server checks and decides (a point). Simulation code shared by both sides uses only `+ - * /` and `Math.sqrt`: JavaScriptCore (WKWebView) and V8 do not round `sin`, `cos`, `atan2`, `hypot` the same.

## What we tried and what changed

| First plan | What happened | Now |
| --- | --- | --- |
| `@cloudflare/vitest-pool-workers` | Deprecated and renamed | `@cloudflare/vitest-plugin`, `cloudflareTest({ wrangler, miniflare })` |
| Default asset HTML handling | `/office.html` answered 307 to `/office`, dropping the page name from redirects | `html_handling: "none"` |
| Serve the page at `/join/<code>` | `base: "./"` makes asset paths relative, so they break | 302 to `/office.html?join=` (same for `/paddle/`) |
| Workers Rate Limiting binding for creates | Not something to rely on in the free plan | `CreateLimit` object per IP |
| `web/.env.development` and `.env.production` for the server URL | Root `.gitignore` ignores `.env.*` | Defaults in `office/multiplayer/config.ts`; override with `?server=` or `VITE_POLLY_SERVER_URL` in `web/.env.local` |
| A pnpm workspace package for shared code | More change than needed | tsconfig path alias; revisit if a third consumer appears |
| 100 ms interpolation delay | Too tight with one batch per 100 ms | 120 ms; the server stamps each batch at send time |
| 300 ms fade for peers | Shared character materials would need per-instance copies | Appear and disappear at once |
| Table messages inside `protocol.ts` | Would change the presence protocol | Own file `shared/net/table.ts`, parsed before presence messages |
| A reload during a match | Lost the match | Resume token re-sends the `match` ticket |
| LiveKit tickets kept forever | A hibernated room forgets them | Accepted. The client retries with backoff (1 s doubling to 15 s) |

## Free plan budget (docs, 2026-11-18)

| Item | Free limit | Notes |
| --- | --- | --- |
| Durable Object requests | 100,000 a day | Incoming WebSocket messages count 20 to 1. Outgoing messages and protocol pings are free. Each RPC call and each alarm counts as one |
| Duration | 13,000 GB-s a day | 128 MB billed per active object. Not billed while hibernatable. Auto-responses add none |
| SQLite rows | 5 M reads, 100,000 writes a day | `get` / `put` / `delete` count as rows. Each `setAlarm` is one write |
| Storage | 5 GB total | |
| Over a limit | Operations fail with an error | Resets at 00:00 UTC |

Our numbers: 16 people walking at 10 Hz is about 28,800 requests an hour. A meeting (`server/src/meeting.ts`) adds one row write per change (start, invite, someone entering or leaving the hall, host, end) and change-only `meeting` broadcasts (outgoing, free); its 60 s empty grace rides the existing ghost alarm and the next connect, so it adds no alarm, timer or request while idle. The meeting's screens (spec `meeting-screens`) live in the same stored meeting: a claim, release, clear, move or setting is one row write and one broadcast, and a share ending because its holder left rides the presence update that saw it. The meeting agent (spec `meeting-agent`) adds no loop or alarm: its chat (the last 200 lines) is kept in memory only and resent to joiners (lost on hibernation; the host's backend keeps the record), a board is one row write of at most about 256 KB while it is on a screen or under a share (deleted when it leaves or the meeting ends), state words are a row write and a small broadcast each, and asks go to the host alone. Paced per person: an ask per 3 s, a chat line per second, a board per screen per second. Only the meeting's host may send frames over 2 KB (up to `HOST_FRAME_MAX`, 256 KB). A 10-minute match is about 1,900 requests and 77 GB-s. The office ghost alarm (every 5 s) is 720 alarm requests and 720 row writes an hour per occupied office, so it is the biggest write cost. Any new loop or alarm needs a line in this table.

## Best practices from the docs, for next time

- Prefer RPC methods over `fetch()` for new internal calls, and always `await` them.
- Make alarm handlers safe to run twice. Alarms can fire more than once.
- A deploy, a runtime update or an eviction closes every WebSocket. No shutdown hook runs. Write state as you go, and keep clients reconnecting (`partysocket` plus the resume token do this today).
- Use `blockConcurrencyWhile()` only for start-up work, never around network calls.
- Locally, use `.dev.vars` or `.env`, not both. If `.dev.vars` exists, `.env` is ignored.
- `wrangler secret put` deploys a new version at once.
- Not done yet, worth adding: `secrets.required` in `wrangler.jsonc` makes `wrangler deploy` fail when the LiveKit secrets are missing.

## Testing

- Tests run inside workerd. No account, no network. Helpers come from `cloudflare:test`: `SELF`, `env`, `runInDurableObject`, `runDurableObjectAlarm`.
- Fake secrets go in `miniflare.bindings` in `vitest.config.ts`.
- `server/test/sock.ts` is a small socket client for any `{ t }` protocol: `next`, `collect`, `closed`.
- A test-only `speed` on the internal match start runs a bot match to 11 in about 8 s. Clients cannot reach that route.
- By hand: `wrangler dev` plus the Vite dev server, two browser tabs, and Node bots over the real sockets.

## Not verified yet

- The deployed Worker end to end. A phone needs HTTPS: deploy, or a `cloudflared` quick tunnel to `wrangler dev`.
- WKWebView: ATS for `ws://localhost:8787` and the `Origin` the app sends from `polly://app` (multiplayer task 8.2).
- 15 peers on the perf benchmark, and two machines at about 50 ms ping.

## Do not

- Do not add a key-value-backed class, a paid binding, or anything outside the free Workers plan.
- Do not use the standard WebSocket `accept()` API in an object. Use PartyServer with hibernation.
- Do not leave timers running when nothing is happening.
- Do not send agent data or anything from the local backend to the Worker. Presence only.
- Do not put secrets in `vars`, in `wrangler.jsonc`, in `web/` or in the repo. `server/.dev.vars` is git-ignored; `server/.dev.vars.example` lists the names.
- Do not import DOM, Three.js or Workers types into `web/src/shared/net/`.
- Do not log full invite codes.

## Useful pages

`durable-objects/best-practices/rules-of-durable-objects` · `durable-objects/best-practices/websockets` · `durable-objects/concepts/durable-object-lifecycle` · `durable-objects/platform/pricing` · `durable-objects/platform/limits` · `durable-objects/api/alarms` · `workers/configuration/secrets` · `workers/static-assets` · `workers/testing/vitest-integration` · `workers/wrangler/configuration`. All at `https://developers.cloudflare.com/<path>/index.md`.
