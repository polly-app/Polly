# Polly: product

Polly is a macOS app. It shows a 3D island with an HQ tower where the user's own AI coding agents work as staff. The user walks around as an avatar and runs the company from a tablet.

## What is built (as of 2026-11-24)

| Area | What works |
| --- | --- |
| Agents | Real agents on existing CLIs over the Agent Client Protocol (ACP). Staff list, sessions, streamed turns, stop, approvals, transcripts saved on disk. Polly has no agent loop of its own |
| Harnesses | Kiro CLI, Claude Code, Codex CLI, Gemini CLI, OpenCode, Goose, Hermes Agent (`harnesses.py`). A "Practice agent" (`POLLY_PRACTICE_HARNESS=1`) acts out turns with no account. OpenClaw is left out on purpose: its ACP bridge cannot take the tools Polly gives each agent |
| Chief of Staff | An agent that runs the staff for the user, with its own tools. Chat in the tablet, or talk to it by voice (Gemini Live, or Vertex AI) |
| Teams and floors | The Chief drafts teams as proposals; the user approves or rejects. Each team gets a floor in the HQ, with goals and desks |
| Tablet (Tab) | A 3D iPad with sections Home, People, Needs you, Chief, Map, Teams, Spaces, Marketplace and Settings (keys 1 to 9). Needs you collects approvals, asks and reviews |
| Spaces | An interactive page per agent and a shared one per team or department: writing, tables, charts, filters, sliders, calculators. Agents build and keep them with the `polly-spaces` tools (rewrite, exact edits, versions); asked for a change, they edit the same page. Opened from the chat (header button, cards), Teams and the Spaces section; shown on the floors' space screens, chosen per screen. Sandboxed, no network (`.kiro/specs/spaces/`) |
| Map and teleport | Illustrated island map in the Map tab, agent dots, click to teleport, G goes to whoever needs you |
| Agent computers | One Daytona sandbox per agent. Watch it live, take over, hand back. The agent can ask the user to log in |
| Connected apps | Composio app links. Agents ask for access, the user grants it, one Access screen removes it |
| Departments | Department towers on the island, walk in with E. Two kinds, both built in (every office has them from the start, the Media Studio west of the HQ and the UI Studio east of it; they cannot be moved out): the Media Studio (posters, videos, clips, audio and small games on HyperFrames, with editors and notes) and the UI Studio (screens for web and mobile apps on a shared 2D design canvas: layers, inspector, comments, references, import and export; agents edit designs through tools, other agents read them to build) |
| 3D world | Island, plaza, HQ with lobby, lift and floors, department towers, Rocketbox characters, adaptive quality |
| Space screens | Big screens that show spaces: two on every HQ office floor (one by each desk pod), one more on every studio floor facing the studio's own wall. Each shows the user's choice, else the team's, studio's or a nearby agent's space; a picture from afar, the live page up close, F to open or choose (`.kiro/specs/space-screens/`, `.kiro/specs/spaces/`) |
| Multiplayer | Shared offices by invite link on a Cloudflare Worker. People see each other walk. Presence only, agent data never leaves the Mac |
| Office voice | LiveKit proximity voice, cameras, boardroom screen share on HQ level 27 |
| Game floor | Table tennis on level 26. A phone can be the paddle |
| Meeting floor | HQ level 28, a named floor like 26 and 27 (office levels go 1 to 25, then 29 and up): a foyer with the meeting sign, a meeting hall behind oak slat screens with a round table for 12 (one seat is an agent's) under a timber slat ceiling, four screens (S1 to S4), a coffee point and a huddle corner. Meetings (`.kiro/specs/meetings/`): start one from the tablet's Meetings section, invite people, they get a card and Join takes them to a seat; the hall hears as one room; cameras float as discs over the heads. Screens (`.kiro/specs/meeting-screens/`): each shows the meeting (title, host, who's here) or someone's shared desktop; F at a screen shares onto it, stops, or opens it in full view (the host also clears or moves it); one share at a time unless the host allows two; seated, 1 to 4 turn to a screen. Agent (`.kiro/specs/meeting-agent/`): the host brings one of their agents into the agent's seat from the tablet (the Polly app only), sets a brief (title, goal, agenda) and attaches context (spaces, office or an agent's memory, files or folders on their Mac, connected apps read only); the agent sits as its avatar with "Name, agent" and its state in words, anyone present (or only the host) asks it with @Name in the meeting chat, and it answers there and puts boards (dashboard, timeline, takeaways, action items, decisions, compare, agenda) on the screens. Read-only unless the host allows changes for that meeting. Voice (`.kiro/specs/meeting-agent-voice/`): seated, hold T (or the panel's Hold to talk), ask out loud, let go; one person at a time, everyone sees who is talking to the agent; the host's Gemini Live voice hears the question, hands real work to the agent's meeting session and answers in the room in the agent's voice, from its seat; holding T cuts it off; every exchange is written into the meeting chat. Without a Gemini key in the host's Settings, the hint says so and typed asks still work. Notes (`.kiro/specs/meeting-notes/`): while the agent is in, the meeting says "Transcript on": the host's backend turns each present person's call mic into captions for the host's record (one Gemini Flash-Lite call per spoken segment on the voice's key; the host may show them to everyone as live captions; anyone can stop captions from their own mic). When the host ends the meeting, the agent writes the notes (summary, decisions, action items with owners and due dates) within 60 s; they are saved as a space "Meeting notes: <Title>" the host keeps, and everyone present at the end gets them on screen with Download Markdown. Each action item can become a task for one of the host's agents, one at a time after the host checks it. Past meetings (the tablet's Meetings section) keep the notes, transcript, chat, boards and brief, and can be deleted. The host can show the agent one still of a shared screen from its F menu |
| Companion | Polly in the notch (`.kiro/specs/notch-companion/`). Hold Control + Fn (or Control + Option + Space) and talk: a Gemini Live voice answers, and a hidden brain on the user's own harness does the work (it never shows as staff). Polly reads the front window (accessibility tree, a picture only when asked), draws on-screen guides (arrows, rings, chips; `locate` for apps with no tree, like FL Studio and Blender), uses the Mac with approvals (every first action in an app asks; only the app can mint a grant), builds 3D and 2D explainers on a card, and gives proactive tips in Gmail, Apple Mail, Google and Apple Calendar, Google Sheets, Excel, Numbers and Slack. Off until the user accepts a consent screen; one switch turns every part off. Details in tech.md |
| Other surfaces | Companion overlay (the notch's full-screen click-through panel; needs Input Monitoring, Microphone, and Screen Recording or Accessibility only when a feature uses them), video canvas, mini apps (Disk Space, Snowfall) |

Every outside service has a stand-in for testing with no key: `POLLY_VOICE_FAKE` (also the captions' speech-to-text, or `POLLY_CAPTIONS_FAKE`), `POLLY_SANDBOX_FAKE`, `POLLY_APPS_FAKE`, `POLLY_IMAGES_FAKE`, `POLLY_COMPANION_FAKE` (the companion's Live voice, locate, explainer and suggestion models). With no backend, the web office runs on demo data.

## Look

- UI style is Sticker + Puffy. See `#design` (`.kiro/steering/design.md`).
- Two themes exist in code: `default` and `halloween` (`web/src/office/interior/themes.ts`, `?theme=`). The owner said to set Halloween aside for now. Keep new visuals working in both, but do not spend effort polishing Halloween unless asked.

## Planned, not built

- More department kinds (support, inbox, marketing, research). Only the Design Studio exists.
- Business storefronts outside the office.
- Openclaw and hermes harnesses.
- Do not assume these exist. Check `.kiro/specs/` for the plan of each.

## Status

Early (v0.1.0). Debug builds only: Release builds do not bundle a Python runtime, so the backend only launches from a Debug build run out of the repo. The app is not sandboxed and will ship outside the Mac App Store (Developer ID plus notarization). The Worker is public at `https://polly.pollyos.workers.dev`.

The companion is built and tested on Windows only (backend and web). Its Swift (hotkey, panel, screen reading, grants, computer use, adapters) has never been compiled or run on a Mac, no real model or harness has run, and the owner's Mac check list is open: `.kiro/specs/notch-companion/reports/M14.md`. Treat the companion as unproven until that list passes.
