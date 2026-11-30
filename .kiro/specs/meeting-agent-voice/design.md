# Design: Meeting agent voice

## Overview

```
hold T: talker's mic ──► LiveKit ──► host's page ──► /voice?mode=meeting (Gemini Live) ──tell_agent──► meeting session
speech ──► host's page ──► LiveKit `agent` track ──► everyone in the hall
```

Only the host's page talks to the backend. Everyone else just holds the floor and talks into LiveKit, which they do anyway in the hall.

## Spike (task 1)

| Question | How to answer | Fallback |
| --- | --- | --- |
| Second audio track from the host | Publish a `MediaStreamTrack` from a `MediaStreamDestination` with `publishTrack(track, { name: "agent", source: Track.Source.Microphone })`; if a second microphone is refused, try `ScreenShareAudio` | Mint a second identity `<id>-agent` from the Worker for the host only (needs a ticket kind; a token change) |
| Remote track into `/voice` | `new MediaStreamAudioSourceNode(ctx, { mediaStream: new MediaStream([remote.mediaStreamTrack]) })` → the existing `polly-mic` worklet → `createDownsampler` → `/voice`; check in WKWebView that a remote track gives samples (not silence) when `webAudioMix` is on | Take the samples from the `GainNode` LiveKit's `webAudioMix` already creates for that participant |
| Hold key with pointer lock | `keydown`/`keyup` for `KeyT` with `repeat` ignored, plus `blur` release | Agent button only |

Findings go here before task 2.

## Spike findings

Run on 2026-11-24 against LiveKit Cloud with tokens minted exactly as `server/src/voice.ts` does (same grant, `canPublishData: false`), `livekit-client` 2.24.1, `Room({ webAudioMix: true, adaptiveStream: false, dynacast: true })`, `autoSubscribe: false`. Chrome: headless Chrome 157 (host and guest tabs, the guest on a tonal fake mic). WKWebView: an offscreen `WKWebView` on macOS 26 with the app's configuration (a default `WKWebViewConfiguration`, media granted to localhost as `WebSurface.swift` does) as the host, a headless Chrome tab as the guest.

| Question | Chrome | WKWebView | Decision |
| --- | --- | --- | --- |
| (a) Second audio track under the current grant | Both `source: Microphone` and `source: ScreenShareAudio` publish beside the mic. `source: Unknown` is refused (`insufficient permissions`): the grant is enforced | Same | **No token change.** Publish the agent as `publishTrack(track, { name: "agent", source: Track.Source.ScreenShareAudio, dtx: false, red: false })` |
| Why not `Microphone` | Works, but the receiver then has two Microphone publications for the host, and `getTrackPublication(Microphone)` / `setVolume(g)` (the hearing tick's calls) pick one of them | Same | `ScreenShareAudio` is free (shares publish no audio) and tells the agent apart by source; receivers also check the name `agent` and set its volume with `setVolume(g, Track.Source.ScreenShareAudio)` |
| (b) Remote track to 16 kHz PCM | `MediaStreamAudioSourceNode` on `new MediaStream([remote.mediaStreamTrack])` → `polly-mic` worklet → `createDownsampler(48000, 16000)`: 16,000 samples a second with real audio (RMS 0.08 to 0.17), **only while the track is also attached** (`track.attach()`, as `lkSession` already does for every subscribed audio track). Not attached: samples arrive at the full rate but are all zero | Real audio at 16,000 samples a second (RMS 0.03 to 0.19 over the fake speech) | No fallback needed. Tap the attached remote track; LiveKit's playback volume (its `GainNode`) does not change what the tap gets (checked at volume 0 and 1, alternating, in both) |
| The agent track heard | The guest subscribed to the host's `agent` publication and got the tone (RMS 0.176 for a 0.25 sine) | Same, with the WKWebView host publishing | As designed |
| Audio context without a gesture | Running (headless runs with the autoplay flag) | `new AudioContext()` starts `suspended`; `resume()` without a gesture made it `running` | The host's page makes one context for the voice bridge and resumes it on creation and again on the next pointer or key press |
| (c) Hold key | `keydown` once (`repeat: false`), repeats with `repeat: true`, one `keyup`, on a window capture listener | The same from NSEvents (key down, three repeats, key up) | `keydown` with `repeat` ignored and `keyup` for `KeyT`; release also on window `blur` and when the page is hidden |
| Pointer locked | Headless Chrome refuses `requestPointerLock` (`WrongDocumentError`), so keys under a locked pointer were not observed. The Pointer Lock spec leaves keyboard events alone | The app never locks the pointer: its look mode is native (`input.ts`, the cursor hidden and recentred by the app) | Kept the key; the agent button in the meeting panel is the fallback either way |

Not checked: a real microphone in WKWebView (the spike used tones), a locked pointer in a headed Chrome, hearing by ear.

## Office room (`web/src/shared/net/meetingAgent.ts`, room rules in `server/src/meeting.ts`)

| Message | From | Rule |
| --- | --- | --- |
| `agent-floor-claim` | present person | granted when free, an agent is in and can talk (`voice` on its face), and the ask policy allows (`floorVerdict`) |
| `agent-floor-release` | holder | |
| `agent-floor { holder \| null }` | server | to all |

The 60 s cap and the disconnect, leave-hall and agent-leaves releases ride the existing ghost alarm and presence updates (`floorNow`). No new timer. The host's `meeting-agent` carries `voice` (the host's backend has a key), kept on the agent's face.

