# Design: Move the multiplayer server to AWS

## Overview

```
browser / Mac app / phone
        │
        ▼
CloudFront (one distribution, *.cloudfront.net)
  ├─ default ─────────────────────────────► S3 "polly-web": web/dist
  ├─ /join/* /pad/* ── CloudFront Function: shape check + 302
  ├─ /api/* /a/* /livekit/* ──────────────► API Gateway HTTP API ──► Lambda "http"
  ├─ /frames/* ───────────────────────────► S3 "polly-data" (frames/ only, read)
  └─ /parties/* ── CF Function: path → query ► API Gateway WebSocket ──► Lambda "socket"
                                                                         │
     DynamoDB "polly" (one table, on-demand, TTL on exp) ◄───────────────┤
     S3 "polly-data": agents/, frames/, strokes/ ◄───────────────────────┤
     SQS "polly-wake" (delay queue) ──► Lambda "wake" ───────────────────┘
     Parameter Store: /polly/<stage>/livekit/* (SecureString)
     CloudWatch Logs (7 days) · Budgets ($5, $20)
```

The room logic moves off the Durable Object API onto four ports. AWS and local adapters plug into the same logic, so the tests keep running with no account.

## Today and after

| Part | Today | After |
| --- | --- | --- |
| Static office | Worker assets from `web/dist` | S3 + CloudFront |
| `/join/`, `/pad/` | Worker 302 | CloudFront Function 302 |
| `POST /api/offices` | Worker + `CreateLimit` DO | `http` Lambda + DynamoDB counter |
| `/livekit/token` | Worker + `redeemTicket` RPC | `http` Lambda + `TICKET#` item |
| Shared agents | `SharedAgent` DO, 100 KB chunks | S3 object + `AGENT#` item |
| Office rooms | `OfficeRoom` PartyServer DO | `socket` + `wake` Lambdas on DynamoDB |
| Solo pad relay | `PadRelay` DO | same Lambdas, `RELAY#` items |
| Ping | `setWebSocketAutoResponse` | `ping` route |
| Ghost alarm, game timers | `ctx.storage.setAlarm` | SQS delayed message |
| Close code | WebSocket close code | `closing` message, then `deleteConnection` |
| Big frames | up to 256 KB on the socket | presigned S3 PUT + `frame-ref` |
| Secrets | wrangler secrets | Parameter Store |
| Client socket | `partysocket` room routing | a plain reconnecting socket to `<server>/parties/<kind>/<code>` |
| Tests | `@cloudflare/vitest-plugin` in workerd | vitest on Node against `local/` |

## Code layout

```
server/src/
  core/          room logic with no platform: officeRoom.ts, padRelay.ts, meeting.ts, games.ts,
                 limits.ts, owner.ts, voice.ts (mint only), sharedAgents.ts, origin.ts
  ports.ts       Store, Sender, Clock, Waker
  aws/           store.ts (DynamoDB), sender.ts (API Gateway), waker.ts (SQS), blobs.ts (S3),
                 secrets.ts; handlers socket.ts, http.ts, wake.ts
  local/         memory store, ws sender, setTimeout waker, file blobs; dev.ts on localhost:8787
infra/
  bin/polly.ts   app, stage from context (-c stage=test)
  lib/stack.ts   the stack
  functions/     the CloudFront Functions (join-pad.js, parties.js), tested with vitest
```

`index.ts` becomes `core/http.ts`: one router both `aws/http.ts` and `local/dev.ts` call.

### Ports

```ts
interface Store {
  get<T>(pk: string, sk: string): Promise<T | null>;
  query<T>(pk: string, skPrefix: string): Promise<T[]>;
  put(pk: string, sk: string, value: object, ttlSec?: number): Promise<void>;
  delete(pk: string, sk: string): Promise<void>;
  takeOnce(pk: string, sk: string): Promise<object | null>; // conditional delete
  add(pk: string, sk: string, field: string, by: number, ttlSec?: number): Promise<number>;
  commit(pk: string, room: RoomItem, write: (r: RoomItem) => Extra[] | null): Promise<CommitResult>;
}
interface Sender {
  send(connId: string, msg: object): Promise<"ok" | "gone">;
  close(connId: string, code: number): Promise<void>; // sends closing, then deletes
}
interface Clock { now(): number }
interface Waker { at(room: string, when: number, kind: "sweep" | "game"): Promise<void> }
interface Blobs { put(key: string, body: string): Promise<void>; get(key: string): Promise<string | null>;
  signPut(key: string, maxBytes: number): Promise<string>; publicUrl(key: string): string }
```

`commit` reads the room item, runs `write`, and writes it with `ConditionExpression: version = :v` (a `TransactWriteItems` when extra items change with it, such as `MEETING` or `GAME#<n>`). On `ConditionalCheckFailed` it re-reads and runs `write` again, up to 5 times. `write` must be pure: it returns the new items and the messages to send, and sends nothing itself. Messages go out only after the write lands.

The existing hooks in `meeting.ts` and `games.ts` (`storage`, `sendTo`, `broadcast`, `people`) are kept. Their `storage` reads from what `commit` loaded, and their sends are collected and flushed after the commit.

