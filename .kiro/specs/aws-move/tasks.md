# Implementation Plan: aws-move

## Overview

From `docs/plans/aws-move.md`. Move the multiplayer server in `server/` from a Cloudflare Worker to serverless AWS (CloudFront, S3, API Gateway, Lambda, DynamoDB, SQS), defined in CDK in `infra/`. TypeScript in `server/`, `infra/` and `web/`; one Python file and one Swift test for the host name. Order: task 1 first; then 2; then 3, with 4 and 5 in parallel once `ports.ts` is fixed; then 6 to 9 in order. The Worker stays live until task 8.

## Tasks

- [ ] 1. Probe: sockets through CloudFront
  - [ ] 1.1 Throwaway CDK stack: WebSocket API with an echo Lambda behind CloudFront, path rewrite Function on `/parties/*`
  - [ ] 1.2 From a browser and the Mac app (`polly://app`): connect, echo, a 32 KB frame, `closing` then `deleteConnection`; record the Origin the app sends
  - [ ] 1.3 Write the result under "Probe findings" in `design.md`; pick the socket address; destroy the stack
    - _Requirements: 2.4, 13.1_
- [ ] 2. Split the server
  - [ ] 2.1 `ports.ts` (Store, Sender, Clock, Waker, Blobs) as in `design.md`
  - [ ] 2.2 Move room logic to `core/`; `index.ts` routing to `core/http.ts`
  - [ ] 2.3 `local/` adapters and `local/dev.ts` (same paths, 32 KB cap, `closing`)
  - [ ] 2.4 Move `server/test/` to Node vitest against `local/`; every existing test passes
    - _Requirements: 12.1, 12.2_
- [ ] 3. Room behaviours on the ports
  - [ ] 3.1 `commit` with version check and 5 retries; pure `write`, sends after the write
  - [ ] 3.2 Presence: sender-only writes, one-entry `batch` at once; `interp.ts` drops older states
  - [ ] 3.3 `ping` route, `GoneException` as leave, 1 s connection cache
  - [ ] 3.4 `closing` message; clients (`session.ts`, `games/padRelay.ts`, `pad/socket.ts`) read it and leave `partysocket` room routing
  - [ ] 3.5 Wakes: 5 s sweep with `wakeAt`, game deadlines, stale and double wakes do nothing; confirm no sub-second timers
  - [ ] 3.6 `frame-ref` both ways, `POST /api/frames`, the guards in `shared/net/`; host senders upload past 32 KB
  - [ ] 3.7 Tickets as TTL items with single-use redeem; IP counter; connect checks; `PUBLIC_ORIGIN`
  - [ ] 3.8 New tests from `design.md` › Testing; web and server tests pass
    - _Requirements: 3.1 to 3.4, 4.1 to 4.7, 5.1 to 5.3, 6.1 to 6.5, 7.1 to 7.5, 8.1 to 8.4, 9.1, 9.2, 10.1 to 10.3_
- [ ] 4. AWS adapters and handlers
  - [ ] 4.1 `aws/store.ts` (DynamoDB, transactions for `commit`), `sender.ts`, `waker.ts`, `blobs.ts`, `secrets.ts`
  - [ ] 4.2 Handlers `socket.ts`, `http.ts`, `wake.ts`
  - [ ] 4.3 Store contract test, AWS half only with `POLLY_AWS_TEST=1`
    - _Requirements: 4.1, 9.3, 12.2_
- [ ] 5. CDK stack
  - [ ] 5.1 `infra/` app with a stage name; buckets, table, queue and DLQ, both APIs, Lambdas, parameters by name
  - [ ] 5.2 Distribution: behaviours, OAC, the two CloudFront Functions (with tests), cache settings
  - [ ] 5.3 Guards: throttles, reserved concurrency, log retention, Budgets $5 and $20
  - [ ] 5.4 `BucketDeployment` of `web/dist` and invalidation; `make server-deploy` and `make server-dev` updated; `cdk synth` test
    - _Requirements: 1.1 to 1.6, 2.1 to 2.6, 11.1 to 11.4_
- [ ] 6. Test stage
  - [ ] 6.1 `cdk deploy -c stage=test`; LiveKit parameters put by hand by the owner
  - [ ] 6.2 Several browsers and the Mac app: walking, new link, owner remove, meeting with agent, screens and notes, all games, phone pads for a shared and a solo office, LiveKit voice, share links from the backend
  - [ ] 6.3 Record cost after a day in Cost Explorer
    - _Requirements: 11.5, 13.2_
- [ ] 7. Cut-over
  - [ ] 7.1 Deploy the real stage; set the new host in `config.ts`, `sharing/host.py`, `sharing/service.py`, `AddFromLink.tsx`, `AgentPass.tsx` and the five tests
  - [ ] 7.2 Re-run 6.2 on the real stage
    - _Requirements: 13.3_
- [ ] 8. Remove Cloudflare
  - [ ] 8.1 Delete `wrangler.jsonc`, `src/env.d.ts`, `partyserver`, `wrangler`, `@cloudflare/*` packages, `.dev.vars.example`
  - [ ] 8.2 The owner deletes the Worker on Cloudflare (`pnpm wrangler delete`)
    - _Requirements: 12.4, 13.4_
- [ ] 9. Docs
  - [ ] 9.1 `aws-server.md` steering doc (manual) replaces `cloudflare-worker.md`
  - [ ] 9.2 `tech.md`, `structure.md`, `product.md`, `livekit-voice.md`; the free-plan hard rule becomes the AWS guards rule; specs index
    - _Requirements: 14.1 to 14.3_
