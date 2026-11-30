# Design Document: voice-and-boardroom

## Overview

Each client already knows every peer's position and space from `multiplayer-presence`. So all hearing decisions are made on the client, from data it has. LiveKit only carries the media.

```
 presenceStore (positions, spaces)
        |
   hearing.ts (pure): who is in range, gain per peer, in boardroom?
        |
   lkSession.ts: connect / idle-disconnect, subscribe set, setVolume, mic
        |                                   ^
   LiveKit Cloud room = office code         |  token
                                            |
   Worker /livekit/token  <-- ticket check --  OfficeRoom DO
```

Media never passes through the Worker. The Worker only mints tokens.

## Findings (task 1, checked 2026-11-17)

### 1. `getDisplayMedia` in WKWebView: it works, path A (web)

A Debug build (macOS 26, Xcode 27) ran a throwaway probe in `office.html`, which has since been removed.

| Check | `polly://app/office.html` (bundle) | `http://localhost:5174/office.html` (Vite dev) |
| --- | --- | --- |
| `navigator.mediaDevices.getDisplayMedia` | a function; `isSecureContext` true | the same |
| Called without a user gesture | `InvalidStateError`: must be called from a user gesture handler | the same |
| Called from a click | the macOS system picker opens (ControlCenter, ScreenCaptureKit `SCContentSharingPicker`, "picker request for com.adithyavardhanreddy.polly") | the picker opens |
| Track arrives | yes. After a window was picked, the track reported `displaySurface: "window"`, 1710 x 1073, 30 fps, and was stopped right away | not confirmed: the picker was dismissed (`NotAllowedError`). The WebKit path is the same as on the bundle |
| `WKUIDelegate.requestMediaCapturePermissionFor` asked | no. Screen capture never reaches it; the system picker is the only gate | no |

**Decision: path A.** `livekit-client` screen share runs in the page. Path B (native ScreenCaptureKit plus the LiveKit Swift SDK) and task 8.2 are not needed. Notes:

- **The gesture rule changes the share flow.** The share button's click handler must call `setScreenShareEnabled(true)` (that is, `getDisplayMedia`) **before** any await. An awaited `screen-claim` round trip first would lose the gesture and throw `InvalidStateError`. Flow: the client already knows the holder from the `screen { holder }` broadcast. If someone holds it, say who and stop. Otherwise start the capture in the click, then send `screen-claim`. If the claim is refused (a race), stop the track and show the holder. Only then publish. The same holds in a browser guest.
- **Background clicks do not count.** A click that only activates an inactive window does not reach the page. A focused page that gets a click works.
- **Screen Recording permission.** The system picker is the gate, so the page needs no WKUIDelegate change. This run did not show whether macOS also checks Screen Recording for the app; Polly may already have it from Companion.
- **Requirements 8.4 and 8.5** (native capture) apply only if path A breaks later. The `<identity>-screen` participant and the `screen` token kind are not needed (see Tokens).

### 2. Boardroom: the CEO office glass meeting room (HQ, level 27)

**Why this room:**
- It is one room with one display.
- It is already the `boardroom` cell (`interior/specialLayout.ts`, `ceoZones`), with a six-seat meeting table and a seventh chair at the end.
- Its display is free.
  - The CEO floor's `WallScreen` (the agent roster) is the lounge `wallScreen` furniture at x -10.03, not this display.
  - Team task boards (`teams/boardPlace.ts` via `TeamFloorExtras`) hang only on levels 1 to 25.

**Other rooms considered:**
- The Amenity floor (level 26) has two meeting rooms that share one cross wall, a display on each face. Two rooms there would mean picking one, and their door wall is shared.
- Office-floor rooms carry the task board.

**Room geometry.** All HQ-local metres, +z toward the plaza; constants and a test in `voice/hearing.ts`.

