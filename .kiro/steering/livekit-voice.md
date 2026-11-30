---
inclusion: fileMatch
fileMatchPattern: ["server/src/voice.ts", "web/src/office/voice/**", "web/src/shared/net/voice.ts"]
---

# LiveKit (office voice, cameras, boardroom screen share)

How Polly uses LiveKit, what changed while building it, and the rules to keep. Written from `server/src/voice.ts`, `web/src/office/voice/`, the `voice-and-boardroom` spec, and LiveKit's docs (checked 2026-11-18).

Docs: https://docs.livekit.io/ . Any page as markdown: add `.md` (for example `https://docs.livekit.io/frontends/authentication/tokens.md`). Full index: `https://docs.livekit.io/llms.txt` (large; grep it). Read the page before using an API you are unsure about. Check the JS SDK at its release tag; the API moves between minor versions.

## Shape

```
presence (positions, spaces) -> hearing.ts (pure) -> lkSession.ts (10 Hz tick) -> LiveKit Cloud room
                                                          ^ token
client --lk-ticket--> OfficeRoom --ticket--> client --POST /livekit/token--> http Lambda --redeemTicket--> OfficeRoom
```

- LiveKit Cloud carries the media. The server only mints tokens. Media never passes through the server.
- Who hears whom is decided on each client from presence data. LiveKit has no idea about the office.
- One LiveKit room per shared office. Room name = invite code. Identity = presence id.
- Pinned: `livekit-client` 2.24.1 (web), `livekit-server-sdk` 2.20.0 (server). No Swift SDK.

| File | Job |
| --- | --- |
| `server/src/voice.ts` | `Tickets`, `mintToken`, `POST /livekit/token` |
| `server/src/officeRoom.ts` | Issues tickets, `redeemTicket` RPC, the screen-share lock |
| `web/src/shared/net/voice.ts` | `lk-ticket`, `screen-claim`, `screen-release`, `screen`; TTLs; guards |
| `web/src/office/voice/hearing.ts` | Pure: range, gain curve, dead band, boardroom, `linkStep` |
| `web/src/office/voice/mix.ts` | Gain easing, camera cap, agent-voice mute |
| `web/src/office/voice/lkSession.ts` | The `Room`, subscriptions, mic, camera, share, `debugVoice()` |
| `web/src/office/voice/voiceRoomStore.ts` | UI state |
| `web/src/office/meeting/agentFloor.ts`, `agentVoiceHost.ts` | The agent floor's mic hold; on the host's page, the holder's track into `/voice` and the `agent` track out (spec `meeting-agent-voice`) |
| `MicControls.tsx`, `VoiceMarks.tsx`, `Boardroom.tsx`, `theater.ts`, `theaterShot.ts`, `videoTexture.ts` | HUD pill, rings and bubbles, the boardroom display, theater framing for any screen |
| `web/src/office/meeting/shareToScreen.ts`, `screens/MeetingScreens.tsx`, `ScreenHud.tsx` | Sharing onto the Meeting floor's screens, the shares on them, the full view |
| `web/src/office/meeting/captions.ts`, `stillShot.ts` | On the host's page: captions from each present person's subscribed mic, and one still of a share (spec `meeting-notes`) |

## Tokens

1. Client sends `{ t: "lk-ticket" }` on the presence socket.
2. `OfficeRoom` answers with 128 random bits, single use, 60 s, tied to that connection.
3. Client calls `POST /livekit/token { code, ticket }`.
4. The server calls `redeemTicket` on the room. It returns `{ id, name }` only if that connection is still open.
5. The server mints the token and returns `{ url, token }`.

```ts
const at = new AccessToken(keys.key, keys.secret, { identity: who.id, name: who.name, ttl: "10m" });
at.addGrant({
  roomJoin: true, room: code, canPublish: true,
  canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  canSubscribe: true, canPublishData: false,
});
```

- Always pass the key and secret, so the SDK never reads `process.env`. The keys come from Parameter Store, not the Lambda environment.
- Always set `ttl`. The SDK default is 6 hours. TTL only gates the first connect; LiveKit refreshes tokens for connected clients every 5 minutes.
- Omitted grants are granted. Set every grant on purpose. `canPublishData` is `false` because nothing uses data messages.
- Secrets: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Locally in `server/.dev.vars` (template `server/.dev.vars.example`). Deployed: Parameter Store SecureStrings `/polly/<stage>/livekit/url`, `key` and `secret`, put by hand. Missing keys answer 503 `no-voice`, and the page says voice is not set up.

