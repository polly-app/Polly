# Moving the multiplayer server from Cloudflare to AWS, serverless

Polly's only Cloudflare piece is the Worker in `server/` (`wrangler.jsonc`), live at
`polly.pollyos.workers.dev`. This plan replaces all of it with serverless AWS services, so there
is no server to run and nothing is billed while nobody uses it. LiveKit (voice) is LiveKit Cloud,
not Cloudflare, and stays.

## What the Worker does today

| Piece | Cloudflare | Files |
|---|---|---|
| Web office for browser guests and phone pads (1.1 GB, mostly models) | Static assets from `web/dist` | `wrangler.jsonc` |
| `POST /api/offices` | Worker, with a per-IP `CreateLimit` Durable Object (20 an hour) | `index.ts`, `createLimit.ts` |
| `/join/<code>`, `/pad/<code>`, `/pad/solo/<code>` | Worker: shape check, then 302 | `index.ts` |
| `POST /livekit/token` | Worker; redeems a single-use ticket held in the office's memory | `voice.ts` |
| `/api/agents`, `/a/<id>` | Worker + one `SharedAgent` Durable Object per link (package up to 1 MB in 100 KB chunks) | `sharedAgents.ts` |
| Office rooms over WebSocket | `OfficeRoom` PartyServer Durable Object: presence batched every 100 ms, owner, new link, meeting, five game stations, phone pads, 5 s ghost alarm | `officeRoom.ts`, `meeting.ts`, `games.ts`, `limits.ts` |
| Solo pad relay over WebSocket | `PadRelay` Durable Object: a Mac page and its phones | `padRelay.ts` |

## Shape on AWS

```
browser / Mac app / phone
        │
        ▼
CloudFront (one distribution, free *.cloudfront.net certificate)
  ├─ default ─────────────────────────────► S3: web/dist
  ├─ /join/* /pad/* (CloudFront Function: shape check + 302, no Lambda)
  ├─ /api/* /a/* /livekit/* ──────────────► API Gateway HTTP API ──► Lambda "http"
  └─ /parties/* (WebSocket) ──────────────► API Gateway WebSocket API ──► Lambda "socket"
                                                                         │
     DynamoDB "polly" (one table) ◄──────────────────────────────────────┤
     S3 "polly-data": shared agents, big frames, draw strokes ◄──────────┤
     SQS "polly-wake" (delayed messages) ──► Lambda "wake" (timers) ─────┘
     Systems Manager Parameter Store: LiveKit keys (SecureString, free)
     CloudWatch Logs (7-day retention) · Budgets alerts
```

All of it is defined in AWS CDK (TypeScript, `infra/`) and deployed with one `cdk deploy` that also
uploads `web/dist` and invalidates CloudFront. `cdk destroy` removes it all. Every service used is
on the AWS credit list.

## The hard part: rooms without a long-lived object

A Durable Object is one live instance per office, holding state in memory, running timers and
handling one message at a time. On Lambda, each message is a separate invocation that may run at
the same time as others for the same office, and nothing stays in memory between messages. Each
behaviour the rooms rely on gets a replacement:

