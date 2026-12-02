# Requirements Document

## Introduction

Private Intelligence is a mode of the notch companion that runs entirely on the Mac. The user downloads one assistant model and one memory search model. Each night Polly builds a memory of the user's work from the sources they turn on. During the day that memory serves three things: **Ask at the notch** (hover, type, Polly does it), **Fill with triple Control** (Polly drafts what belongs in the focused text field; nothing is sent) and **Suggestions** (the existing proactive cards, answered by the local model with the memory behind them).

No voice, no harness, no Gemini and no network while the mode is on. Everything the mode reads, stores and generates stays on the Mac.

Out of scope: voice in this mode, sync of the memory between Macs, cloud models, sources beyond the seven listed in requirement 5, a model the user brings from outside the shipped manifest.

Builds on `notch-companion` (hotkey tap, proactive monitor, suggestion gate, adapters, `computer.act`, risk table, overlay, settings and consent).

**Terms.**
- Mode: Private Intelligence, on or off.
- Assistant model: the local instruct model (Gemma-class, 4-bit, run with MLX).
- Search model: the local embedding model used for memory search.
- Memory: the encrypted store `companion/local/memory.db` and what is in it.
- Source: one kind of the user's data the memory may read (Mail, Calendar, Contacts, Notes, Messages, Folders, Screenshots).
- Build: one run that reads new items from the sources and updates the memory.
- Fill: the draft for the focused field, made on triple Control.
- Ask box: the text box under the notch.

**Owner decisions this spec carries (from the plan).**
- D1. The companion's hard rule 3 (screen text never on disk) gets one more exception: the memory, only from sources the user turned on, only encrypted. Screen text read for the ask box, the fill and suggestions still never goes to disk.
- D2. Inside the mode, three Control taps mean Fill, and a Control + Fn hold opens the ask box (there is no voice in the mode). Outside the mode both keep their current meaning (hands-free toggle, talk).
- D3. Accepting a fill is the user's own key press (Tab), so it needs no Allow card and not "Let Polly use my Mac". The app inserts the draft itself after its own checks; no model output can trigger an insert without that press.
- D4. The mode is additive. With it off, the companion, its voice, the brain on the harness, suggestions, the office and every harness behave exactly as before.

## Requirements

### 1. The mode switch and its consent

**User story:** As the user, I want one switch for Private Intelligence, so I know when Polly works only on my Mac.

1. Settings › Companion SHALL have a **Private Intelligence** group with one switch.
2. Turning it on the first time SHALL open the setup card (requirement 2) and its own consent, separate from the companion consent.
3. The switch SHALL stay off until both models are downloaded and verified (requirement 3).
4. The mode SHALL need the companion on. Turning the companion off SHALL also stop the mode; every new route and socket SHALL sit behind `require_companion_on`.
5. While the mode is on, the backend SHALL start no harness for the companion and open no Gemini Live session.
6. Turning the mode off SHALL offer to delete the models and the memory. "Delete my companion data" SHALL delete both.
7. The group's status line SHALL show only when something is wrong: a model missing or damaged, a source's permission withdrawn, last night's build failed.

### 2. Setup card

1. Step 1 SHALL list the two required downloads with their sizes, with one Download button and one progress bar. The same button SHALL first install the local runtime packages if they are missing, and SHALL check free disk space (the downloads plus 2 GB) before it starts.
2. The assistant model SHALL be picked for the Mac's memory from the manifest: Gemma 4 E2B (4-bit, ≈3.6 GB) under 16 GB of RAM, Gemma 4 E4B (4-bit, ≈5.2 GB) from 16 GB, Gemma 4 26B A4B (4-bit, ≈15 GB, a mixture of experts with about 4B active) from 32 GB. The search model is EmbeddingGemma 300M (4-bit, ≈0.2 GB). The recommended pick SHALL be first; the user MAY change it to any assistant model their memory allows.
3. Step 2 SHALL show the model's licence; the download SHALL NOT start until it is accepted.
4. Step 3 SHALL list the sources, all off at first. Turning one on SHALL ask for its macOS permission through the existing permission guide.
5. Step 4 SHALL say the first build runs that night and offer **Build now**.
6. The setup SHALL explain Full Disk Access before asking for it, and the mode SHALL work with Mail and Messages left off.

