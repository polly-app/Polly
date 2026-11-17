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

## To confirm (task 1, a spike)

1. **`getDisplayMedia` in WKWebView.** Build a Debug app, open the office page, call `navigator.mediaDevices.getDisplayMedia({ video: true })`. Record: does it exist, does a picker show, does a track arrive, does `WKUIDelegate` get asked. Try in `polly://app` and in the Vite dev URL. This decides the screen-share path (below).
2. **Boardroom pick.** Read `interior/specialLayout.ts`, `specialFloors.ts`, `featureWalls.ts`, `deptLayouts.ts` and `teams/boardPlace.ts`. Candidates found while writing:

   | Room | Where | Seats | Display | Note |
   | --- | --- | --- | --- | --- |
   | CEO glass meeting room, cell `boardroom` | level 27, around (7.45, 1.1) | 6 | one, on the north feature wall at (7.45, -1.8) | already named "boardroom"; glass walls; one display |
   | Amenity meeting rooms | level 26, x = -9.95 | about 6 each | two, back to back | two rooms, would need picking one |
   | Office-floor meeting rooms | levels 1 to 25 | varies | one each | team floors hang the task board there (`boardPlace.ts`), so taken |

   Recommended: the CEO floor `boardroom`. It is one room, one display, and already called that. Confirm the room rect and display pose, and write them here.
3. LiveKit APIs, current versions: `livekit-client` (`Room`, `autoSubscribe: false`, `RemoteTrackPublication.setSubscribed`, `RemoteParticipant.setVolume`, `webAudioMix`, `RoomEvent.ActiveSpeakersChanged`, `setVideoQuality(VideoQuality.LOW)`, `setScreenShareEnabled`), and `livekit-server-sdk` `AccessToken` (async `toJwt`) running in a Worker.
4. The Build plan limits now (participant-minutes, concurrent participants, simulcast).
5. Whether `Info.plist` keys come from the file in `apps/macos/Polly/Resources/` or from `project.yml` `info.properties`. Edit the source of truth.
6. Hub keys free for mute (`office/hub/hubKeys.ts`, `explore/input.ts`, `map/mapKeys.ts`).

## Tokens

### Ticket from the room

1. The client sends `{ t: "lk-ticket" }` over the presence socket (new message in `web/src/shared/net/protocol.ts`).
2. `OfficeRoom` replies `{ t: "lk-ticket", ticket }`: 128 random bits, kept in memory with the connection id and a 60 s expiry, single use.
3. The client calls `POST /livekit/token { code, ticket, kind: "main" | "screen" }`.
4. The Worker calls the office stub (`/internal/redeem`, not routed from outside). The room checks the ticket, that its connection is still open, and returns `{ id, name }`.
5. The Worker mints the token with `livekit-server-sdk`:

| `kind` | identity | grants |
| --- | --- | --- |
| `main` | `<id>` | `roomJoin`, `room = code`, `canPublish` (mic, camera), `canSubscribe`, name |
| `screen` | `<id>-screen` | `roomJoin`, `room = code`, `canPublishSources: [screen_share, screen_share_audio]`, `canSubscribe: false` |