| What | Value |
| --- | --- |
| Space | `{ k: "building", id: "hq", level: 27 }` |
| Rect (the zone) | x 5.06 to 9.9, z -1.74 to 3.54 |
| Membership | that rect shrunk by 0.2 m (x 5.26 to 9.7, z -1.54 to 3.34) |
| Walls | glass partitions at z -1.8 (north, clad deep green: the feature wall) and z 3.6 (south) |
| West wall and door | the west wall is at x 5.0; its doorway runs from z 1.95 to 3.6 (1.65 m) |
| East side | the facade, at x 9.9 |
| Display | `displayOn(7.45, -1.8, 0, 1)`: 1.9 x 1.08 m, centre y 1.36, face at z -1.67, facing +z (into the room) |
| Video plane | centre (7.45, 1.36, -1.66), yaw 0 (a plane faces +z at yaw 0), 1.9 x 1.08. Letterbox 16:9 into its 1.76:1 |
| Sign (task 6.4) | outside, on the west wall just beside the doorway: (4.75, 1.6), y 2.3 (`SIGN` in `voice/Boardroom.tsx`) |

**Frames.** Presence sends **world** positions. The rect is HQ-local, so `hearing.ts` takes a `toLocal`; the session passes `hqWorldToLocal` from `interior/hqFrame.ts`. Floor distances are the same in either frame. This assumes presence levels match interior levels (HQ 0 lobby to 27 CEO), as Spec A says.

### 3. LiveKit, current APIs

Checked against source at the release tags.

**`livekit-client` 2.24.1**
- `Room` is now `CoreRoom` plus extensions inside. The public API is unchanged.
- `autoSubscribe: false` is a **connect** option: `room.connect(url, token, { autoSubscribe: false })`.
- `webAudioMix` is a Room option, default `false`.
  - Without it, `setVolume` sets `HTMLMediaElement.volume` (0 to 1). That should work in WKWebView on macOS (untested).
  - With it, volume goes through a `GainNode`.
  - Keep `webAudioMix: true` for smoother gain and one audio path. It is not strictly needed for 0 to 1.
- **Remote tracks and participants:**
  - `RemoteTrackPublication.setSubscribed(bool)` and `setVideoQuality(VideoQuality.LOW)` exist; `VideoQuality` has only `LOW`, `MEDIUM` and `HIGH`, and `setVideoQuality` caps the layer.
  - `RemoteParticipant.setVolume(v, Track.Source.Microphone | ScreenShareAudio)` is kept and applied when the track arrives.
- **Room events:**
  - `ActiveSpeakersChanged(Participant[])` is loudest first and includes the local participant.
  - `TrackSubscribed(track, pub, participant)` and `Disconnected(reason?)`.
  - Reconnect is built in: `Reconnecting` / `Reconnected`, 10 tries, then `Disconnected`.
- **Local publishing:** `setMicrophoneEnabled`, `setCameraEnabled` and `setScreenShareEnabled` each take `(enabled, captureOptions?, publishOptions?)`.
  - Camera simulcast is on by default (layers h180 and h360 plus the original).
  - Screen share throws `DeviceUnsupportedError` when `getDisplayMedia` is missing. Hide the share button on that check.

**`livekit-server-sdk` 2.20.0**
- `new AccessToken(key, secret, { identity, name, ttl })`. `ttl` takes seconds or a string such as `"10m"`; the default is 6 h, so always set it.
- `addGrant({ roomJoin, room, canPublish, canSubscribe, canPublishSources: [TrackSource.MICROPHONE, ...] })` and `await toJwt()`.
- Workers: no `node:` imports, and crypto is Web Crypto. `process.env` is read only if the key or secret is left out, so always pass both. It should run without `nodejs_compat` (untested; check in task 2.3).

**LiveKit Swift SDK** (path B only, not used): 2.19.0, `MacOSScreenCapturer` (ScreenCaptureKit).

### 4. Build plan limits (livekit.com/pricing, docs "quotas and limits")

| Limit | Build (free) |
| --- | --- |
| WebRTC participant minutes | 5,000 a month |
| Concurrent participants | 100 |
| Downstream data | 50 GB a month |
| Audio and video subscriptions | 100 each per participant |
| At the limit | **a hard cap**: no overage, no card on Build. New requests fail until the month resets |