## DynamoDB layout

One table `polly-<stage>`, on-demand, `pk` and `sk` strings, TTL on `exp` (epoch seconds).

| pk | sk | Holds |
| --- | --- | --- |
| `OFFICE#<code>` | `ROOM` | created, owner hash, moved, screen holder, client keys, new-link times, `wakeAt`, `version` |
| `OFFICE#<code>` | `CONN#<connId>` | `ConnState` (joined, id, name, look, state, resume, last, limiter, pad fields) |
| `OFFICE#<code>` | `MEETING`, `GAME#<station>`, `BOARD#<id>`, `GAMES#BOARD` | what `meeting.ts` and `games.ts` store today, same names |
| `OFFICE#<code>` | `PAD#<token>`, `PADCODE#<secret>` (TTL 2 min), `TICKET#<t>` (TTL 60 s) | pads and voice tickets |
| `RELAY#<id>` | `ROOM`, `CONN#…`, `PADCODE#…`, `PAD#…` | the solo pad relay |
| `CONNIDX#<connId>` | `CONN` | which room a socket is in (for `$disconnect`, `ping`, `GoneException`) |
| `LIMIT#<ip>` | `HOUR#<n>` | creations this hour (atomic `ADD`, TTL 2 h) |
| `AGENT#<id>` | `META` | key hash, created, updated |

A DynamoDB item is at most 400 KB. Boards over 200 KB already fit; meeting chat is capped at 200 lines on the `MEETING` item. A board that would push an item past 350 KB goes to S3 (`boards/<code>/<id>`) with a pointer on the item.

## Socket flow

| Route | Job |
| --- | --- |
| `$connect` | Read `kind`, `code` from the query; canonical check; Origin check; office must be created; write `CONN#` and `CONNIDX#`. Refuse 403/404 |
| `$disconnect` | Look up `CONNIDX#`, run the room's leave in a `commit`, delete both items |
| `ping` | Update `last`, answer `pong` |
| `$default` | Parse with `@polly/net`, check limits on the connection item, run the room's handler |

**Presence.** `state` passes the clamp and the change threshold, updates the sender's `CONN#` item (state, last, limiter in one `UpdateItem`), then sends `{ t: "batch", at, states: [one] }` to the other connections. Out-of-order arrival is fine: `interp.ts` drops a state older than the one it holds (a small change in `interp.ts` if it does not already).

**Interpolation.** Today one batch every 100 ms and a 120 ms delay. With immediate sends the delay stays 120 ms; clients still send at most every 100 ms.

**Fan-out cost.** N people moving at 10 Hz sends about 10 × N × (N − 1) messages a second. 16 people is 2,400 a second, about $8.60 an hour of WebSocket messages. That is fine for testing (a few people) and is why the stage throttle and the Budgets alerts exist. A shared 100 ms batch is the later fix if real use needs it (open point 2).

**Close.** `Sender.close` sends `{ t: "closing", code }`, then `deleteConnection`. Clients treat a `closing` as the close code and stop reconnecting where they stop today (`CLOSE.*`, pad 4010).

**Sockets through CloudFront.** API Gateway WebSocket answers at the stage root. A CloudFront Function on `/parties/*` turns `/parties/<kind>/<code>` into `/?kind=<kind>&code=<code>` and keeps the rest of the query (`?t=`). Origin request policy forwards `Origin`, `Sec-WebSocket-*` and the query string. Task 1 proves this; if it fails, the fallback in requirement 2.4 applies.

## Wakes

- **Sweep.** When a room gains its first connection, or the wake finds connections left, `Waker.at(room, now + 5 s, "sweep")` sends an SQS message with `DelaySeconds: 5`, and the room item records `wakeAt`. A second connect sees `wakeAt` in the future and queues nothing.
- **Game.** After a commit that changes game deadlines, the earliest one is queued with its time in the body. Delays over 900 s re-queue at 900 s.
- **Run.** The `wake` Lambda reads the room. A sweep whose `wakeAt` does not match the message does nothing. A game wake runs `tick(now)` inside a `commit`; a deadline already passed or moved does nothing. Every step checks real state, so running twice is harmless.
- SQS delay is whole seconds. Today's timers that need under 1 s precision: none found in `games.ts`; task 3 confirms.

## Big frames

1. The host asks `POST /api/frames { code, size }` with its resume token. The Lambda checks the host and size (at most `HOST_FRAME_MAX`) and returns a presigned PUT for `frames/<code>/<uuid>` (content length fixed).
2. The client uploads, then sends `{ t: "frame-ref", key }`.
3. The room reads the object from S3 and handles it as the full message.
4. Outgoing messages over 32 KB are written to `frames/` and sent as `{ t: "frame-ref", url }`; the client fetches `url` through CloudFront `/frames/*` and handles it as the message.
5. S3 lifecycle deletes `frames/` and `strokes/` after 1 day.

The `frame-ref` messages go in `web/src/shared/net/` with their guards, so both sides share them.

## HTTP routes (`http` Lambda)