TTL 10 minutes. A `screen` token is given only to the current share holder (below). Keys: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` as Worker secrets. `server/.dev.vars` is added to `.gitignore`.

### Share lock in the room

`OfficeRoom` holds `screenHolder: id | null`. Messages: `screen-claim` (granted only if empty and the sender reports the boardroom), `screen-release`, and a broadcast `screen { holder }`. Holder clears on release, leave or disconnect. This lives in the presence object because it already knows who is connected.

## Hearing (`web/src/office/voice/hearing.ts`, pure)

Inputs: my state, peers' states, the boardroom rect for its level. Output: `{ wantConnected, inBoardroom, peers: { id, gain, subscribe, camera } }`.

- **Boardroom membership.** In the boardroom's building and level, and inside its rect (shrunk 0.2 m so the doorway does not count).
- **Both in the boardroom:** gain 1, subscribe.
- **Exactly one in the boardroom:** gain 0, no subscribe.
- **Same space, neither in the boardroom:** distance `d` on the floor plane.
  - Subscribe at `d <= 8`; keep until `d > 9` (dead band).
  - Gain: 1 for `d <= 2`, then `1 - smoothstep(2, 8, d)`, 0 past 8.
- **Different space:** gain 0, no subscribe.
- `wantConnected`: any peer would be subscribed at `d <= 10` (a 2 m head start, so the join delay is hidden), or I am in the boardroom.

Gain changes are eased over 150 ms to avoid clicks. Positions come from the interpolated poses in `multiplayer/interp.ts`, read at 10 Hz (not per frame).

## LiveKit session (`web/src/office/voice/lkSession.ts`)

- **Connect** when `wantConnected` turns true: get a ticket, a token, then `room.connect(url, token, { autoSubscribe: false })` with `webAudioMix: true` so `setVolume` works in the page.
- **Disconnect** when nothing has been in range for 30 s, or after 30 s alone in the boardroom.
- **Subscribe set.** For each remote mic publication, `setSubscribed(subscribe)`. `participant.setVolume(gain)`.
- **Camera set.** For each camera publication, subscribe only when `camera` is true (in range or both in the boardroom), at `VideoQuality.LOW`. At most 8 camera subscriptions; nearest first.
- **Publishing.** Mic: published on connect, muted until the person unmutes once. Camera: published only when the person turns it on, with simulcast.
- **Talking.** `ActiveSpeakersChanged` drives a `talking` set in `voiceRoomStore`.
- **Reconnect.** On LiveKit disconnect while still wanted, get a new token and reconnect with backoff.

### Budget (Build plan, numbers to confirm in task 1)

Assuming about 5,000 participant-minutes a month:

| Use | Minutes used |
| --- | --- |
| 3 people, 1 hour boardroom meeting | 180 |
| 2 people chatting 10 min in the lobby | 20 |
| Walk past (connect at 10 m, 30 s idle tail) | about 2 per person |
| A month of 1 meeting a workday (22) | about 3,960 |

The 30 s idle disconnect and no connect while alone are what keep this inside the plan. The server logs a token count per office so heavy use is visible.

## Stores and UI

- `voice/voiceRoomStore.ts`: status, muted, camera on, talking ids, muted ids, share holder, theater on.
- `voice/MicControls.tsx`: mute button, camera button, share button (in the boardroom only), status dot. Lives in the existing explore HUD (`explore/Hud.tsx`), styled with brand tokens. Kept small (the user does not want HUD clutter): one pill that expands on hover.
- **Mute key.** Picked in task 1 from free keys. Ignored while typing in a text field.
- **Avatar marks.** `voice/TalkingRing.tsx`: a ring at the feet of a talking avatar, and a small muted mark by the name tag. Colors from `brand.ts`. Works in both themes.
- **Camera bubble.** `voice/CameraBubble.tsx`: an `HTMLVideoElement` from the track, a `THREE.VideoTexture` on a rounded plane above the head that faces the camera. Hidden when not subscribed. Uses the same detail tier as the avatar it belongs to; far tiers show no bubble.
- **Boardroom sign.** A small label by the door with the names inside, through `LabelLayer.tsx`.

## Screen share

### Path A: web (if the spike passes)

`room.localParticipant.setScreenShareEnabled(true)` after `screen-claim` is granted. Uses the `main` token (it may publish `screen_share` too; add the source to its grants).

### Path B: native (if the spike fails)

1. Web gets a `screen` token (it holds the claim) and sends `office.screenShare.start { url, token }` over the bridge (`shared/bridge.ts`).
2. `apps/macos/Polly/Features/Office/ScreenShare/ScreenShareController.swift`: picks a display with `SCShareableContent`, captures with ScreenCaptureKit, publishes through the LiveKit Swift SDK as `<id>-screen`.
3. Stop: web sends `office.screenShare.stop`, or native sends `office.screenShare.ended` when capture ends.
4. Screen Recording permission: reuse `Features/Companion/Permissions.swift`. If not granted, native answers `office.screenShare.denied` and the web side releases the claim.
5. Add the LiveKit Swift SDK as a Swift package in `apps/macos/project.yml`, then `make project`.

In a browser guest, only path A exists. If `getDisplayMedia` is missing there, the share button is hidden.

### Showing it

- `voice/BoardroomScreen.tsx`: subscribes to the holder's `screen_share` track only while I am in the boardroom, and maps it onto the boardroom display as a `THREE.VideoTexture` (pose from task 1). The texture uses the display's aspect, letterboxed.
- **Theater view.** A button on the HUD while a share is live. It locks the camera on the display (an interior camera target like `explore/interiorCamera.ts` uses) and frees it on Esc. A second button opens a full-screen DOM `<video>` over the scene.

## Agent voice

`voiceRoomStore` subscribes to `voiceStore` (`office/hub/voice/voiceStore.ts`). When its status leaves `off`, remember `muted`, then mute the LiveKit mic. When it returns to `off`, restore. Peers see the muted mark meanwhile. Both use the mic in the same page, so no device fight.

## Mac app changes

| File | Change |
| --- | --- |
| `apps/macos/Polly/Web/WebSurface.swift` | Grant `.camera` and `.cameraAndMicrophone` too, same origin check. Keep denying other origins. |
| Info.plist source (task 1) | `NSCameraUsageDescription`: "Polly shows your camera to people in your office when you turn it on." |
| `apps/macos/Polly/Resources/Polly.entitlements` | `com.apple.security.device.camera` for the hardened runtime. |
| `project.yml` | LiveKit Swift package, only for path B. |

The sandbox stays off. `Polly.xcodeproj` is never edited.

## Security

- The secret never leaves the Worker. Tokens are short-lived and room-scoped.
- The ticket ties a token to a live presence connection, so a leaked code alone does not get media access without joining (and showing up in the people list).
- `screen` tokens can publish only screen sources and cannot subscribe.
- Camera is off by default; mic starts muted.

## Testing

| What | Tool |
| --- | --- |
| `hearing.ts`: range, dead band, gain curve, boardroom in and out, spaces, connect head start | vitest + fast-check |
| Idle-disconnect timer, camera cap ordering | vitest with fake timers |
| Agent-voice mute and restore | vitest |
| Ticket issue and redeem, expiry, single use, share lock | pool-workers |
| `/livekit/token`: refused without a live ticket; grants, room and identity correct (decode the JWT) | pool-workers, fake keys |

No test calls LiveKit.
