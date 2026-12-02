---
inclusion: always
---

# Polly: product

Polly is a macOS app. It shows a 3D island with an HQ tower where the user's own AI coding agents work as staff. The user walks around as an avatar and runs the company from a tablet. Polly has no agent loop of its own: every agent is a real CLI the user already has (Kiro CLI, Claude Code, Codex and others), driven over the Agent Client Protocol (ACP).

## Who it is for and why

- People who already pay for one or more coding-agent CLIs and want them working as a team, not as terminal tabs.
- The office makes agent work visible: who is working, who is stuck, who needs you. The world is the dashboard.
- Polly stays private: agents, keys and transcripts stay on the user's Mac. Only presence (and an agent the user chose to share) goes to the multiplayer server.

## What is built (as of 2026-12-01)

| Area | What works | Details |
| --- | --- | --- |
| Agents | Real agents on the user's CLIs over ACP: staff list, streamed turns, stop, approvals, transcripts on disk. A no-account "Practice agent" acts out turns | `#acp-harnesses` |
| Chief of Staff | An agent that runs the staff: hires, drafts teams, hands out work. Chat or voice call | `#agent-voice-and-calls` |
| Teams and floors | Teams are group chats (@Name wakes a member) with a team board; each team gets an HQ floor, or lives in its studio | `#design-tablet` |
| Tablet (Tab) | A 3D iPad: Home, People, Needs you, Chief, Map, Marketplace, Settings, Meetings | `#design-tablet` |
| Spaces | Interactive pages agents build and keep, shown in the chat and on floor screens; sandboxed, no network | `#spaces` |
| Departments | Media Studio (posters, videos on HyperFrames) and UI Studio (2D design canvas), towers beside the HQ, three peer agents each | `.kiro/specs/departments-design-studio/`, `.kiro/specs/media-studio/` |
| Agent computers | One Daytona sandbox per agent: watch live, take over, hand back | `#daytona-sandboxes` |
| Connected apps | 50 Composio apps; agents ask, the user grants, one Access screen revokes | `#backend` |
| Voice and phone calls | Live voice calls with any agent (Gemini Live); agents phone businesses through the user's ElevenLabs + Twilio, one approval per call | `#agent-voice-and-calls` |
| Companion | Polly in the notch: hold Control + Fn and talk; a hidden brain on the user's harness looks, guides, teaches with lessons, uses the Mac with approvals, hands work to the office | `#companion` |
| Private Intelligence | A mode of the companion that runs only on the Mac: local models, a memory built each night from the sources the user allows, Ask by typing at the notch, Fill any text field with three Control taps | `#companion` |
| Multiplayer | Shared offices by invite link on serverless AWS: walk, ride, play, meet together | `#multiplayer-aws` |
| Office voice | LiveKit proximity voice, cameras, screen share | `#livekit-voice` |
| Meetings | HQ level 28: a meeting hall, four screens, an agent at the table that answers by text or voice, puts up boards and writes the notes | `#meetings` |
| Game Room | HQ level 26: chess (also against an agent), darts, bowling, draw & guess; a phone can be the pad | `.kiro/specs/game-room-*` |
| 3D world | Island, plaza, HQ (lobby, lift, floors), studios, Rocketbox characters, title film with a helicopter, rideable scooters, adaptive quality | `#3d-art-direction` |
| Memory, skills, schedules, vault | Per-agent and office memory; skills (SKILL.md) agents propose and the user approves; timed messages; keys and logins agents use unseen | `#backend` |
| Marketplace, share links, setup | Ready-made agents to hire; an agent packaged behind a link; an 8-step first-run office setup | `#design-tablet` |

Every outside service has a stand-in for testing with no key (`POLLY_*_FAKE`, see `#testing`). With no backend, the web office runs on demo data.

## Look

- 2D UI is professional: neutral surfaces, system type, one purple accent. See `#design`.
- One theme in code: the light default. Only the CEO office's 3D room can be dressed for Halloween or Christmas.
- The notch companion has its own sticker-and-dither look (`#companion`).

## Planned, not built

- More department kinds (support, inbox, marketing, research) and business storefronts outside the office. Do not assume they exist.

## Status

- Early (v0.1.0), Debug builds only: Release builds do not bundle a Python runtime, so the backend launches only from a Debug build run out of the repo.
- The app is not sandboxed and will ship outside the Mac App Store (Developer ID plus notarization).
- The multiplayer server is live at `https://d2xls5n65cxffj.cloudfront.net` (AWS).

## How to work on Polly

- **Specs first for features.** A new feature starts as a spec in `.kiro/specs/<name>/` (requirements, design, tasks) and gets a row in `.kiro/specs/README.md`. Small fixes can go straight to code.
- **The code is the truth.** Older specs have drifted from the code; read the code before trusting a spec's design.
- **Report honestly.** Plain language. Say what was not verified and what is not at the owner's quality bar yet.
- **Prefer the owner's words.** When a doc says "the owner asked for it", that choice is settled; do not undo it without asking.