| Route | Job |
| --- | --- |
| `POST /api/offices` | `add` on `LIMIT#<ip>`/`HOUR#<n>`; over 20 answers 429; else new code, `ROOM` item with `created` |
| `POST /livekit/token` | `takeOnce` on `TICKET#`; check the connection item still exists; mint with the key and secret passed in; 503 `no-voice` with no keys |
| `POST /api/frames` | Presigned PUT (above) |
| `/api/agents`, `/a/<id>` | As `sharedAgents.ts` today, on `AGENT#` + S3 |
| `POST /api/paddle/redeem` and other pad routes | As today, on `PAD#` / `PADCODE#` items |

The client IP is the first entry of `X-Forwarded-For`.

## CDK stack

| Resource | Settings |
| --- | --- |
| `polly-web` bucket | private, OAC, `BucketDeployment` from `web/dist`, invalidation `/*` |
| `polly-data` bucket | private, lifecycle 1 day on `frames/`, `strokes/` |
| Table | on-demand, TTL `exp`, point-in-time recovery off |
| Queue `polly-wake` | standard, visibility 30 s, DLQ after 3 tries |
| HTTP API | stage throttle 200/s, burst 400 |
| WebSocket API | routes `$connect`, `$disconnect`, `ping`, `$default`; throttle 200/s, burst 400 |
| Lambdas | Node 24, arm64, 256 MB, reserved concurrency 50, bundled with esbuild, log retention 7 days |
| Parameters | `/polly/<stage>/livekit/{url,key,secret}`, made by hand (`aws ssm put-parameter`), read by name |
| Distribution | behaviours above; caching off for APIs and sockets; long cache for `models-opt/` |
| Budgets | $5 and $20 actual, email to the owner |
| Env | `PUBLIC_ORIGIN` = the distribution's address, `TABLE`, `DATA_BUCKET`, `WAKE_QUEUE`, `STAGE` |

IAM is least privilege: each Lambda gets only its table, bucket prefix, queue and `execute-api:ManageConnections` on its own API.

## Client changes

| File | Change |
| --- | --- |
| `web/src/office/multiplayer/config.ts` | `DEPLOYED_SERVER` = the CloudFront address (and a socket address if the fallback applies) |
| `web/src/office/multiplayer/session.ts`, `web/src/office/games/padRelay.ts`, `web/src/pad/socket.ts` | `partysocket`'s `ReconnectingWebSocket` (or a small own one) to `<server>/parties/<kind>/<code>`; read `closing`; handle `frame-ref` |
| `web/src/office/multiplayer/interp.ts` | Drop a state older than the held one, if not already |
| meeting host senders (boards, notes) | Over 32 KB, upload and send `frame-ref` |
| `backend/src/polly_backend/sharing/host.py`, `sharing/service.py` | New `DEFAULT_URL`, new example link |
| `web/src/office/sharing/AddFromLink.tsx`, `AgentPass.tsx` | New host |
| Tests naming the host | `sharing.test.ts`, `multiplayer.client.test.ts`, `net.protocol.test.ts`, `backend/tests/test_sharing.py`, `apps/macos/PollyTests/ShareLinkTests.swift` |

## Cost

| | Idle month | Light testing |
| --- | --- | --- |
| S3 (1.1 GB office + data) | ~$0.03 | ~$0.03 |
| CloudFront | $0 (free 1 TB, 10 M requests) | $0 |
| Lambda | $0 (free 1 M requests) | $0 |
| DynamoDB on-demand | $0 | a few cents |
| API Gateway WebSocket ($1 per M messages, $0.25 per M connection-minutes) | $0 | a few cents |
| SQS, Parameter Store, Logs | $0 | $0 |
| **Total** | **under $0.10** | **under $1** |

The 5 s sweep is about 720 SQS messages and 720 Lambda runs an hour per occupied room: free tier.

## Testing

- `server/test/` suites run against `local/` on Node vitest. `sock.ts` points at `local/dev.ts`.
- New tests: version conflicts (two handlers on one room, retries, the 5-fail error); a wake run twice; a stale wake; `closing` before close; `frame-ref` both ways; the 32 KB cap in `local/dev.ts`; the IP counter; ticket single use.
- CloudFront Functions: unit tests on the handler with sample events.
- `aws/` adapters: a thin contract test that runs the same `Store` cases against the memory store and, only with `POLLY_AWS_TEST=1`, against a test stage table. No test needs AWS by default.
- `cdk synth` in the server test run, with a snapshot of resource counts.

## Probe findings

(Filled in by task 1: whether `/parties/*` works through CloudFront from a browser and `polly://app`, the Origin the app sends, and the chosen socket address.)

## Open points

1. **Socket address.** Through CloudFront, or the API Gateway address directly. Task 1 decides.
2. **Fan-out.** Immediate one-entry batches cost N² messages. Fine for a few people. A shared 100 ms flush (a short-lived Lambda per room) is the later fix.
3. **Region.** Default `us-east-1` (CloudFront Functions, Budgets and certificates live there). The owner may pick another for the APIs.
4. **Delete `docs/plans/aws-move.md`.** Kept until the owner says so.
