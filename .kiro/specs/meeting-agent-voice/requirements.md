# Requirements Document

## Introduction

Phase 5 of `docs/plans/meeting-floor.md`. People talk to the meeting agent out loud: hold **T** while seated, ask, let go. The question is heard by the room, the host's voice session (Gemini Live, `chief/voice.py`) hears it from the talker's LiveKit track, passes real work to the agent's meeting session, and the answer is spoken in the room as one more LiveKit track named `agent`.

Builds on `meeting-agent` (the meeting session, the bridge, the chat), `meetings` (hall voice, discs) and the existing voice layer (`chief/voice.py`, `web/src/office/hub/voice/`).

**Out of scope:** captions and the general transcript (`meeting-notes`).

**Terms.**
- Agent floor: the right to talk to the agent, held by one person at a time, kept in the office room.
- Meeting voice: a voice session on the host's backend in meeting mode.
- Agent track: the meeting voice's speech, published by the host's page to LiveKit under the name `agent`.

## Requirements

### 0. Spike first

1. Before building, a spike SHALL answer, in WKWebView on macOS 26 and in Chrome: (a) can the host publish a second audio track under the current token grant, and with which source; (b) can the host's page take a remote LiveKit audio track, turn it into 16 kHz PCM and feed it to `/voice`; (c) does the hold key work while the pointer is locked in the seated view.
2. If (a) needs a token change, the spike SHALL name the smallest grant change, and the change SHALL keep `canPublishData: false`.
3. The findings SHALL be written into this spec's design before task 2.

### 1. Hold T to ask

**User story:** As someone at the table, I want to hold a key and ask the agent out loud, so asking is as quick as talking to a person.

1. While seated in a meeting with an agent, holding T (or holding the agent button in the meeting panel) SHALL claim the agent floor.
2. If someone else holds it, the HUD SHALL say "<Name> is talking to <Agent>" and nothing else SHALL happen.
3. While held: my mic SHALL be live in the room (unmuted if I was muted, muted again on release); my disc's rim SHALL turn the agent's colour; the agent SHALL turn to me and show "Listening to <Name>".
4. Letting go SHALL end the question and release the floor. The agent SHALL show "Thinking".
5. The floor SHALL be released by the room if the holder disconnects, leaves the hall, or holds it more than 60 s.
6. T outside a meeting seat SHALL keep its current job (talk to the nearby agent or the Chief, `hubKeys.ts`). Seated in a meeting, T SHALL be hold-to-ask instead; the old toggle SHALL not fire. Settings' keys list SHALL show both.
7. Who may ask SHALL follow the host's "Who can ask the agent" setting from `meeting-agent`.

### 2. The question reaches the agent

1. The host's page SHALL feed the floor holder's LiveKit mic track into the meeting voice. When the host holds T, the host's own mic SHALL go in.
2. No person SHALL upload their voice a second time.
3. This SHALL work when the talker is a guest in a browser.
4. The meeting voice's `tell_agent` SHALL send work to the agent's meeting session, not its main chat.

### 3. The answer in the room

1. The host's page SHALL publish the meeting voice's speech as an audio track named `agent`.
2. Everyone present in the hall SHALL hear it at full meeting volume, placed at the agent's seat. People outside the hall SHALL not.
3. The agent's name tag SHALL light while it speaks.
4. For longer work, the voice SHALL say a short line first ("Putting a timeline on screen 2"), call `tell_agent`, and give a one- or two-sentence wrap-up when it is done. Long output SHALL never be read aloud.
5. Holding T while the agent speaks SHALL cut it off (`voice.interrupted`).

### 4. What the meeting voice is told

1. The brief, who's here, who is talking now, and what each screen shows.
2. That everything it says is heard by everyone, and that it uses only what the host attached.

### 5. Transcripts, cost and keys

1. Each exchange SHALL be written into the meeting chat as "<Name> to <Agent>: …" and "<Agent>: …", from the voice session's own transcripts.
2. The meeting voice SHALL use the host's Gemini key. It SHALL open once the agent is in with a voice, ahead of the first ask, and close after 5 minutes quiet (nobody holding T, nothing being said).
3. With no key, the T hint SHALL say "Agent voice needs a Gemini key in the host's Settings", and typed asks SHALL still work.
4. In a meeting, the mic SHALL stay live while the agent listens (outside meetings agent voice mutes the LiveKit mic; that rule SHALL not apply here).
5. `POLLY_VOICE_FAKE=1` SHALL cover the meeting voice in tests.