| Durable Object behaviour | Serverless replacement |
|---|---|
| State in memory, `ctx.storage` | DynamoDB items (layout below), read at the start of a message and written at the end |
| One message at a time | Room-level changes (join, owner, meeting, games, pads) write the room item with a `version` condition and retry on conflict (up to 5). Movement never touches the room item, only the sender's connection item, so it never conflicts |
| Presence `batch` every 100 ms (`TICK_MS`) | Each `state` is fanned out at once to the office's other connections as a one-entry `batch`. The client already interpolates; a stale state is dropped by its timestamp, so concurrent invocations arriving out of order do no harm |
| `getConnections()` | Query the office's connection items. Each Lambda caches the list for 1 s, and a `GoneException` from a send deletes that connection |
| `conn.send` | `ApiGatewayManagementApi.postToConnection` |
| Close with a code (`CLOSE.*`, pad 4010) | API Gateway can't send a close code, so the server sends `{t:"closing", code}`, then calls `deleteConnection`. Clients read the code from that message (`session.ts`, `padRelay.ts`, `pad.html`) |
| `setWebSocketAutoResponse(PING, PONG)` | A `ping` route that only updates the connection's `last` and answers `pong` |
| `ctx.storage.setAlarm` every 5 s while anyone is connected | A message on SQS `polly-wake` with a 5 s delay per office, sent while it has connections. The `wake` Lambda sweeps silent sockets (`SILENT_MS`), the hello timeout and the meeting's 60 s grace and floor timeout, then queues the next one |
| Game timers (`games.ts` `schedule`: draw phases, chess clocks, notices, corner dwell, off-floor wait) | A delayed SQS message (second precision, up to 15 min; longer waits re-queue) for the earliest deadline. The `wake` Lambda runs `tick(now)` under the version check, and a wake whose deadline was superseded does nothing |
| Hibernation | Not needed: nothing runs or bills between messages |
| Frames up to 256 KB (`HOST_FRAME_MAX`: meeting boards, notes) | API Gateway caps a frame at 32 KB and a message at 128 KB. A client with a bigger payload asks `POST /api/frames` for a presigned S3 PUT, uploads, and sends `{t:"frame-ref", key}`. The room reads it from S3, and big outgoing messages go out as a `frame-ref` the client fetches through CloudFront |
| `onBeforeConnect` code check, `originAllowed` | The `$connect` route: checks the path's kind and canonical code, the Origin and (for offices) that the office was created, and refuses with 403/404 |
| Per-socket limits (`limits.ts`) | The token bucket and big-frame counts live on the connection item (updated in the same write as `last`), plus API Gateway stage throttling as the outer cap |
| Voice tickets in memory (`Tickets`) | `TICKET#` items with a DynamoDB TTL, deleted when redeemed |
| Draw & guess strokes kept in memory for late joiners | Appended to an S3 object per round, sent to late joiners as a `frame-ref` |
| Meeting chat (last 200 lines in memory) | A capped list on the meeting item |

The rules, validation and protocol (`@polly/net`, `@polly/games`, most of `meeting.ts` and
`games.ts`) stay as they are. They already take `storage`, `sendTo`, `broadcast` and `people`
hooks, so only those hooks are new.

### Code layout

```
server/src/
  core/          room logic with no platform: OfficeRoom, PadRelay, meeting, games, limits, owner
  ports.ts       Store (get/put/delete, version-checked commit), Sender (send/close), Clock, Waker
  aws/           DynamoDB Store, API Gateway Sender, SQS Waker; Lambda handlers socket.ts, http.ts, wake.ts
  local/         in-memory Store, ws Sender, setTimeout Waker; dev.ts serves localhost:8787 the way
                 API Gateway would (same paths, same 32 KB cap, same closing message)
```

`pnpm -C server dev` runs `local/dev.ts`, and the vitest suites in `server/test/` run against it.
The `@cloudflare/vitest-plugin` goes, and so do `partyserver`, `wrangler`, `wrangler.jsonc` and
`env.d.ts`.

### DynamoDB layout (one table, on-demand, TTL on `exp`)

| pk | sk | Holds |
|---|---|---|
| `OFFICE#<code>` | `ROOM` | created, owner hash, moved, screen holder, client keys, new-link times, `version` |
| `OFFICE#<code>` | `CONN#<connId>` | the `ConnState` (joined, id, name, look, state, resume, last, limiter, pad fields) |
| `OFFICE#<code>` | `MEETING` / `GAME#<station>` / `BOARD#<id>` / `GAMES#BOARD` | what `meeting.ts` and `games.ts` store today, under the same names |
| `OFFICE#<code>` | `PAD#<token>`, `PADCODE#<secret>`, `TICKET#<t>` | pad tokens, pad codes (TTL 2 min), voice tickets (TTL) |
| `RELAY#<id>` | `ROOM`, `CONN#<connId>`, `PADCODE#…`, `PAD#…` | the solo pad relay, the same way |
| `CONNIDX#<connId>` | `CONN` | which office or relay a connection belongs to (for `$disconnect` and `ping`) |
| `LIMIT#<ip>` | `HOUR#<n>` | office creations this hour (atomic counter, TTL 2 h) |
| `AGENT#<id>` | `META` | key hash, created, updated. The package itself is `agents/<id>.json` in S3 |