### 3. Models: manifest, download, repair

1. The app SHALL ship a manifest `local/models.json`: for each model its name, source repository, pinned revision, licence, minimum RAM, and every file with its size and SHA-256.
2. Downloads SHALL resume after a break and land in `companion/local/models/`.
3. A model SHALL be used only after its SHA-256 matches the manifest.
4. A missing or damaged model SHALL turn the mode off and show **Repair** in the group. It SHALL NOT fail silently.
5. Model downloads are the mode's only network use, and only during setup or Repair.

### 4. The local runtime

1. The models SHALL run in the backend through MLX (`mlx-lm` and an embedding counterpart), in an optional dependency group so the normal backend does not grow.
2. Generation SHALL use a low temperature with nucleus sampling and a repetition penalty, a fresh context for every request, and a cap on output tokens. The models SHALL load on first use and unload after 10 minutes unused.
3. `POLLY_LOCAL_FAKE=1` SHALL swap the runtime for a scripted stand-in (fixed drafts, fixed extractions), so tests and `polly-dev` never load a real model.
4. A test SHALL assert that no outbound connection is made while the mode is on.

### 5. Sources

**User story:** As the user, I want to pick what Polly may learn from, so my memory has only what I allow.

1. Each source SHALL have its own switch and a date range, default the last 90 days.
2. Sources and how they are read:

| Source | Read by | What |
| --- | --- | --- |
| Mail | backend | `~/Library/Mail` message files: sender, recipients, date, subject, plain text |
| Calendar | app (EventKit) | events, attendees, notes, from the date range to 30 days ahead, read in full each build |
| Contacts | backend | the AddressBook databases: names, emails, phones, organisation; on with Mail or Messages, used to name people |
| Notes | backend | the Notes database, plain text of each note; locked and deleted notes skipped |
| Messages | backend | `chat.db`: who, when, text (including text kept only in `attributedBody`) |
| Folders | backend | folders the user adds: text, Markdown, PDF, Word and Pages text |
| Screenshots | app (Vision) | text in the screenshot folder |

