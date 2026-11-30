# Requirements Document

## Introduction

Stage 2 of the agent plan: "Your command center". The user is the boss. They get a tablet they can open from anywhere, a Chief of Staff who hires and briefs other agents for them, and a voice layer so they can simply talk.

The rule for the whole stage: the 3D world is for seeing, real work happens on flat screens, and nothing may require walking somewhere.

Stage 1 (the real agent engine) and Stage 3 (teams and floors) are built at the same time on other branches. This stage codes against the shared contract (agent record, routes, `/ws` events) and keeps a small fake of the agent store inside its own folders until Stage 1 merges.

Words: the device is always "tablet". Never "iPad". The 3D model must not look like a real product: no logo, no home button, no notch.

## Requirements

### 1. The user's tablet

1. One key (Tab) opens the tablet from anywhere: outdoors, indoors, in world view. Esc (or Tab again) closes it.
2. Opening plays a short camera zoom; closing undoes it. With "reduce motion" on, there is no zoom.
3. While the tablet is open the player does not move, the mouse is free, and the world keys (C, H, P, WASD) do nothing.
4. The tablet has tabs: People, Needs you, Chief, Map, Settings (in the sidebar with Home, Marketplace and Meetings). (Removed: the Teams tab; teams are group chats in the sidebar's Staff list, see teams-and-floors.) Number keys 1 upward switch tabs in the sidebar's order when the cursor is not in a text field; Option with a number switches from a text field too.
5. People shows one live card per agent: name, state, current task. Agents that need the user come first, then stuck, working, idle, offline. A card updates as events arrive, without a reload.
6. Needs you lists every pending approval and question from all agents. Each one can be answered inline with the keyboard alone: arrow keys move, a number or letter key picks an option, and a question takes typed text and Enter.
7. The Needs you tab shows a count badge. The same count shows on the Tablet button in the world HUD's dock, so the user sees it with the tablet closed.
8. Chief is a normal flat chat with the Chief of Staff: history, a text box, streaming replies, a Stop button while it works.
9. Opening a card in People opens the same chat screen for that agent.
10. Map and Teams are empty slots, clearly marked as coming later. Another stage can fill a slot by registering a component, without editing the tablet. (Removed: Map is now filled by map-and-teleport; Teams moved to the sidebar's Staff list in teams-and-floors.)
11. A physical tablet sits on the user's desk in the CEO office (level 27). Clicking it opens the same screen. (Removed: E next to it; E at the desk now sits the user down, see work-floors-and-talk.)
12. Done when every pending approval can be answered without walking.

### 2. Chief of Staff

1. There is always exactly one agent with `role: chief`. It is created on backend start if missing and cannot be removed.
2. The Chief sits at the assistant's desk in the user's CEO office (level 27) and shows its state through body language (sitting when idle or working, talking while it replies, waving when it needs the user).
3. The Chief can list agents, hire an agent, brief an agent and remove an agent. These are tools on an MCP tool server that is handed to the Chief's ACP session.
4. Hiring goes through the contract's `POST /agents`. Briefing goes through `POST /agents/{id}/messages`. Removing goes through `DELETE /agents/{id}`.
5. Hiring, briefing and listing run without asking. Removing an agent asks the user first (it shows up in Needs you).
6. Done when "hire me a researcher" in the Chief chat results in a new agent record through `POST /agents`, and its card appears in People.

### 3. Voice with the Chief

1. The user can start a voice conversation with the Chief from the Chief chat (a microphone button) or with the T key.
2. The voice layer is an interpreter between the user and the agent. It listens, passes the instruction to the agent as a normal message, and speaks a short version of the reply (one or two sentences).
3. Long output is never read aloud. It stays in the chat on screen, and the voice says it is there.
4. The user can interrupt the voice by speaking.
5. The Gemini API key is entered in the tablet's Settings tab and stored in the user's app-support folder, readable only by the user. It can also come from the environment. It is never sent back to the web page and never committed.
6. With no key, the microphone button explains what is missing and points to Settings. Nothing else breaks.
7. The state of the conversation is visible: listening, thinking, speaking, error.

### 4. Voice with any agent

1. The same voice layer works for any agent. T talks to the agent whose chat is open in the tablet; otherwise to the agent the player is standing at (within about 3 m of its desk); otherwise to the Chief.
2. (Removed: replaced by the voice card and the office bar in voice-mode.) A small pill shows who the user is talking to and the state, with the tablet open or closed.

### 5. General

1. Everything works in both themes (default and Halloween) and uses only the brand tokens for colour.
2. Nothing breaks in a plain browser: with no backend reachable the tablet runs on the built-in fake and says so.
3. The fake lives only under `web/src/office/hub/fake/` and `backend/src/polly_backend/chief/fake/`, so it can be deleted when Stage 1 merges. (The backend fake was deleted when Stage 1 merged; the web fake stays as the plain-browser fallback.)
4. Edits to shared files are small and additive.

### Optional

1. (Not built) A headset shown on a character while it is in a voice conversation.
