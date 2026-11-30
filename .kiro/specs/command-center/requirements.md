# Requirements Document

> Superseded by stage2-command-center. Kept for history; see "Changed from plan" in design.md.

## Introduction

This stage builds on real agents from `agents-one-real-agent`. The user gets their own tablet. One key opens it from anywhere, and it also sits on the user's office desk. It has three tabs: People, Needs you, and Chief of Staff. Map and Teams are left as empty slots. The Chief of Staff is a permanent agent that can create, brief and remove other agents when asked. Voice is added: a live voice layer (Gemini Live API) sits between the user and an agent like an interpreter. It passes on what the user says and speaks a short version of the reply. Long output stays on screen.

**Terms.** Command tablet: the user's own tablet. Chief: the Chief of Staff agent. Ask: an approval or a question from an agent. Standing agent: the agent whose desk the user is at.

## Requirements

### 1. Command tablet

1. One key SHALL open the command tablet from anywhere in the office. The default key is chosen in design and SHALL NOT clash with existing keys. Pressing it again or Esc SHALL close it.
2. The tablet SHALL also exist as a prop on the user's office desk. Clicking it SHALL open the same tablet.
3. Opening SHALL take under 1 second. With reduced motion on, it SHALL cross-fade.
4. The tablet SHALL work in both themes, use brand tokens only and be keyboard first.
5. The tablet SHALL have tabs: People, Needs you, Chief. Map and Teams SHALL be empty slots that show "Coming soon" and are not focusable.
6. WHILE the user types in a text field, the open key SHALL NOT close the tablet.

### 2. People tab

1. The tab SHALL show one live card per agent with name, look, state and current task.
2. Agents that need the user SHALL come first, then stuck, then working, then idle, then offline. Ties sort by name.
3. A card SHALL update within 1 second of a state change.
4. Selecting a card and pressing Enter SHALL open that agent's chat, or the user MAY jump to its desk.
5. The tab SHALL show a clear empty state when there are no agents.

### 3. Needs you tab

1. The tab SHALL list every open ask from all agents, oldest first.
2. The user SHALL answer inline by keyboard: allow, deny, or type an answer. No mouse is required.
3. The tab title SHALL show a count badge of open asks. The badge SHALL be visible when the tablet is closed (on the desk tablet and in the app bar).
4. WHEN an ask is answered, it SHALL leave the list and the badge SHALL drop at once.
5. IF an ask closes elsewhere (for example in the agent's own chat), it SHALL leave this list too.
6. Each row SHALL show which agent asks and what it wants, in plain words.

### 4. Chief of Staff

1. The Chief SHALL exist in every user's office and SHALL NOT be fired or hired through the normal dialogs.
2. The Chief SHALL have its own desk, look and name. The user MAY change its harness.
3. The Chief tab SHALL be a chat with the Chief, with the same features as an agent chat.
4. WHEN asked, the Chief SHALL be able to create an agent (name, look, harness, instructions), brief an existing agent (send it a message), and remove an agent.
5. Removing an agent through the Chief SHALL need the user to confirm in the tablet. The Chief SHALL NOT remove an agent on its own.
6. The Chief SHALL be able to list agents and their states.
7. The Chief's tools SHALL be limited to these actions. It SHALL NOT get file or shell power from Polly beyond its harness.
8. Every action the Chief takes SHALL show as a line in its chat.

### 5. Voice

1. Voice SHALL use the Gemini Live API through the backend.
2. The user SHALL be able to start and stop voice with one key, and by a button.
3. Voice SHALL pass on what the user says to the target agent as text.
4. Voice SHALL speak a short version of the agent's reply. Long output (code, long lists, file contents) SHALL stay on screen and voice SHALL say it is there.
5. The target SHALL be the Chief when the command tablet is open on the Chief tab, and the standing agent when the user is at an agent's desk.
6. The screen SHALL show who the user is talking to and a live transcript.
7. WHEN the user speaks while the voice replies, the voice SHALL stop (barge in).
8. IF the API key is missing, voice SHALL be off and the screen SHALL say how to add it.
9. IF the voice link drops, the app SHALL say so, keep the text chat working and let the user retry.
10. The microphone permission SHALL be asked only when the user first starts voice. If denied, voice SHALL stay off and say why.
11. Voice SHALL NOT send an ask answer (allow or deny) unless the user says it clearly and the screen shows it. Design SHALL choose the exact rule.

### 6. Settings

1. The Gemini API key SHALL be entered in settings.
2. The key SHALL be stored in the macOS Keychain, SHALL NOT be written to logs or plain files, and SHALL be shown masked.
3. The user SHALL be able to remove the key.
4. The backend SHALL get the key without it appearing in process arguments.

### 7. Quality

1. The command tablet and chat SHALL NOT break in a plain browser. Without the backend, they SHALL show an offline notice. Voice SHALL be off there.
2. The backend SHALL stay on `127.0.0.1` and token-protected.
3. All new text SHALL be plain language.