## Other changes

- **Client addresses.**
  - `web/src/office/multiplayer/config.ts`: `DEPLOYED_SERVER` becomes the CloudFront address.
  - `session.ts`, `games/padRelay.ts` and `pad.html`: drop `partysocket`'s room routing for a
    plain reconnecting socket to `<server>/parties/<kind>/<code>`, and read close codes from
    `closing`.
  - `backend/src/polly_backend/sharing/host.py` (`DEFAULT_URL`), the example link in
    `sharing/service.py:249`, `AddFromLink.tsx` and `AgentPass.tsx`, and the tests that name the
    host (`sharing.test.ts`, `multiplayer.client.test.ts`, `net.protocol.test.ts`,
    `ShareLinkTests.swift`).
  - Invite and share links made before the move stop working.
- **WebSocket through CloudFront.** API Gateway WebSocket answers at its stage root, so a
  CloudFront Function on `/parties/*` moves the kind and code into the query string
  (`?kind=office&code=…`), which `$connect` reads. Check this first, in step 1 of the order of
  work. If it doesn't hold, clients connect to the API Gateway `wss://` address directly, and
  `config.ts` gets a separate socket address.
- **Client IP.** `CF-Connecting-IP` becomes the first address in `X-Forwarded-For`
  (CloudFront sets it).
- **Origin.** `origin.ts` reads the public address from `PUBLIC_ORIGIN`, since requests reach
  API Gateway under its own host.
- **Secrets.** `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` move from wrangler
  secrets to Parameter Store SecureStrings, read once per Lambda start.
- **Guards.**
  - Budgets alerts at $5 and $20 of actual spend.
  - API Gateway stage throttling: 200 requests a second, burst 400.
  - Lambda reserved concurrency of 50 per function, so a flood can't run up a bill.

## Cost

Billing is by use. Idle costs nothing beyond storage.

| | Idle month | Judges testing (a few people, a few sessions) |
|---|---|---|
| S3: 1.1 GB web office + agents | ~$0.03 | ~$0.03 |
| CloudFront: guests download models | $0 | $0 (always-free 1 TB, 10 M requests) |
| Lambda | $0 | $0 (always-free 1 M requests) |
| DynamoDB on-demand | $0 | a few cents |
| API Gateway WebSocket: $1 per million messages, $0.25 per million connection-minutes | $0 | a few cents (one person moving for an hour is about 20,000 messages with fan-out) |
| SQS, Parameter Store, CloudWatch Logs | $0 | $0 (free tiers) |
| **Month total** | **under $0.10** | **under $1** |

Before Dec 31 this comes out of the $100 credit. For Jan 1–30 it is billed, at well under $1 if
only judges use it.

## Order of work

1. **Prove the edges.**
   - A throwaway CDK stack with an API Gateway WebSocket behind CloudFront, using the path rewrite.
   - Echo, a 32 KB frame, a `closing` message and `deleteConnection`, from a browser and the Mac
     app's `polly://app` origin.
   - Decide the socket address from what works.
2. **Split the server.** Move the code into `core/` and `ports.ts`, add the in-memory adapters and
   `local/dev.ts`, and keep every server test passing against it, with the Worker still deployed.
3. **Rebuild the room behaviours** from the table above on the ports: version-checked commits,
   immediate fan-out, wake messages for alarms and game timers, `frame-ref` for big frames, and
   the `closing` message. Update the clients to match. Every test passes locally.
4. **Write the AWS adapters**: DynamoDB, API Gateway and SQS, plus the three Lambda handlers.
5. **Write the CDK stack** (`infra/`): the table, both buckets, the queue, both APIs, the
   functions, the distribution with its functions and behaviours, the parameters, the alarms and
   the budgets. Deploy it to a test stage.
6. **Check everything on the test stage.**
   - Multiplayer with several browsers and the Mac app.
   - New link, owner remove, meeting with the agent and screens, all four games, phone pads for a
     shared and a solo office, LiveKit voice, and share links from the backend.
7. **Cut over.** Switch the clients and backend to the new address and deploy for real.
8. **Remove Cloudflare.** Delete `wrangler.jsonc`, the Cloudflare packages and the Worker on
   Cloudflare.