3. Sources read by the app SHALL reach the backend over the native socket (`/companion/native`).
4. Password managers, Keychain Access and every app on the deny list SHALL never be read.
5. An item that looks like a one-time code, a password reset or a card number SHALL be skipped. Junk, trash, drafts, promotions and bulk mail SHALL be skipped.
6. A database another app writes (Mail's index, `chat.db`, the Notes and AddressBook databases) SHALL be read from a snapshot taken with SQLite's backup API, never in place. Its columns SHALL be checked first; a missing column SHALL fail that source closed with a reason, never read as empty.
7. A source that cannot be read SHALL report why in the status line; it SHALL never count as having no new items.

### 6. The nightly build

1. The build SHALL run when the Mac has been idle for 10 minutes and is on power, after 1 am by default. If the last finished build is more than 20 hours old, the same idle and power rules SHALL start it at any hour.
2. It SHALL stop when the user comes back, the Mac goes on battery or its thermal state is serious, and continue at the next chance.
3. It SHALL be incremental: each source keeps a cursor, so a night reads only what is new.
4. Steps: drop items the assistant model marks as junk or sensitive; chunk and embed new items; extract people, organisations, projects, places, dates and short facts with the assistant model, each fact keeping the item it came from; link into a graph (one node per entity, merged by email, phone and name); rewrite the profiles (each person, each project, the user's own: writing style, sign-offs, common details) whose facts changed. The user's writing style SHALL come from what they sent, with quoted text removed. Facts from a group chat SHALL name whose fact it is.
5. **Build now** SHALL run it at once, with a progress bar.

### 7. Storage

1. The memory SHALL be one SQLite file, `companion/local/memory.db`. Embeddings SHALL be stored in it; search SHALL load them into memory, not into another file.
2. It SHALL be encrypted (SQLCipher) with a key kept in the Keychain.
3. Tables: `items`, `chunks`, `entities`, `edges`, `facts`, `profiles`, `cursors`.
4. No other file SHALL hold source text, screen text or memory content (D1). The existing file-scan test SHALL cover the new folder.
5. Logs SHALL never hold item text, file paths, chat ids or addresses.

### 8. Search

1. Search SHALL combine vectors over chunks and facts with the graph: entities named in the request or around the field pull in their facts, profile and one hop of neighbours.
2. Results SHALL be cut to a token budget the assistant model can take.
3. The ask box, the fill and suggestions SHALL all use this one search.

### 9. The Memory view

**User story:** As the user, I want to see and correct what Polly remembers.

1. Settings › Private Intelligence › Memory SHALL list people, projects and facts, with search.
2. Each fact SHALL show its source item, and SHALL be editable and deletable.
3. **Forget** on a person SHALL remove the person and every fact about them; they SHALL no longer appear in answers.

### 10. Ask at the notch

1. Resting the pointer on the notch for 300 ms, or a Control + Fn hold, SHALL open a text box under it. The Mac app watches the pointer (a panel that is not key gets no hover in its page).
2. The overlay panel SHALL take keys only while the box is open, stay non-activating (the app in front stays in front) and go back to click-through when it closes.
3. Enter SHALL send the request, the front app's AX snapshot and the search results to the assistant model.
4. The answer SHALL be text or actions. Actions need "Let Polly use my Mac" as today; with it off, the answer is text only and says how to turn it on. Actions SHALL be the companion's existing ones that need no network (type, click, press keys, open an app or file, guide), through `computer.act` with the risk table, the Allow card and the action log.
5. Answers SHALL show under the notch in the existing panel. Esc closes the box; Esc twice stops everything.

### 11. Fill with triple Control

**User story:** As the user, I want to tap Control three times in a text field and see a draft, so replies and forms take seconds.

1. Trigger: three Control taps within 600 ms, no other key or click between, no tap long enough to count as a hold. The counter SHALL live in `HotkeyState` (Swift) and `hotkeyState.ts`, both run on `hotkey_cases.json`.
2. While the mode is on, three taps SHALL mean Fill and SHALL NOT toggle hands-free. A Control + Fn hold SHALL open the ask box instead of the microphone (D2).
3. Context: the focused field (role, label, placeholder, current text, caret), the window title, the app and the text around the field (thread, chat history, the form's other labels). A matching adapter SHALL say what kind of field it is (reply, message, form field).
4. The draft SHALL be only the field's content, in the user's style from the profile, using facts from search.
5. A preview card SHALL show under the field. While it is up, a second, key-consuming event tap SHALL take Tab (accept), Esc (dismiss) and triple Control (redraft), and SHALL be removed when the card closes.
6. Accept SHALL read the field again in the app and insert the draft the way `type` does (accessibility first, else paste with the clipboard put back only if nothing else changed it). If the app, window or field changed, it SHALL refuse. The insert SHALL be written to the action log (D3).
10. When the focused element is not a field that takes text, or the model finds nothing to write, the card SHALL say so and nothing SHALL be inserted.
7. "Fill the form" in the ask box SHALL fill each field one by one, with a preview each.
8. The fill SHALL never run on a secure field or in a deny-listed app, never send and never press Return.
9. Fill SHALL work before any memory exists (milestone M2).

### 12. Suggestions on the local model

1. The monitor, gate, rate limits, the three card kinds and Apply SHALL stay as they are.
2. While the mode is on, the scout on the harness SHALL be replaced by the assistant model; a suggestion SHALL make no call off the Mac.
3. The prompt SHALL get the search results for the item.
4. The existing suggestion tests SHALL pass on the local path.

### 13. Look

1. Light theme first, the companion's existing card and notch styles, no status dots or pulsing pills.
2. Progress bars only during downloads and Build now.
3. The setup card and the Memory view SHALL follow the layout of the other companion settings groups.

### 14. Testing

1. Fixtures with made-up data, built by the tests in the real apps' tables and columns (`backend/tests/local_fixtures.py`): Mail's Envelope Index and `.emlx` files, a `chat.db` (with `attributedBody`), a Notes database (gzip protobuf bodies), an AddressBook database. The stand-in build reads made-up items (`memory/readers/sample.py`).
2. Unit tests: the triple-Control counter, the extraction parser, entity merging, search budgets, the checksum and Repair path, the gate on the local path, the no-network check.
3. One opt-in test with the real smallest model, run by hand, for speed and draft quality. It SHALL never be part of a test run.