Simulcast and screen share are SDK features and are not plan-gated (the pricing page does not list them). See Budget below for what this means.

### 5. Info.plist and entitlements: edit the files, not `project.yml`

`project.yml` sets `GENERATE_INFOPLIST_FILE: NO` and `INFOPLIST_FILE: Polly/Resources/Info.plist`, and it has no `info:` block. So the source of truth is **`apps/macos/Polly/Resources/Info.plist`**. Entitlements come from `Polly/Resources/Polly.entitlements` (`CODE_SIGN_ENTITLEMENTS`). Neither change needs `project.yml`; `make project` is only needed for new files.

### 6. Mute key: `X`

**Keys already taken in the office:**
- Movement: W, A, S, D, the arrow keys, Shift, Space.
- C and V: world view.
- E: doors.
- G: next need.
- M: map. This is why the usual "M for mute" is not free.
- H: HUD.
- B: department panel.
- P, F and the digits: tablet floor keys.
- Tab: tablet.
- Esc.
- N, T, Y, R: tablet, studio and dialogs.

**Free:** I, J, K, L, O, Q, U, X, Z.

**Pick: `KeyX`.** Register it with `onShortcut("KeyX", ...)` from `explore/input.ts`. That path already ignores editable fields and modifier keys. While the user controls an agent computer (`computers/controlState.ts`), keys go to that computer, so the mute key is off there.

## Tokens

### Ticket from the room

1. The client sends `{ t: "lk-ticket" }` over the presence socket (new message in `web/src/shared/net/protocol.ts`).
2. `OfficeRoom` replies `{ t: "lk-ticket", ticket }`: 128 random bits, kept in memory with the connection id and a 60 s expiry, single use.
3. The client calls `POST /livekit/token { code, ticket }`. (Path A, task 1: no `kind`; one token per person.)
4. The Worker calls `redeemTicket(ticket)` on the office stub (a Durable Object RPC, not an HTTP route). The room checks the ticket, that its connection is still open, and returns `{ id, name }`.
5. The Worker mints the token with `livekit-server-sdk`:

| identity | grants |
| --- | --- |
| `<id>` | `roomJoin`, `room = code`, `canPublish` with `canPublishSources: [MICROPHONE, CAMERA, SCREEN_SHARE, SCREEN_SHARE_AUDIO]` (`TrackSource`), `canSubscribe`, `canPublishData: false`, name |

