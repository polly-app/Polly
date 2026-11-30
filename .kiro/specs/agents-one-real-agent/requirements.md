# Requirements Document

> Superseded by stage1-one-real-agent. Kept for history; see "Changed from plan" in design.md.

## Introduction

Polly is a 3D office where AI agents work as staff. This stage makes one agent real. The backend starts an existing CLI agent (Claude Code, Kiro, Codex) over the Agent Client Protocol (ACP), sends it a message and streams the reply. The user gets a flat chat screen. Each running agent is a character at a desk, and its body language shows its state. A tablet on every desk zooms the camera into that agent's chat. The user can hire and fire agents, and staff survive an app restart.

Later stages build on this one: `command-center` (the user's own tablet, the Chief of Staff, voice) and `teams-and-floors`. Nothing here depends on them.

**Terms.** Agent: one hired staff member. Harness: the CLI that powers it (see `backend/src/polly_backend/harnesses.py`). Session: one running ACP conversation. State: one of working, needs you, stuck, idle, offline.

## Requirements

### 1. Run a real agent

1. WHEN the user sends a message to an agent, the backend SHALL start that agent's harness over ACP if it is not running, and send the message.
2. The backend SHALL stream the reply to the app as it arrives, not after it ends.
3. IF the office's harness is missing or not set up, the agent SHALL show as offline with one line saying what to do ("Open Settings, Agent harness.") and the app SHALL NOT crash.
4. IF the harness fails or exits during a turn, the agent SHALL move to stuck and the chat SHALL show why in one line, as a failed step.
5. The user SHALL be able to clear an agent's chat, which ends its session so the next message starts a new one, and SHALL see earlier messages of the current session after an app restart.

### 2. Chat screen

1. The chat screen SHALL show messages, step-by-step activity (for example "Reading file", "Running command"), files the agent made or changed, and a stop button.
2. The stop button SHALL cancel the current turn within 2 seconds and return the agent to idle.
3. The user SHALL be able to send a message with Enter and add a new line with Shift+Enter.
4. WHEN a turn is running, a second message SHALL queue and send after the turn ends.
5. Files the agent made SHALL appear as rows beside the chat, with the folder they are in. (Not built) Clicking a row to reveal it in Finder.

### 3. Permissions

1. WHEN the agent asks permission, it SHALL pause until the user chooses allow or deny. Allow once and deny once are required. Allow always MAY be added in design.
2. The ask SHALL show what the agent wants to do in plain words.
3. WHILE an ask is open, the agent state SHALL be needs you.
4. IF the app closes with an ask open, the ask SHALL be cancelled. The agent SHALL NOT continue on its own.

### 4. Agents at desks

1. Each running agent SHALL be a character at a desk in the office.
2. The body language SHALL show the state: working (seated at the desk, three dots), needs you (stands by the desk and waves, yellow `!`), stuck (stands by the desk on the phone, `?`), idle (seated at the desk), offline (seated and still, grey dash).
3. A state change SHALL show in the office within 1 second.
4. An agent is stuck WHEN a turn ends in an error. (Not built) Stuck WHEN the harness makes no progress for 120 seconds during a turn, with the time as a setting.
5. Characters SHALL keep the look the user chose when hiring.

### 5. Tablet and camera

1. Every desk SHALL have a tablet.
2. Clicking the tablet SHALL zoom the camera into that agent's chat screen, and the chat SHALL be ready to type.
3. Esc SHALL zoom the camera back to where it was.
4. The zoom SHALL take under 1 second. With reduced motion on, it SHALL cross-fade.
5. IF the user clicks away or closes the window mid-zoom, the camera SHALL end in a valid place.

### 6. Hire and fire

1. The user SHALL be able to hire an agent from the Marketplace or by asking the Chief of Staff. Name, look and instructions are changed on its profile.
2. (Removed: every agent runs on the office's one harness, chosen in Settings, Agent harness) The harness list SHALL show only installed CLIs as choosable and SHALL show the others as not installed.
3. A new agent SHALL get a free desk and appear within 2 seconds.
4. The user SHALL be able to let an agent go from its profile. The app SHALL ask to confirm, stop its session and free its desk.
5. Name SHALL be required. (Not built) Names unique among staff.
6. Instructions SHALL be passed to the harness as its starting guidance.

### 7. Staff survive restart

1. Name, look, harness, instructions and desk SHALL be saved on disk.
2. After a restart, every saved agent SHALL be back at its desk as idle (offline when the office's harness is not set up) without starting a process.
3. A process SHALL start only when the user sends a message.
4. IF the saved file is damaged, the app SHALL load the entries it can read and skip the rest; a file it cannot read at all starts with no staff. (Not built) Keeping a copy of the damaged file and telling the user.

### 8. Quality

1. Everything SHALL work in both themes and use brand tokens only.
2. The office page and chat screen SHALL NOT break in a plain browser. Without the backend, they SHALL show an offline notice.
3. The backend SHALL stay bound to `127.0.0.1` and token-protected. New routes SHALL use `require_token`. The WebSocket SHALL use the token.
4. Child processes SHALL end when the backend ends. A fired or stopped agent SHALL leave no process behind.
5. Secrets and chat text SHALL NOT go into logs.
6. Claude Code, Kiro and Codex SHALL work. Other harnesses in the catalog MAY be listed and marked experimental.
