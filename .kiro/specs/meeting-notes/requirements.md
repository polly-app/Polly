# Requirements Document

## Introduction

Phase 6 of `docs/plans/meeting-floor.md`. While the agent is in a meeting, what people say becomes captions for the host's record. At the end the agent writes the meeting notes (summary, decisions, action items with owners) as a space the host keeps. Action items can become tasks for the host's agents, one at a time, after the host's OK. Past meetings are listed in the tablet. The host can show the agent a still of a shared screen.

Builds on `meeting-agent` (record, bridge, meeting session, `write_notes`), `meeting-agent-voice`, `meeting-screens` and `spaces`.

**Terms.**
- Caption: one line of speech: speaker, text, time.
- Notes: the agent's end-of-meeting write-up, saved as a space "Meeting notes: <Title>".
- Meeting record: the host backend's file for one meeting (`meeting-agent`).

## Requirements

### 0. Spike: where speech-to-text runs

1. A spike SHALL compare: **A**, each person's page captions their own mic on the device (Web Speech API in WKWebView and in Chrome and Safari), and **B**, the host's backend transcribes each person's LiveKit track (a speech model or service on the host's side, through the host's page).
2. It SHALL measure, for each: does it work in the Mac app and a browser guest, language support, cost per meeting hour, and the extra data each path moves.
3. It SHALL pick one and write the choice into the design before task 2. If A needs it, the Mac app SHALL add the speech recognition permission (`Info.plist`, `NSSpeechRecognitionUsageDescription`).

### 1. Captions

1. While the agent is in, the meeting header SHALL say "Transcript on".
2. Each caption SHALL keep the speaker, the text (at most 500 characters) and the time.
3. Caption lines SHALL go to the host only, through the office room. A host setting "Live captions for everyone" SHALL also show them to everyone.
4. Each person SHALL be able to stop captions from their own mic ("Stop my captions"). Stopped, nothing of theirs SHALL be captioned.
5. Captions SHALL be rate-limited per person.
6. Captions SHALL reach the agent's `meeting_context()` as the recent transcript.

### 2. Notes

1. At the end of a meeting with an agent, the agent SHALL write the notes: summary, decisions, and action items with owners and due dates, from the transcript, the chat, the boards and its notes draft.
2. The notes SHALL be saved as a space, "Meeting notes: <Title>", kept by the host.
3. Guests present at the end SHALL see the notes before they leave and SHALL be able to download them as Markdown.
4. The meeting SHALL wait up to 60 s for the notes after the host ends it; people may leave meanwhile.

### 3. Action items

1. Each action item SHALL have a "Make a task" button for the host, naming one of the host's agents.
2. A task SHALL be made only after the host's OK, one item at a time. It SHALL be sent to that agent as a normal chat message.

### 4. Past meetings

1. The tablet's Meetings section SHALL list "Past meetings": title, date, who came, and a link to the notes.
2. A past meeting SHALL open its record: brief, attachments list, transcript, chat, boards and notes.
3. The host SHALL be able to delete a past meeting's record.

### 5. Show the agent this screen

1. On a screen with a share, the host's screen menu SHALL have "Show the agent this screen".
2. It SHALL take one still of the shared video on the host's page and give it to the meeting session as an image. Nothing SHALL be sent without that press.
3. The chat SHALL note "<Host> showed the agent screen <n>".

### 6. Privacy and limits

1. Captions SHALL never be stored by the Worker. The office room SHALL only pass them on.
2. Records SHALL stay on the host's Mac under `~/Library/Application Support/Polly/meetings/`.
3. Tests SHALL need no real key (`POLLY_PRACTICE_HARNESS=1`, `POLLY_VOICE_FAKE=1`, a fake caption source).
