# Requirements Document

## Introduction

People can share one Polly office and see each other walk around. This spec is presence only. Agents stay local and out of scope: each person still sees their own agents, and sharing agents comes later.

A new top-level `server/` folder holds a Cloudflare Worker in TypeScript (wrangler, pnpm, its own `package.json`). It uses PartyServer for the Durable Objects and `partysocket` on the client. One Durable Object holds one office, keyed by a random, unguessable invite code. There are no accounts and no roles yet. Everyone joins with a display name and their current avatar look. The Worker also serves the built web office (`web/dist`), so a guest can join from a browser with no Mac app.

The message types (and, later, the game physics) live in one shared TypeScript module that both `web/` and `server/` import. They are written once.

**Terms.**
- Office: one shared room on the server, one Durable Object, named by its invite code.
- Host: the person who makes the office from the tablet.
- Guest: anyone who joins with the link or the code.
- Peer: any other person in the same office.
- Space: where a person is. The island outside, a building, and a floor or interior inside it.
- Look: the avatar appearance from `web/src/office/characters` (`appearance.ts`, `store.ts`).
- Ghost: a peer still drawn after they left.

## Requirements

### 1. Make and join an office

1. The tablet SHALL have an "Invite people" action. It SHALL make a new office on the server and show a link and a code.
2. The link SHALL be `https://<worker>.workers.dev/join/<code>`. Opening it in a browser SHALL load the web office and join that office.
3. In the Mac app, the user SHALL be able to paste a code (or a full link) to join.
4. The invite code SHALL be random and hard to guess: at least 80 bits from a secure random source, in a form easy to read aloud and type (no look-alike letters).
5. Before joining, a person SHALL pick a display name (1 to 24 characters after trimming). Their current look SHALL be sent with it.
6. An office SHALL hold at most 16 people. The 17th SHALL be refused with a clear "office is full" message.
7. A code that names no office SHALL be refused with a clear "no such office" message. The server SHALL NOT make an office on a guest's join.
8. The host SHALL be able to copy the link and the code with one click each.
9. A person SHALL be able to leave the office from the tablet. They SHALL go back to their solo office.
10. Agents SHALL NOT be shared. Each person SHALL see only their own agents, and no agent data SHALL be sent to the server.

### 2. Seeing each other

1. Each state update SHALL carry position, facing, animation state and space.
2. A peer SHALL be drawn only when they are in the same space as you.
3. A peer SHALL reuse the existing Character code with their own look.
4. A peer SHALL have a name tag above the head.
5. A peer's motion SHALL be smoothed with an interpolation buffer of about 100 ms. It SHALL NOT jitter or jump during normal play.
6. WHEN a peer jumps far (a teleport or a floor change), their avatar SHALL snap, not slide across the map.
7. Peers SHALL show on the island map (`web/src/office/map`) with a dot style distinct from agents and from the player.
8. Remote avatars SHALL work in both themes.
9. Remote avatars SHALL stay within the current crowd and character performance budgets (`office/characters/Crowd.tsx`, `detailTier.ts`, `office/perf`). With 15 peers in view, frame time SHALL stay within the existing benchmark budget.

### 3. Join, leave and reconnect

1. ON join, the server SHALL send the new person a full snapshot of everyone present.
2. ON join, the server SHALL tell the others about the new person.
3. ON leave or disconnect, the server SHALL tell the others. Their avatar SHALL go within 5 seconds.
4. A peer that sends nothing and whose socket dies without a close SHALL be removed within 5 seconds of the server noticing.
5. The client SHALL reconnect by itself after a dropped socket, with backoff. It SHALL keep the same identity and SHALL NOT appear twice.
6. WHILE reconnecting, the tablet SHALL show a small "reconnecting" state. Peers SHALL freeze, then hide if the reconnect takes longer than 5 seconds.

### 4. Traffic and limits

1. A client SHALL send only when its state changes.
2. A client SHALL send at most 10 updates per second.
3. The server SHALL batch the changes it receives and broadcast them once per tick, not once per message.
4. The server SHALL use the WebSocket Hibernation API, so an office with nobody moving costs no compute.
5. The server SHALL reject messages over a size limit (2 KB) and SHALL close sockets that keep sending them.
6. The server SHALL rate-limit each socket (above about 20 messages per second it drops, above a hard cap it closes).
7. The server SHALL validate every message against the shared types and drop anything that does not match.
8. The server SHALL clamp names, looks and positions to sane ranges.
9. The design SHALL fit the free Workers plan. The design SHALL show the request budget for a 16-person office.

### 5. Server, origins and config

1. The server SHALL accept WebSocket and HTTP requests from the `polly://app` origin, the workers.dev origin and localhost in dev. It SHALL refuse other origins.
2. The web side SHALL find the server from `VITE_POLLY_SERVER_URL`: `http://localhost:8787` in dev (`wrangler dev`), the workers.dev URL in builds.
3. With no server reachable, the office SHALL keep working solo. "Invite people" SHALL say the server is not reachable.
4. The Makefile SHALL have `server-dev` and `server-deploy` targets.
5. `.kiro/steering/tech.md` and `.kiro/steering/structure.md` SHALL describe `server/`, the shared module and the new commands.
6. No secret SHALL be committed. Deploy config that varies SHALL be in wrangler vars or secrets.

### 6. Shared module

1. Message types and their validators SHALL live in one shared TypeScript module.
2. `web/` and `server/` SHALL both import it. No message type SHALL be written twice.
3. The module SHALL be pure: no DOM, no Three.js, no Workers APIs. Later game physics SHALL go in the same module.

### 7. Tests

1. vitest SHALL cover the protocol (encode, decode, validate, clamp) and the interpolation buffer.
2. `@cloudflare/vitest-plugin` (the renamed pool-workers) SHALL cover the Durable Object: join, snapshot, cap of 16, leave, batching, size and rate limits, and bad codes.
3. Tests SHALL need no Cloudflare account and no network.

### Done when

Two Macs and one browser are in the same office. Each sees the others walking smoothly with name tags. Anyone who leaves disappears within a few seconds.