## Backend (`chief/voice.py`)

- `/voice?token=&agentId=&mode=meeting&meetingId=`: a meeting-mode session.
- A meeting variant of the instruction (`meeting_instruction`): brief, roster, screens and the meeting rules. The page sends `voice.context { talker }` when the floor changes; the backend then sends the room and the current talker (`room_update`). The page marks turns with `voice.activity { on }`; Gemini's own voice detection is off.
- `tell_agent` takes a sender: in meeting mode `tell_meeting` calls `MeetingService.ask(meeting_id, talker_id, talker_name, instruction)` and waits for the `meeting.agent.answer` of that ask, using the same timeout and "still working" line.
- Each finished line goes to the page as `voice.line { role, text, from, name }` and into the meeting's record (`voice_line`). The page puts it into the meeting chat through the room (`agent-say { voice }` for the voice side; `agent-heard { from, text }` for the user side, shown as "<Name> to <Agent>").
- No new key handling: the key comes from `settings_store.py` as now.

## Web (`web/src/office/meeting/agentFloor.ts`, `web/src/office/meeting/agentVoiceHost.ts`)

- **Everyone:** hold T → `agent-floor-claim`; on grant, unmute (remember the old state); on release, restore and `agent-floor-release`. Seated in a meeting, `hubKeys.ts` gets `inMeetingSeat: true` and returns `none` for T so the talk toggle does not fire.
- **Host only:** on `agent-floor` with a holder, open (or reuse) the meeting `/voice` socket, send `voice.context` and `voice.activity on`; take the holder's mic track (or the host's own), pipe it into `/voice`; on release, send `voice.activity off`. Speech frames play into a `MediaStreamDestination` whose track is published as `agent`. Interrupt: a new holder while the agent speaks stops its speech at once, on the page and in the room; `voice.interrupted` also stops playback.
- **Hearing:** a track named `agent` from the host's identity is placed at the agent's seat and given gain 1 for people present in the hall, 0 for others (`agentVoiceHearing` in `hearing.ts`, a peer with id `agent` at the seat). The "agent voice mutes the LiveKit mic" rule (`agentVoiceMutes` in `voice/mix.ts`) is skipped while seated in a meeting.
- **Close:** 5 minutes (`QUIET_CLOSE_MS`) after the last activity with no holder and nothing playing, the host's page closes the `/voice` socket. Once the agent is in with a voice, the page opens it ahead of the first ask (`warm`), and again after a close.

## Budget

One extra audio track at ~32 kbps while the agent speaks, heard by up to 15: about 0.2 GB an hour of speech. Gemini cost on the host's key only while talking. Lines added to `#livekit-voice`.

## Testing

- Guards and room rules for the floor lock, including the 60 s cap via `runDurableObjectAlarm`.
- `voice.py` meeting mode with `POLLY_VOICE_FAKE=1`: instruction text, `tell_agent` routed to the meeting session.
- `hubKeys` test: T seated in a meeting returns `none`; elsewhere unchanged.
- Headless Chrome with fake media: a guest tab holds T, the host tab's fake voice answers on the `agent` track, the guest hears it.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Floor messages in `web/src/shared/net/meeting.ts` -> in `web/src/shared/net/meetingAgent.ts` (`floorVerdict`, `floorNow`).
- Floor granted when free, agent in, policy allows -> also needs the agent to have a voice (`voice` on `meeting-agent`); released too when the agent leaves. `web/src/shared/net/meetingAgent.ts`, `server/src/meeting.ts`
- Talker sent as `voice.context` text frames -> `voice.context { talker }` from the page, and the backend sends the room (`room_update`); turns marked with `voice.activity { on }`. `backend/src/polly_backend/chief/voice.py`
- `meetings.service.ask(meeting_id, text, by=talker)` -> `MeetingService.ask(meeting_id, talker_id, talker_name, instruction)` in `tell_meeting`. `backend/src/polly_backend/chief/voice.py`
- `voice.transcript` frames and a `meeting-chat` line for the user side -> `voice.line` frames, kept in the record, and `agent-heard` / `agent-say { voice }` to the room. `backend/src/polly_backend/chief/voice.py`, `web/src/office/meeting/agentVoiceHost.ts`
- `web/src/office/meeting/agentVoice.ts` -> `agentFloor.ts` (everyone) and `agentVoiceHost.ts` (host). `web/src/office/meeting/`
- End-of-turn on release -> `voice.activity off`. `web/src/office/meeting/agentVoiceHost.ts`
- Interrupt only through the voice layer's barge-in -> a new holder stops the speech at once on the page; `voice.interrupted` also stops it. `web/src/office/meeting/agentVoiceHost.ts`
- `virtual` peer in `hearing.ts` -> `agentVoiceHearing` with a peer id `agent`. `web/src/office/voice/hearing.ts`
- Mic rule in `voiceStore` -> `agentVoiceMutes` in `web/src/office/voice/mix.ts`.
- Close 30 s after the last speech -> 5 minutes (`QUIET_CLOSE_MS`), and the socket opens ahead of the first ask (`warm`). `web/src/office/meeting/agentVoiceHost.ts`
- Tag "Listening" -> "Listening to <Name>"; busy hint "<Name> is talking to the agent" -> "<Name> is talking to <Agent>". `web/src/office/meeting/agentRules.ts`
- Task 4.2 "30 s close" -> "5 min quiet close", to match. `web/src/office/meeting/agentVoiceHost.ts`
