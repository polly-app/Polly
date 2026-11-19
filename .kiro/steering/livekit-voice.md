---
inclusion: manual
---

# LiveKit (office voice, cameras, boardroom screen share)

How Polly uses LiveKit, what changed while building it, and the rules to keep. Written from `server/src/voice.ts`, `web/src/office/voice/`, the `voice-and-boardroom` spec, and LiveKit's docs (checked 2026-11-18). The Worker side is in `#cloudflare-worker`.

Docs: https://docs.livekit.io/ . Any page as markdown: add `.md` (for example `https://docs.livekit.io/frontends/authentication/tokens.md`). Full index: `https://docs.livekit.io/llms.txt` (large; grep it). Read the page before using an API you are unsure about. Check the JS SDK at its release tag; the API moves between minor versions.

## Shape

```
presence (positions, spaces) -> hearing.ts (pure) -> lkSession.ts (10 Hz tick) -> LiveKit Cloud room
                                                          ^ token
client --lk-ticket--> OfficeRoom --ticket--> client --POST /livekit/token--> Worker --redeemTicket--> OfficeRoom
```

- LiveKit Cloud carries the media. The Worker only mints tokens. Media never passes through the Worker.
- Who hears whom is decided on each client from presence data. LiveKit has no idea about the office.
- One LiveKit room per shared office. Room name = invite code. Identity = presence id.
- Pinned: `livekit-client` 2.24.1 (web), `livekit-server-sdk` 2.20.0 (Worker). No Swift SDK.

| File | Job |
| --- | --- |
| `server/src/voice.ts` | `Tickets`, `mintToken`, `POST /livekit/token` |
| `server/src/officeRoom.ts` | Issues tickets, `redeemTicket` RPC, the screen-share lock |
| `web/src/shared/net/voice.ts` | `lk-ticket`, `screen-claim`, `screen-release`, `screen`; TTLs; guards |
| `web/src/office/voice/hearing.ts` | Pure: range, gain curve, dead band, boardroom, `linkStep` |
| `web/src/office/voice/mix.ts` | Gain easing, camera cap, agent-voice mute |
| `web/src/office/voice/lkSession.ts` | The `Room`, subscriptions, mic, camera, share, `debugVoice()` |
| `web/src/office/voice/voiceRoomStore.ts` | UI state |
| `MicControls.tsx`, `VoiceMarks.tsx`, `Boardroom.tsx`, `theater.ts`, `videoTexture.ts` | HUD pill, rings and bubbles, the boardroom display |

## Tokens

1. Client sends `{ t: "lk-ticket" }` on the presence socket.
2. `OfficeRoom` answers with 128 random bits, single use, 60 s, tied to that connection.
3. Client calls `POST /livekit/token { code, ticket }`.
4. Worker calls `redeemTicket` on the room. It returns `{ id, name }` only if that connection is still open.
5. Worker mints the token and returns `{ url, token }`.

```ts
const at = new AccessToken(keys.key, keys.secret, { identity: who.id, name: who.name, ttl: "10m" });
at.addGrant({
  roomJoin: true, room: code, canPublish: true,
  canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  canSubscribe: true, canPublishData: false,
});
```

- Always pass the key and secret, so the SDK never reads `process.env`. It runs in Workers with no `nodejs_compat`.
- Always set `ttl`. The SDK default is 6 hours. TTL only gates the first connect; LiveKit refreshes tokens for connected clients every 5 minutes.
- Omitted grants are granted. Set every grant on purpose. `canPublishData` is `false` because nothing uses data messages.
- Secrets: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Locally in `server/.dev.vars` (template `server/.dev.vars.example`). Deployed: `cd server && pnpm wrangler secret put <NAME>`. Missing keys answer 503 `no-voice`, and the page says voice is not set up.

## Client patterns to keep

