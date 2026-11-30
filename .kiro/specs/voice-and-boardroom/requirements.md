# Requirements Document

## Introduction

This spec builds on `multiplayer-presence`. It adds Zoom-style talking inside the shared 3D office, using LiveKit Cloud on the free Build plan.

In open spaces, people hear others nearby, louder when closer. In the boardroom, everyone in the room hears everyone. People can turn on a camera bubble over their head, and one person at a time can share a screen onto the boardroom display.

LiveKit keys stay in the Worker. The Worker gets a `/livekit/token` route that gives a token only to someone connected to that office's Durable Object. The LiveKit room name is the office code.

**Terms.**
- Peer, space, office, Worker: as in `multiplayer-presence`.
- Hearing range: about 8 m, in the same space.
- In range: a peer is in hearing range, or both of you are in the boardroom.
- Boardroom: one existing HQ meeting room with a wall display, picked in task 1.
- Camera bubble: a peer's camera, drawn on a small panel floating over their head.
- Theater view: the camera locked on the boardroom display while a screen is shared.
- Agent voice: the existing Gemini Live voice for talking to an agent (`office/hub/voice/`).

## Requirements

### 1. Tokens and keys

1. LiveKit keys SHALL live only in the Worker: `server/.dev.vars` locally (git-ignored), wrangler secrets when deployed.
2. The Worker SHALL have a `/livekit/token` route. It SHALL use `livekit-server-sdk`.
3. The route SHALL give a token only to someone connected to that office's Durable Object at that moment.
4. The token's room SHALL be the office code. Its identity SHALL be the person's presence id.
5. Tokens SHALL be short-lived (about 10 minutes) and asked for again on reconnect.
6. The web side, the Mac app and the repo SHALL never hold the LiveKit secret.
7. `server/.dev.vars.example` SHALL list the needed names with no values.

### 2. Proximity voice

1. In open spaces, a person SHALL hear peers within about 8 m in the same space.
2. Volume SHALL fade with distance: full when close, silent at the edge of range.
3. A person SHALL subscribe only to peers in range. Out-of-range audio SHALL NOT be downloaded.
4. Peers in another space SHALL never be heard.
5. Range edges SHALL have a small dead band so audio does not flicker on and off at the edge.
6. Two people walking past each other in the lobby SHALL hear each other fade in and out smoothly.

### 3. Saving minutes

1. A client SHALL connect to LiveKit only when a peer is in range, or when it is in the boardroom.
2. A client SHALL disconnect after about 30 seconds with nobody in range, unless it is in the boardroom.
3. A client in the boardroom alone SHALL also disconnect after about 30 seconds alone.
4. The design SHALL show how far the free plan's monthly participant-minutes go.

### 4. Boardroom

1. One existing HQ meeting room with a display SHALL become the boardroom. Task 1 SHALL pick it from the interior layouts and `teams/boardPlace.ts`, and write why.
2. Inside the boardroom, everyone in the room SHALL hear everyone at full volume, whatever the distance.
3. People outside the boardroom SHALL NOT hear people inside, and the reverse.
4. The boardroom SHALL show who is in it on its door or a small sign.

### 5. Mute and talking ring

1. A person SHALL be able to mute and unmute with a button and a key.
2. Mute state SHALL show on the person's own HUD and on their avatar for others.
3. A "talking" ring SHALL show on an avatar while that person speaks. It SHALL be driven by LiveKit's active-speaker events.
4. The first use SHALL ask for the microphone. The mic SHALL start muted until the person unmutes once.

### 6. Camera bubbles

1. Cameras SHALL be opt-in, off by default, toggled per person.
2. A peer's camera SHALL show on a video texture floating over their head.
3. Bubbles SHALL use a low simulcast layer.
4. Bubbles SHALL show only for peers in range or in the boardroom. Others SHALL NOT be subscribed.
5. Bubbles SHALL work in both themes and stay within the character performance budget.

### 7. Screen share

1. One person at a time SHALL be able to share a screen.
2. Sharing SHALL work only from inside the boardroom. The screen SHALL show on the boardroom display as a `THREE.VideoTexture`.
3. Everyone in the boardroom SHALL see it. People outside SHALL NOT be subscribed to it.
4. A second person trying to share SHALL be told who is sharing.
5. Theater view SHALL lock the camera on the display. It SHALL have an option for a full-screen DOM video.
6. Sharing SHALL stop when the sharer leaves the boardroom, stops, or disconnects.

### 8. Mac app

1. The microphone already works (`WebSurface.swift` `requestMediaCapturePermission`, `NSMicrophoneUsageDescription`). It SHALL keep working.
2. The app SHALL add camera permission (`NSCameraUsageDescription`) and grant camera to Polly's own pages only.
3. The first task SHALL be a spike: does `getDisplayMedia` work in our WKWebView?
4. (Not built: the spike found `getDisplayMedia` works, so path A was used.) IF it does not, the app SHALL capture the screen natively with ScreenCaptureKit and the LiveKit Swift SDK. It SHALL publish into the same room as an `<identity>-screen` participant.
5. (Not built: no native path.) The native path SHALL reuse the Screen Recording permission the app already asks for (Companion).
6. The app sandbox SHALL stay off.

### 9. Agent voice

1. WHILE agent voice is active, the LiveKit mic SHALL be muted.
2. WHEN agent voice ends, the LiveKit mic SHALL go back to its state before.
3. Peers SHALL see the person as muted during that time.

### 10. Tests

1. vitest SHALL cover range, gain, dead band, connect and disconnect timing, boardroom membership, and the share lock.
2. Pool-workers tests SHALL cover the token route: refused when not connected, correct room and identity when connected.
3. Tests SHALL need no LiveKit account and no network.

### Done when

Three people hold a meeting in the boardroom with voice, cameras and one shared screen. Two people walking past each other in the lobby hear each other fade in and out.