## Client patterns to keep

- **Connect only for company.** `linkStep` connects when someone hearable is within 10 m (2 m before audible, to hide join time). It drops 30 s after the last company. Walking into the boardroom connects; alone there for 30 s drops and stays off until someone comes. Never connect for nobody. This is what keeps us inside the free minutes.
- **No auto-subscribe.** `room.connect(url, token, { autoSubscribe: false })`. Each 10 Hz tick calls `setSubscribed` per publication from the hearing result.
- **Room options:** `webAudioMix: true` (volume through a `GainNode`), `dynacast: true`, `adaptiveStream: false` (video goes to Three.js `VideoTexture`s, not on-page elements), camera capture at h360 with a simulcast h180 layer.
- **Hearing.** Subscribe at 8 m, keep until 9 m (dead band). Gain 1 up to 2 m, then `1 - smoothstep(2, 8, d)`. Gain changes eased over 150 ms to avoid clicks. Voice rooms (`VoiceRoom` list in `hearing.ts`): the level 27 boardroom and the Meeting floor's hall (spec `meetings`). Everyone in the same room hears everyone at gain 1; one inside and one out, or two rooms, hear nothing. The hall's members are the running meeting's invited people: anyone else in it hears nothing and is heard by nobody (with no meeting, anyone in the hall). Company for `linkStep` is anyone else in my room, so a meeting with one other person present keeps the call up; alone in any room drops after 30 s.
- **Cameras.** At most 8, nearest first, at `VideoQuality.LOW`; in the meeting hall during a meeting, every present person's (up to 16). Camera off by default. On the Meeting floor a camera shows as a disc over the head (`meeting/CameraDisc.tsx`), elsewhere as the bubble.
- **Mic.** Starts muted. Published on the first unmute: `getUserMedia` inside the click, then `setMicrophoneEnabled`. Mute key is `X` (`M` is the map).
- **Mute marks come from LiveKit**, not presence. No mic publication or a muted one shows the muted mark.
- **Agent voice.** When the Gemini Live voice (`hub/voice/voiceStore.ts`) is on, the LiveKit mic is muted, then restored. Not while seated in a meeting (`agentVoiceMutes`): there the agent floor rules the mic.
- **The meeting agent's voice** (spec `meeting-agent-voice`). Holding the agent floor (hold T seated, or the panel's Hold to talk) keeps my mic live whatever my mute says (`micLive`), and lets go back to my choice. The host's page taps the holder's subscribed mic (`micTrack`, `tapMic` keeps it subscribed and the call up) into its meeting voice; nobody uploads their voice twice. It publishes the voice's speech as one more audio track: `publishTrack(track, { name: "agent", source: Track.Source.ScreenShareAudio, dtx: false, red: false })`, under the same grant (the spike found a second Microphone track works too, but receivers' `getTrackPublication(Microphone)` then has two to pick from; shares publish no audio, so ScreenShareAudio is free). Everyone present in the meeting inside the hall subscribes to the host's `agent` publication as a peer in the agent's seat (`agentVoiceHearing`), volume via `setVolume(g, Track.Source.ScreenShareAudio)`; nobody outside the hall. It is unpublished when the meeting voice closes (30 s quiet). A remote track fed to Web Audio must also be attached to an element (`track.attach()`, as every subscribed audio track is here): in Chrome an unattached one gives silence.
- **Captions** (spec `meeting-notes`, the spike's choice B). While the host's agent is in and the transcript is on, the host's page keeps each present person's mic subscribed (`tapCaptions(ids)`, beside `tapMic`, so the call stays up) and reads it with `micTrack`: the same worklet and 16 kHz downsampler as the meeting voice, then an energy gate cuts spoken segments (0.4 to 15 s, 0.7 s of quiet ends one) that go to the host's own backend. A muted mic sends silence, so nothing is captioned. Left out: people who pressed Stop my captions (`view.noCaptions`) and the agent floor's holder while they hold it (the meeting voice already writes what they say). Nobody else's page does anything: no `webkitSpeechRecognition` anywhere (the spike: in Chrome it hears only a track passed to `start(track)` and sends it to Google; in WKWebView it needs a second permission and kills an app without `NSSpeechRecognitionUsageDescription`; Firefox has none). No extra LiveKit minutes: the host subscribes to mics it hears in the hall anyway.
- **Show the agent this screen.** The host's page draws one frame of the share's subscribed track (a fresh `<video>` on the same `MediaStreamTrack`, never a second subscription) onto a canvas, at most 1920 px wide and 1 MB as JPEG, and sends it to its own backend.
- **Autoplay.** On `AudioPlaybackStatusChanged` with `!room.canPlaybackAudio`, show "Click anywhere to hear people". The next `pointerdown` calls `room.startAudio()`.
- **Reconnect.** The SDK retries on its own (`Reconnecting`, `Reconnected`). After `Disconnected` while still wanted: new ticket, new token, backoff 1 s doubling to 15 s. A presence-socket blip leaves the call alone. Leaving the office ends it.

## Screen share (boardroom and the Meeting floor's screens)

1. In the click handler, if someone else holds the lock, say who and stop.
2. Call `navigator.mediaDevices.getDisplayMedia(...)` **before any await**.
3. Then send `screen-claim`. The room grants it only if free and the sender is on HQ level 27.
4. Refused: stop the track, say who is sharing. Granted: `publishTrack(track, { source: Track.Source.ScreenShare, simulcast: false, videoEncoding: { maxBitrate: 1_000_000, maxFramerate: 15 } })`, capture 1280 x 720, `contentHint = "detail"`.
5. Viewers subscribe only to the holder's share, and only while inside the boardroom. Walking out of the room stops your own share. The room releases the lock when the holder leaves the floor or the office.

Meeting screens (spec `meeting-screens`) use the same path with the claim naming a screen: `screen-claim { screen: 1..4 }` (and `screen-release { screen }`). A claim with no screen from someone present in the meeting goes to the meeting too (Screen 1, else the first screen with no share); from anyone else it is the boardroom's, unchanged. The answer is the meeting's view (`meeting`), not `screen`: granted, it shows my share; refused, it comes back unchanged and names who is sharing. One share at a time by default (the host's "Allow two shares" allows two), one screen per person, only for someone present in the meeting. Shares publish exactly as the boardroom's (`lkSession.publishShare`). Viewers subscribe to each meeting share only while present in the meeting and inside the hall; the full view plays the same `MediaStreamTrack` in a `<video>`, never a second subscription. My share stops when the room's view no longer has it (the host's Clear, leaving the hall, the meeting ending) and moves with the host's Move. `voiceRoom.shareTarget` says where my share is (`"boardroom"` or 1 to 4), so a boardroom `screen` broadcast never stops a meeting share.

## What we tried and what changed

| First plan | What happened | Now |
| --- | --- | --- |
| Native share: ScreenCaptureKit plus the LiveKit Swift SDK (path B) | A spike showed `getDisplayMedia` works in WKWebView on macOS 26, from both `polly://app` and the Vite dev server. The macOS system picker is the only gate; `WKUIDelegate` is never asked | Web share only (path A). The `screen` token kind and `<id>-screen` identity were dropped |
| `setScreenShareEnabled(true)` | It awaits inside the SDK before capturing, so WebKit can lose the click and throw `InvalidStateError` | Capture with `getDisplayMedia` ourselves, then `publishTrack` |
| Claim the lock, then capture | The awaited round trip loses the user gesture | Capture, then claim; a refused claim never publishes |
| `wantConnected` = "company or in the boardroom" | Reconnected right after the 30 s alone drop | `linkStep` state machine |
| Publish the mic, muted, on connect | Asked for the mic before the person wanted to talk | Publish on the first unmute |
| `M` to mute | Taken by the map | `X` via `onShortcut("KeyX")`, off while driving an agent computer |
| Info.plist keys through `project.yml` | `project.yml` has `GENERATE_INFOPLIST_FILE: NO` | Edit `Info.plist` and `Polly.entitlements` directly |

Other facts found on the way:
- A click that only brings an inactive window forward does not count as a user gesture.
- `VideoQuality` has only `LOW`, `MEDIUM`, `HIGH`. `setVideoQuality` caps the layer.
- `ActiveSpeakersChanged` is loudest first and includes the local participant.
- Mac app: `WebSurface.swift` grants `.microphone`, `.camera`, `.cameraAndMicrophone` only to `polly://` and localhost. `NSCameraUsageDescription` is in `Info.plist`; `com.apple.security.device.camera` and `audio-input` are in the entitlements.

## Build plan limits (docs, 2026-11-18)

| Limit | Build (free) |
| --- | --- |
| WebRTC participant minutes | 5,000 a month |
| Downstream data | 50 GB a month |
| Concurrent participants | 100 |
| Subscriptions per participant | 100 audio, 100 video |
| At the limit | Hard cap. New joins fail until the 1st of next month |

- Allowances are shared across all of the user's free LiveKit projects. A second project does not add minutes.
- Our estimate: one 3-person, 1-hour meeting each workday is about 3,960 minutes a month (80%). A 720p share plus low-layer cameras for those meetings is about 39 GB of the 50 GB. These are estimates, not measurements.
- Meeting screens (spec `meeting-screens`): one 1 Mbps share to 5 viewers is about 2.3 GB an hour of the 50 GB a month (1 Mbps x 3,600 s / 8 x 5 viewers, before overhead). Two shares at once double it. The one-meeting estimate above already counts one share; a second daily meeting with a share for an hour would pass the 50 GB. These are estimates, not measurements.
- Captions (spec `meeting-notes`): no LiveKit cost of their own (the host already subscribes to the hall's mics). Off LiveKit: the host's page sends voiced audio to its own backend (32 KB/s of PCM per person speaking, about 115 MB per hour of speech, on the same Mac), and the backend sends it to Gemini: about 90,000 audio tokens per hour of speech, $0.03 to $0.06 an hour on Gemini 3.5 Flash-Lite at the 24 Nov 2026 price. Measured in the end-to-end run with the stand-in: 5 segments, 391 KB of PCM in the first 8 s with three people talking over each other. Estimates, not measurements of the real model.
- The meeting agent's voice (spec `meeting-agent-voice`): one extra audio track at about 32 kbps, only while the agent speaks, heard by everyone present (up to 15): about 0.2 GB an hour of speech (32 kbps x 3,600 s / 8 x 15), and no extra participant minutes (it is the host's own participant). Holding the floor keeps the holder unmuted only while held. Estimates, not measurements.
- Any new feature that keeps people connected longer, adds video, or raises bitrates needs a budget line first.

## Best practices from the docs, for next time

- Keep token TTL at 10 minutes or less. To kick someone for good, call `RemoveParticipant` (server API); a short TTL limits a revoked token's reuse.
- Do not put personal data in identity or room name. LiveKit keeps both in its logs. Our identity is a random presence id. **Open point:** the room name is the invite code, which is the office's only secret, so it shows in LiveKit Cloud logs and the dashboard. Hashing it (for example SHA-256 of the code) for the room name would fix that. Not done.
- Use selective subscription for scale; we already do.

## Testing

- No test calls LiveKit. Fake keys sit in `server/vitest.config.ts` `miniflare.bindings`. Token tests decode the JWT with `TokenVerifier` and check room, identity and grants.
- `hearing.ts` and `mix.ts` are pure, tested with vitest and fast-check.
- Real check by hand: `pnpm dev` in `server/` with `server/.dev.vars`; a minted token passed LiveKit Cloud's `/rtc/validate`. Headless Chrome with fake media devices covered talk, fade by distance, idle drop, cameras, boardroom and share.
- The in-dashboard browser pane blocks microphones. Use headless Chrome with fake devices instead.
- Headless Chrome traps (found in the `meetings` check): its fake mic is silent unless the audio service runs in process, so add `--disable-features=AudioServiceOutOfProcess`; noise suppression removes a noise-like fake clip, so feed a tonal one with `--use-file-for-fake-audio-capture=<wav>` for active speakers to fire. `--use-file-for-fake-video-capture=<y4m>` gives each client its own camera picture.
- `debugVoice()` in the console shows gains, subscriptions and the link state.

## Not verified yet

- Three real people, and hearing by ear.
- The Mac app's WKWebView with a real mic, a real camera, and a published share through the macOS picker.

## Do not

- Do not put LiveKit secrets in `web/`, the Mac app, the CDK stack, a Lambda's environment, or the repo.
- Do not mint a token without a live ticket from the office room.
- Do not turn on `autoSubscribe`, and do not connect while alone.
- Do not put an `await` before `getDisplayMedia` in the share click.
- Do not add the LiveKit Swift SDK unless the web share breaks.
- Do not enable data messages or send agent data over LiveKit without deciding it first.

## Useful pages

`frontends/authentication/tokens` · `transport/media/subscribe` · `deploy/admin/quotas-and-limits` · `intro/basics/rooms-participants-tracks/participants` · `intro/basics/rooms-participants-tracks/webhooks-events`. All at `https://docs.livekit.io/<path>.md`. Pricing: https://livekit.com/pricing .