TTL 10 minutes (`ttl: "10m"`; the SDK default is 6 h). Pass the key and secret explicitly so the SDK never reads `process.env`. The share lock is enforced by the room and the clients (a client subscribes only to the holder's `screen_share`), not by the token. The `screen` kind with an `<id>-screen` identity was for path B and is dropped. Keys: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` as Worker secrets. `server/.dev.vars` is added to `.gitignore`.

### Share lock in the room

`OfficeRoom` holds `screenHolder: id | null`, also kept in storage (`screen`) so hibernation keeps it. Messages: `screen-claim` (granted only if empty and the sender's state is on the boardroom's floor, `BOARDROOM_SPACE`), `screen-release`, and a broadcast `screen { holder }`. Holder clears on release, leaving that floor, leave or disconnect. This lives in the presence object because it already knows who is connected.

The claim comes **after** the capture starts, because `getDisplayMedia` needs the click's user gesture (task 1). See Screen share.

## Hearing (`web/src/office/voice/hearing.ts`, pure)

Built (tasks 3.1, 3.2). Inputs: my place, peers' places (world position and `Space`), the boardroom (building, level, HQ-local rect, and a `toLocal`, which is `hqWorldToLocal`), and the set I am subscribed to now (for the dead band). Output: `{ inBoardroom, company, peers: { id, d, gain, subscribe, camera } }`.

- **Boardroom membership.** In the boardroom's building and level, and inside its rect (shrunk 0.2 m so the doorway does not count). Positions are converted to HQ-local first.
- **Both in the boardroom:** gain 1, subscribe.
- **Exactly one in the boardroom:** gain 0, no subscribe.
- **Same space, neither in the boardroom:** distance `d` on the floor plane.
  - Subscribe at `d <= 8`; keep until `d > 9` (dead band).
  - Gain: 1 for `d <= 2`, then `1 - smoothstep(2, 8, d)`, 0 past 8.
- **Different space:** gain 0, no subscribe.
- `company`: a hearable peer at `d <= 10` (a 2 m head start, so the join delay is hidden), or, when I am in the boardroom, anyone else in it.
- `camera` is the same as `subscribe`; the session applies the cap of 8, nearest first, by `d`.

**Connect rules (`linkStep`, a small state machine stepped at 10 Hz).** The first draft's `wantConnected` ("or I am in the boardroom") would reconnect right after the 30 s alone drop, so it became:
- Company: connect (or stay on).
- Walking into the boardroom connects, so the call is ready when others arrive. Alone there for 30 s: drop, and stay off until someone comes in or I leave and come back.
- Elsewhere with nobody around: stay on for 30 s after the last company, then drop. Never connect for nobody.

Gain changes are eased over 150 ms to avoid clicks. Positions come from the interpolated poses in `multiplayer/interp.ts`, read at 10 Hz (not per frame).

## LiveKit session (`web/src/office/voice/lkSession.ts`)

- **Connect** when `linkStep(...).want` turns true: get a ticket, a token, then `room.connect(url, token, { autoSubscribe: false })` with `webAudioMix: true` so `setVolume` works in the page.
- **Disconnect** when `want` turns false (30 s with nobody in range, or 30 s alone in the boardroom).
- **Subscribe set.** For each remote mic publication, `setSubscribed(subscribe)`. `participant.setVolume(gain)`.
- **Camera set.** For each camera publication, subscribe only when `camera` is true (in range or both in the boardroom), at `VideoQuality.LOW`. At most 8 camera subscriptions; nearest first.
- **Publishing.** Mic: published on the first unmute, when the browser asks for it; until then the person is muted to everyone. Camera: published only when the person turns it on, with simulcast.
- **Talking.** `ActiveSpeakersChanged` drives a `talking` set in `voiceRoomStore`.
- **Reconnect.** The SDK retries by itself (`Reconnecting` / `Reconnected`, 10 tries). After `Disconnected` while still wanted, get a new ticket and token and reconnect with backoff.

### Budget (Build plan, confirmed in task 1)

5,000 WebRTC participant-minutes and 50 GB downstream a month, as a **hard cap** (no overage: past it, joins fail until the month resets).

| Use | Minutes used |
| --- | --- |
| 3 people, 1 hour boardroom meeting | 180 |
| 2 people chatting 10 min in the lobby | 20 |
| Walk past (connect at 10 m, 30 s idle tail) | about 2 per person |
| A month of 1 meeting a workday (22) | about 3,960 |

The 30 s idle disconnect and no connect while alone are what keep this inside the plan. One meeting every workday uses about 80% of the minutes, so heavy use runs out mid-month. The server logs one line per token minted, with the office's code hint, so this is visible.

**Downstream data is the other limit.** These are estimates, not measurements:
- A 1080p screen share at about 1.5 Mbps to 2 viewers is about 1.35 GB an hour.
- Cameras at the low layer (about 150 kbps), with each of 3 people receiving 2, add about 0.4 GB an hour.
- 22 one-hour meetings with a share and cameras is about 39 GB of the 50 GB.

So publish screen share at 720p, 15 fps, about 1 Mbps or less, and keep bubbles at `VideoQuality.LOW`.

## Stores and UI

- `voice/voiceRoomStore.ts`: status, muted, camera on, talking ids, muted ids, share holder, theater on.
- `voice/MicControls.tsx`: mute button, camera button, share button (in the boardroom only), status dot. Mounted by `OfficeScene.tsx` under the "Shared office" chip, styled with brand tokens. Kept small (the user does not want HUD clutter): one pill that expands on hover.
- **Mute key.** `X` (task 1), through `onShortcut("KeyX")` in `explore/input.ts`. Ignored while typing in a text field or with a modifier key.
- **Avatar marks.** `voice/VoiceMarks.tsx`: a ring at the feet of a talking avatar, and a small muted mark in the name tag (`VoiceTagMark`). Colors from `brand.ts`. Works in both themes.
- **Camera bubble.** In `voice/VoiceMarks.tsx`: an `HTMLVideoElement` from the track (`voice/videoTexture.ts`), a `THREE.VideoTexture` on a rounded plane above the head that faces the camera. Hidden when not subscribed, and hidden more than 28 m from the camera.
- **Boardroom sign.** A small label beside the door with the names inside, through `LabelLayer.tsx` (`registerLabel`), in `voice/Boardroom.tsx`.

## Screen share

### Path A: web (chosen in task 1)

The share button's click handler:
1. If the latest `screen { holder }` names someone else, it says who is sharing and stops.
2. Otherwise it calls `navigator.mediaDevices.getDisplayMedia` (1280 x 720, 15 fps) **first, inside the click**. Awaiting the claim first loses the user gesture, and WebKit then throws `InvalidStateError`.
3. Then it sends `screen-claim`. If the claim is refused (another person claimed first), it stops the track and says who is sharing.
4. Only a granted claim publishes: `publishTrack(track, { source: ScreenShare, simulcast: false })` at about 1 Mbps.

A refused share is never published. Viewers also subscribe only to the current holder's `screen_share`. Uses the person's one token (`SCREEN_SHARE` is in its sources). A browser guest takes the same path; the share button is hidden when `getDisplayMedia` is missing.

### Path B: native (not needed: kept in case path A breaks)

1. Web gets a `screen` token (it holds the claim) and sends `office.screenShare.start { url, token }` over the bridge (`shared/bridge.ts`).
2. `apps/macos/Polly/Features/Office/ScreenShare/ScreenShareController.swift`: picks a display with `SCShareableContent`, captures with ScreenCaptureKit, publishes through the LiveKit Swift SDK as `<id>-screen`.
3. Stop: web sends `office.screenShare.stop`, or native sends `office.screenShare.ended` when capture ends.
4. Screen Recording permission: reuse `Features/Companion/Permissions.swift`. If not granted, native answers `office.screenShare.denied` and the web side releases the claim.
5. Add the LiveKit Swift SDK as a Swift package in `apps/macos/project.yml`, then `make project`.

In a browser guest, only path A exists. If `getDisplayMedia` is missing there, the share button is hidden.

### Showing it

- `BoardroomScreen` in `voice/Boardroom.tsx`: maps the holder's `screen_share` track (subscribed by `lkSession.ts` only while I am in the boardroom) onto the boardroom display as a `THREE.VideoTexture` (`BOARDROOM.display` in `hearing.ts`). The texture uses the display's aspect, letterboxed.
- **Theater view.** A button on the HUD while a share is live. It locks the camera on the display (`theaterCamera` in `voice/theater.ts`, asked by `Explorer` before its follow camera) and frees it on Esc. A second button opens a full-screen DOM `<video>` over the scene.

## Agent voice

`startVoiceRuntime` in `lkSession.ts` subscribes to `voiceStore` (`office/hub/voice/voiceStore.ts`) and steps `agentMuteStep` (`voice/mix.ts`). When its status is anything but `off` or `error`, remember `muted`, then mute the LiveKit mic. When it returns to `off` or `error`, restore. Peers see the muted mark meanwhile. Both use the mic in the same page, so no device fight.

## Mac app changes

| File | Change |
| --- | --- |
| `apps/macos/Polly/Web/WebSurface.swift` | Grant `.camera` and `.cameraAndMicrophone` too, same origin check. Keep denying other origins. |
| `apps/macos/Polly/Resources/Info.plist` (the source of truth, task 1) | `NSCameraUsageDescription`: "Polly shows your camera to people in your office when you turn it on." |
| `apps/macos/Polly/Resources/Polly.entitlements` | `com.apple.security.device.camera` for the hardened runtime. |
| `project.yml` | Nothing. Info.plist and entitlements are their own files (task 1), and path B is not needed. |

Done in task 8.1. The sandbox stays off. `Polly.xcodeproj` is never edited.

## As built (tasks 2 to 7)

| Piece | Where |
| --- | --- |
| Messages `lk-ticket`, `screen-claim`, `screen-release`, `screen` | `web/src/shared/net/voice.ts`, in the protocol unions and guards |
| Tickets, the share lock, `redeemTicket` (RPC), token minting, `POST /livekit/token` | `server/src/voice.ts`, and a marked block in `officeRoom.ts` |
| Hearing and connect rules | `voice/hearing.ts`, `voice/mix.ts` (gain easing, camera cap, agent-voice mute) |
| The call | `voice/lkSession.ts` (10 Hz tick), `voice/voiceRoomStore.ts` |
| HUD | `voice/MicControls.tsx`: a pill under the "Shared office" chip, which expands on hover. The runtime and the full-screen theater video are there too |
| Scene | `voice/VoiceMarks.tsx` (ring, bubble and tag mark, hung off `RemotePerson`), `voice/Boardroom.tsx` (display and sign, mounted by `Interior` on the CEO floor), `voice/theater.ts` (one early return in `Explorer`'s camera code) |

Decisions made while building:
- **Mute state comes from LiveKit**, not presence. A peer on the call with no mic publication, or a muted one, shows the muted mark.
- **The mic is published on the first unmute**, when the browser asks for it, not on connect. Until then a person is muted to everyone. Agent voice mutes the published track and restores it after.
- **Screen share captures with `getDisplayMedia` itself**, in the click, then claims, then calls `publishTrack(track, { source: ScreenShare })`. `setScreenShareEnabled` awaits inside the SDK before it captures, which risks losing the gesture in WebKit. A refused claim never publishes.
- **The room checks a claim by floor** (`hq` level 27); the client checks the rect. The room lets go when the holder's state leaves that floor or they leave. The client stops its own share as soon as it walks out of the rect.
- **Tickets live in the room's memory.** A hibernated room forgets them; the client then gets a refusal and retries with backoff (1 s, doubling, up to 15 s).
- **A presence reconnect leaves the call alone.** Leaving the office ends it.
- **`debugVoice()`** in `lkSession.ts` is a read-only look at gains and subscriptions, for tests and the console.

### Verified (2026-11-17)

- **Automated tests:** `server` pool-workers tests (fake keys) and `web` vitest.
- **Real token:** a token minted by `wrangler dev` (`server/.dev.vars`) passes LiveKit Cloud's `/rtc/validate`.
- **Browser pane:** two tabs at `localhost:8788` joined the call, and each saw the other muted. The pane blocks microphones, and the page shows its "can't use the microphone" notice.
- **Headless Chrome with fake mic and camera, on real LiveKit:**
  - **Connecting and talking.** Both people connect when they meet. After an unmute the other side subscribes to the mic and shows the talking mark; the X key shows the muted mark.
  - **Camera bubble.** It shows over the head, with a white frame, in both themes.
  - **Fade (Bo's eased gain for Ada, by distance):**

    | Distance | 1 m | 3 m | 5 m | 7 m | 8.5 m | 9.5 m | 12 m |
    | --- | --- | --- | --- | --- | --- | --- | --- |
    | Gain | 1.0 | 0.93 | 0.50 | 0.07 | 0, still subscribed | 0, unsubscribed | 0, unsubscribed |

    Back at 8.5 m from outside: not subscribed (the dead band). At 7 m: subscribed again.
  - **Idle disconnect.** The call ended 30.1 s and 30.4 s after the two were 60 m apart, and came back 0.5 s after they met again.
  - **Boardroom (teleported to the CEO floor):**
    - Full volume across the room, and the sign read "Boardroom: You, Bo".
    - Ada's share went to Bo's display, and theater view framed it.
    - Bo's own share click said "Ada is sharing."
    - When Ada walked out, her share was unpublished and Bo stopped hearing her (only one of them inside).
- **Not verified:**
  - Three real people.
  - Hearing by ear.
  - The Mac app's WKWebView with a real mic, camera and the macOS picker for a published share; the spike covered capture only.
  - The pill and sign stay light in the Halloween theme, the same as the presence chip.

## Security

- The secret never leaves the Worker. Tokens are short-lived and room-scoped.
- The ticket ties a token to a live presence connection, so a leaked code alone does not get media access without joining (and showing up in the people list).
- Each token can publish only the four sources it lists. Screen capture in the page needs the person to choose in the macOS system picker; `WKUIDelegate` is not involved.
- Camera is off by default; mic starts muted.

## Testing

| What | Tool |
| --- | --- |
| `hearing.ts`: range, dead band, gain curve, boardroom in and out, spaces, connect head start | vitest + fast-check |
| Idle-disconnect timer, camera cap ordering | vitest + fast-check (`linkStep` takes the time as input, no fake timers) |
| Agent-voice mute and restore | vitest |
| Ticket issue and redeem, expiry, single use, share lock | pool-workers |
| `/livekit/token`: refused without a live ticket; grants, room and identity correct (decode the JWT) | pool-workers, fake keys |

No test calls LiveKit.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Ticket redeem: an `/internal/redeem` stub route -> `redeemTicket(ticket)`, a Durable Object RPC. `server/src/voice.ts`, `server/src/officeRoom.ts`
- Token grants: four sources and subscribe -> also `canPublishData: false`. `server/src/voice.ts`
- Token log: a token count per office -> one log line per token minted, with the code hint. `server/src/voice.ts`
- Share lock: holder in memory, granted when the sender reports the boardroom -> also kept in storage, granted by floor (`BOARDROOM_SPACE`), cleared when the holder leaves that floor. `server/src/officeRoom.ts`, `web/src/shared/net/voice.ts`
- Mic: published on connect -> published on the first unmute. `web/src/office/voice/lkSession.ts`
- Screen share: `setScreenShareEnabled` in the click, the SDK publishing before the claim -> `getDisplayMedia` in the click, then the claim, then `publishTrack` only when granted. `web/src/office/voice/lkSession.ts`
- HUD: `MicControls` in `explore/Hud.tsx` -> mounted by `OfficeScene.tsx` under the presence chip. `web/src/office/OfficeScene.tsx`
- Scene files: `TalkingRing.tsx`, `CameraBubble.tsx`, `BoardroomScreen.tsx` -> `VoiceMarks.tsx` (ring, bubble, tag mark) and `Boardroom.tsx` (screen and sign). `web/src/office/voice/VoiceMarks.tsx`, `web/src/office/voice/Boardroom.tsx`
- Camera bubble: follows the avatar's detail tier -> hidden more than 28 m from the camera. `web/src/office/voice/VoiceMarks.tsx`
- Boardroom sign: suggested near (4.8, 2.8) -> (4.75, 1.6), y 2.3, beside the doorway. `web/src/office/voice/Boardroom.tsx`
- Theater view: an interior camera target like `explore/interiorCamera.ts` -> `theaterCamera` in `voice/theater.ts`, asked by `Explorer`. `web/src/office/voice/theater.ts`, `web/src/office/explore/Explorer.tsx`
- Agent voice: `voiceRoomStore` subscribes, mutes when status leaves `off` -> `startVoiceRuntime` subscribes, mutes while status is not `off` or `error`. `web/src/office/voice/lkSession.ts`, `web/src/office/voice/mix.ts`
- Connect-timing tests: fake timers -> pure `linkStep` with the time as input. `web/src/office/voice/__tests__/hearing.test.ts`
- Requirements 8.4 and 8.5 (native capture): marked not built; the spike chose path A. `web/src/office/voice/lkSession.ts`
