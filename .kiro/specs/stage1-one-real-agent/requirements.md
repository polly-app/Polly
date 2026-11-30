# Requirements Document

## Introduction

Polly shows an office full of characters, but no agent actually runs. Stage 1 makes one real agent work end to end: the backend drives an existing agent CLI over the Agent Client Protocol (ACP), the user talks to it on a normal flat chat screen, approves or denies what it asks, sees its state on its character, opens the chat from a tablet on its desk, and can hire and fire staff that survive a restart.

Rule for every item: the 3D world is for seeing, real work happens on flat screens, and nothing may require walking somewhere. Everything works in both themes (default and Halloween) and nothing breaks in a plain browser without the backend.

Stage 1 also owns the shared contract that Stages 2 and 3 code against (see `design.md`, "Shared contract").

## Requirements

### 1. Run one agent

1. The backend starts a real ACP agent from the catalog in `harnesses.py`. Every agent runs on the office's one harness, chosen in Settings; when none is chosen, the first installed one is used (Claude Code preferred).
2. `POST /agents/{id}/messages` sends the user's text to that agent; the reply streams over `/ws` as it is written.
3. The agent process starts on the first message, not at launch, and is stopped when the agent is removed or the backend exits.
4. Each agent works in its own folder under Polly's data folder.
5. The agent's `instructions` reach the agent at the start of its session.
6. When the harness is missing, not signed in, or crashes, the agent's state says so (`offline` or `stuck`) with a one-line reason the user can act on. The backend keeps running.

### 2. Agent chat screen

1. A flat screen (ordinary DOM, no 3D) shows one agent's conversation: the user's messages and the agent's replies, streaming.
2. It shows step-by-step activity: each tool call with its title and status, and the agent's plan when it has one.
3. It lists the files the agent made or changed.
4. It has a text box to send a message and a stop button that cancels the running turn.
5. It can be opened without the 3D world: from a staff list, with no walking.
6. It reloads the conversation after a reconnect or an app restart.

### 3. Approvals

1. When the agent asks for permission, it pauses and its state becomes `needs_you`.
2. The chat screen shows what is asked, with allow and deny.
3. After the answer the agent continues (allow) or is told no (deny), and the state leaves `needs_you`.
4. Stopping the turn clears any pending approval.

### 4. Agent as a person

1. Each agent from the backend is a character at a desk in the HQ. The desk comes from the agent record (`desk`: floor level and desk index).
2. The agent's state shows as body language, using only the clips that exist (`idle, walk, run, sit, talk, wave, phone`).
3. The state-to-clip mapping lives in one file so new clips drop in later.
4. A small status marker, drawn in code, floats over the head and shows the state.
5. With no backend (plain browser), the roster follows the tablet's demo staff, so agents hired there take a desk too.

### 5. Desk tablet

1. Every agent desk has a tablet on a stand. It is a generic tablet: no logo, no home button, no notch, no camera cluster. It is called a "tablet" everywhere.
2. Clicking the tablet zooms the camera into it and then shows that agent's chat screen.
3. Esc (or the close button) zooms back to where the camera was.
4. With reduced motion, the camera does not move: the chat cross-fades in and out.
5. `~/Downloads/keyboard_mouse.max` is tried; if it cannot be converted here, that is reported and no stand-in is made.

### 6. Hire and fire

1. The user can hire an agent from the Marketplace or by asking the Chief of Staff. Its name, look (character) and instructions are changed on its profile. There is no harness choice per agent: every agent runs on the office's harness.
2. The user can let an agent go from its profile, after a confirm; its process stops and it leaves the office.
3. The staff is saved and comes back after a restart of the app or the backend.

### 7. Shared contract

1. The agent record, routes and `/ws` events are implemented exactly as agreed with Stages 2 and 3. Anything added is additive.
2. The web agent store in `web/src/office/agents/` is the one place other stages read agents, messages, activity and approvals from.
