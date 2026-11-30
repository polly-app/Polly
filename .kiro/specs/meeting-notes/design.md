# Design: Meeting notes

## Overview

```
speech ──► caption source (A: each page, B: host) ──► office room ──► host's page ──► POST /meetings/{id}/captions
meeting end ──► meeting session writes notes ──► spaces store (host) ──► notes to people present
```

## Spike (task 1)

| | A: on each device | B: on the host |
| --- | --- | --- |
| How | `webkitSpeechRecognition` on the page, own mic | host's page pipes each person's LiveKit track to the backend; a speech service transcribes |
| Speaker | known | known (one stream per track) |
| Works for | depends on the Web Speech API in WKWebView and each browser | anyone |
| Cost | none | per audio minute on the host's key |
| Data moved | text only, through the room | audio to the speech service |
| Unknowns | WKWebView support and permission, on-device vs Apple's servers | which service; Gemini Live input transcription is a candidate since the key exists |

Choice and numbers go here before task 2.

## Spike findings

Run on 24 Nov 2026, macOS 27.0, Google Chrome 157, WebKit of macOS 27, a 7 s spoken WAV
(`say`, 16 kHz mono) as the fake mic. Pages served from `localhost`.

**A: each page captions its own mic (Web Speech API).**

| Where | Result |
| --- | --- |
| Chrome 157, `start()` with no argument (headless and windowed) | `audiostart`, then `no-speech` after 8 s: the recognizer opens its own capture and never hears the call's mic. |
| Chrome 157, `start(micTrack)` (the getUserMedia track, RMS 0.21) | Works: one final result after 25 s, rough ("let's meet you the lunch clan" for "let's review the launch plan"). Audio goes to Google's speech servers (`available({processLocally:false})` = `available`). |
| Chrome 157, on device (`processLocally: true`) | `downloadable`; `install()` refuses without a click ("Requires sticky activation"), and after a click the model download had not finished in 170 s. |
| WKWebView (the Mac app's setup, offscreen) | `webkitSpeechRecognition` exists and `start()` goes to Apple's Speech framework: a host app without `NSSpeechRecognitionUsageDescription` is killed by TCC at once (crash report: "attempted to access privacy-sensitive data without a usage description"). With the key it needs a second system prompt (Speech Recognition) beside the microphone one, per person. WebKit's `start()` takes no track, so it opens the mic a second time beside LiveKit's. Not run past the prompts (they need the user's answer). |
| Safari | Same WebKit as WKWebView; not driven (safaridriver needs a Safari setting changed). |
| Firefox | No `SpeechRecognition` (documented; not installed here). |

Languages: one `lang` per recognizer, set by each page; Chrome's server list and Apple's
SFSpeechRecognizer locales (about 60) differ. Cost to the host: none. Data through the room: text
only, about 60 KB per meeting hour of speech.

**B: the host's backend transcribes each person's LiveKit track.** The host's page already taps a
person's LiveKit mic and downsamples it to 16 kHz PCM for the meeting voice (`lkSession.micTrack`,
`hub/voice/pcm.createDownsampler`). For captions it cuts each mic into spoken segments (an energy
gate, 0.4 to 15 s), and sends each to its own backend, which asks a Gemini Flash-Lite model for the
words (one `generateContent` call with the WAV; Gemini Live is not needed for text).

| | Measure |
| --- | --- |
| Mac app (host) | Works with what is there: no new permission, the mic is LiveKit's. Needs the host's Gemini key or Vertex project (the voice's Settings), as the agent's voice does. |
| Browser guest | Works for every browser that is in the call (Firefox too): nothing runs on the guest's page. |
| Languages | Gemini's audio understanding (100+ languages), detected per segment; no setting. |
| Cost per meeting hour | Audio is 25 tokens a second: 90,000 tokens per hour of speech. Gemini 3.5 Flash-Lite at $0.30 per million input tokens is $0.027, plus the short prompt per segment and about 12,000 output tokens: about $0.03 to $0.06 per hour of speech, whoever speaks. Gemini Live (native audio, $3.00 per million audio tokens) would be ten times that. Prices from ai.google.dev/gemini-api/docs/pricing, 24 Nov 2026. |
| Data moved | Voiced audio only: 32 KB/s of 16-bit PCM per person speaking, from the host's page to its own backend (on the same Mac) and from there to Google, about 115 MB per hour of speech. Text through the room: the same as A. |
| Not measured | The real model's accuracy and latency (no key here). Tests and the end-to-end run use a fake transcriber. |

**Choice: B.** It works for every guest in any browser, adds no permission prompt and no crash risk
to the Mac app, captions exactly the call's mic (a muted person is not heard), keeps one model and
language detection for the whole meeting, and the host pays a few cents an hour on the key the
agent's voice already uses. A would caption nobody in Firefox, would send Chrome users' audio to
Google anyway, and would need two system prompts per Mac app user. So the Mac app gets no
`NSSpeechRecognitionUsageDescription` (task 2.4 is not needed), and no page may call
`webkitSpeechRecognition` in the Mac app.

How B fits the messages below: the host's page sends `caption { speaker, text, at }` for each
segment it heard, the room checks that the speaker is present and has not stopped captions and
paces them, and sends `caption-line` back to the host (and to everyone with live captions on); the
host's page writes each line to its backend. The holder of the agent floor is not captioned while
they hold it: the meeting voice already writes what they say into the record (`voice: true` chat
lines), so the transcript reads both. Who stopped captions is kept in the meeting view
(`noCaptions`), so the host's page never sends their audio anywhere.

## Messages (`web/src/shared/net/meetingNotes.ts`, room rules in `server/src/meeting.ts`)

| Message | From | Rule |
| --- | --- | --- |
| `caption { speaker, text, at }` | host (B) | ≤ 500 chars; 2 a second per speaker; dropped for someone who stopped captions or is not present, and while no agent is in or the transcript is off (`captionVerdict`) |
| `caption-line { speaker, name, text, at }` | server | to host; to all present with live captions on |
| `caption-stop { on }` | person | kept in the meeting view as `noCaptions` (person ids) |
| `meeting-notes { title, notes }` | host | ≤ 64 KB Markdown; sent as `meeting-notes { title, notes, by }` to the host and everyone present at the end who is still in the office; then the meeting ends |
| `agent-shown { screen }` | host | the room writes "<Host> showed the agent screen <n>" into the chat |

The room keeps none of these in storage.

## Backend (`meetings/`)

- `POST /meetings/{id}/hear` (host page): one spoken segment (16 kHz PCM, at most 15 s) to words with one Gemini call (`captions.py`); nothing is kept.
- `POST /meetings/{id}/captions` (host page): appends to the record's transcript; the last ~10 minutes feed `meeting_context()`.
- On `POST /meetings/{id}/end`: one more turn to the meeting session asking for the notes in a fixed Markdown shape (Summary, Decisions, Action items as `- [ ] owner: text (due)`), with a 60 s limit. The text is saved as a space through `spaces/service.py` (id `meeting-<id>`, title "Meeting notes: <Title>") and kept in the record. On timeout the notes draft from `write_notes` is used; with no draft, plain notes are made from the record (`notes.fallback`).
- `POST /meetings/{id}/actions/{n}/task { agentId }`: sends the item to that agent as a chat message. Host only (it is the backend's own token).
- `GET /meetings?past=1`, `DELETE /meetings/{id}`, `GET /meetings/{id}/boards/{boardId}` (a past board's page).
- Show this screen: `POST /meetings/{id}/still` with a JPEG (≤ 1 MB) taken from the share's `<video>` on a canvas; passed to the meeting session as an ACP image content block. Checked against the harness's prompt capabilities; a harness without images gets "<Agent> can't see images: its harness takes text only".

## Web

| File | Job |
| --- | --- |
| `meeting/captions.ts`, `meeting/captionSegments.ts` | The chosen source (B): taps each present person's mic, cuts segments, `POST /hear`, sends `caption` |
| `meeting/agentBridge.ts` | Host: `caption-line` → backend; notes → `meeting-notes` |
| `meeting/NotesCard.tsx`, `meeting/NotesView.tsx` | Notes view for people present; Download (a Markdown blob) |
| `meeting/PastMeetings.tsx` | List and record view in the Meetings section |
| `meeting/screenActions.ts`, `meeting/stillShot.ts` | Host's "Show the agent this screen" |
| `meeting/MeetingPanel.tsx` | "Transcript on" header, Stop my captions |

## Testing

- Room: captions pass through and are not stored; stop flag; rate limit; notes to present people.
- Backend: captions append; end writes a notes space with the practice agent; timeout falls back to the draft; action item to a task; past list and delete; still refused for a harness without images.
- Web: caption source behind an interface with a fake.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Messages in `web/src/shared/net/meeting.ts` -> in `web/src/shared/net/meetingNotes.ts`.
- `caption { text, at }` from each person (A) -> `caption { speaker, text, at }` from the host only (B), also checked for presence, agent and transcript. `web/src/shared/net/meetingNotes.ts`
- `caption-line` gained `name`. `web/src/shared/net/meetingNotes.ts`
- `caption-stop` as a per socket flag -> `noCaptions` in the meeting view. `server/src/meeting.ts`
- `meeting-notes { notes }` to all present -> `{ title, notes }`, sent with `by` to the host and those present at the end. `server/src/meeting.ts`
- Added the built `agent-shown { screen }` for the chat note. `web/src/shared/net/meetingNotes.ts`
- Added the built `POST /meetings/{id}/hear` (segment to words) and `GET /meetings/{id}/boards/{boardId}`. `backend/src/polly_backend/meetings/routes.py`, `captions.py`
- Notes space owner "the host's office" -> space id `meeting-<id>`; with no draft, notes made from the record. `backend/src/polly_backend/meetings/service.py`, `wiring.py`
- "This agent can't see images" -> "<Agent> can't see images: its harness takes text only". `backend/src/polly_backend/meetings/service.py`
- `meeting/captions.ts` alone -> with `captionSegments.ts`. `web/src/office/meeting/`
- `NotesCard.tsx` alone -> with `NotesView.tsx`. `web/src/office/meeting/`
- `meeting/ScreenMenu.tsx` -> `screenActions.ts` and `stillShot.ts`. `web/src/office/meeting/`
- Live captions shown by `MeetingPanel.tsx` -> by `NotesCard.tsx` (over the dock). `web/src/office/meeting/NotesCard.tsx`
- Task 2.4 (Mac app permission) was ticked -> unticked: option B was chosen, so it was not built.