- **Connect only for company.** `linkStep` connects when someone hearable is within 10 m (2 m before audible, to hide join time). It drops 30 s after the last company. Walking into the boardroom connects; alone there for 30 s drops and stays off until someone comes. Never connect for nobody. This is what keeps us inside the free minutes.
- **No auto-subscribe.** `room.connect(url, token, { autoSubscribe: false })`. Each 10 Hz tick calls `setSubscribed` per publication from the hearing result.
- **Room options:** `webAudioMix: true` (volume through a `GainNode`), `dynacast: true`, `adaptiveStream: false` (video goes to Three.js `VideoTexture`s, not on-page elements), camera capture at h360 with a simulcast h180 layer.
- **Hearing.** Subscribe at 8 m, keep until 9 m (dead band). Gain 1 up to 2 m, then `1 - smoothstep(2, 8, d)`. Gain changes eased over 150 ms to avoid clicks. In the boardroom everyone inside hears everyone at gain 1; one inside and one out hear nothing.
- **Cameras.** At most 8, nearest first, at `VideoQuality.LOW`. Camera off by default.
- **Mic.** Starts muted. Published on the first unmute: `getUserMedia` inside the click, then `setMicrophoneEnabled`. Mute key is `X` (`M` is the map).
- **Mute marks come from LiveKit**, not presence. No mic publication or a muted one shows the muted mark.
- **Agent voice.** When the Gemini Live voice (`hub/voice/voiceStore.ts`) is on, the LiveKit mic is muted, then restored.
- **Autoplay.** On `AudioPlaybackStatusChanged` with `!room.canPlaybackAudio`, show "Click anywhere to hear people". The next `pointerdown` calls `room.startAudio()`.
- **Reconnect.** The SDK retries on its own (`Reconnecting`, `Reconnected`). After `Disconnected` while still wanted: new ticket, new token, backoff 1 s doubling to 15 s. A presence-socket blip leaves the call alone. Leaving the office ends it.

## Screen share (boardroom only)

1. In the click handler, if someone else holds the lock, say who and stop.
2. Call `navigator.mediaDevices.getDisplayMedia(...)` **before any await**.
3. Then send `screen-claim`. The room grants it only if free and the sender is on HQ level 27.
4. Refused: stop the track, say who is sharing. Granted: `publishTrack(track, { source: Track.Source.ScreenShare, simulcast: false, videoEncoding: { maxBitrate: 1_000_000, maxFramerate: 15 } })`, capture 1280 x 720, `contentHint = "detail"`.
5. Viewers subscribe only to the holder's share, and only while inside the boardroom. Walking out of the room stops your own share. The room releases the lock when the holder leaves the floor or the office.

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
- Any new feature that keeps people connected longer, adds video, or raises bitrates needs a budget line first.

## Best practices from the docs, for next time

- Keep token TTL at 10 minutes or less. To kick someone for good, call `RemoveParticipant` (server API); a short TTL limits a revoked token's reuse.
- Do not put personal data in identity or room name. LiveKit keeps both in its logs. Our identity is a random presence id. **Open point:** the room name is the invite code, which is the office's only secret, so it shows in LiveKit Cloud logs and the dashboard. Hashing it (for example SHA-256 of the code) for the room name would fix that. Not done.
- Use selective subscription for scale; we already do.

## Testing

- No test calls LiveKit. Fake keys sit in `server/vitest.config.ts` `miniflare.bindings`. Token tests decode the JWT with `TokenVerifier` and check room, identity and grants.
- `hearing.ts` and `mix.ts` are pure, tested with vitest and fast-check.
- Real check by hand: `wrangler dev` with `server/.dev.vars`; a minted token passed LiveKit Cloud's `/rtc/validate`. Headless Chrome with fake media devices covered talk, fade by distance, idle drop, cameras, boardroom and share.
- The in-dashboard browser pane blocks microphones. Use headless Chrome with fake devices instead.
- `debugVoice()` in the console shows gains, subscriptions and the link state.

## Not verified yet

- Three real people, and hearing by ear.
- The Mac app's WKWebView with a real mic, a real camera, and a published share through the macOS picker.
- The HUD pill and boardroom sign in the Halloween theme.

## Do not

- Do not put LiveKit secrets in `web/`, the Mac app, `wrangler.jsonc` `vars`, or the repo.
- Do not mint a token without a live ticket from the office room.
- Do not turn on `autoSubscribe`, and do not connect while alone.
- Do not put an `await` before `getDisplayMedia` in the share click.
- Do not add the LiveKit Swift SDK unless the web share breaks.
- Do not enable data messages or send agent data over LiveKit without deciding it first.

## Useful pages

`frontends/authentication/tokens` · `transport/media/subscribe` · `deploy/admin/quotas-and-limits` · `intro/basics/rooms-participants-tracks/participants` · `intro/basics/rooms-participants-tracks/webhooks-events`. All at `https://docs.livekit.io/<path>.md`. Pricing: https://livekit.com/pricing .
