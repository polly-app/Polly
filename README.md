<div align="center">

<img src=".github/readme/banner.jpg" alt="Polly: your AI agents, at work in 3D. Built with Kiro." width="100%" />

<br />
<br />

**The agents you already use become staff in a 3D office on your Mac.**<br />
Hire them, put them in teams, hand out work, and watch it happen. Polly lives in the notch for everything else.

<br />

[![macOS 26+](https://img.shields.io/badge/macOS-26%2B-111111?style=flat-square&logo=apple&logoColor=white)](#requirements)
[![Swift 6](https://img.shields.io/badge/Swift-6.0-F05138?style=flat-square&logo=swift&logoColor=white)](apps/macos)
[![TypeScript](https://img.shields.io/badge/TypeScript-React%2019%20%C2%B7%20three.js-3178C6?style=flat-square&logo=typescript&logoColor=white)](web)
[![Python 3.13](https://img.shields.io/badge/Python-3.13%20%C2%B7%20FastAPI-3776AB?style=flat-square&logo=python&logoColor=white)](backend)
[![AWS](https://img.shields.io/badge/AWS-serverless-FF9900?style=flat-square&logo=amazonwebservices&logoColor=white)](infra)
[![Agent Client Protocol](https://img.shields.io/badge/protocol-ACP%20%C2%B7%20MCP%20%C2%B7%20AG--UI-6C47FF?style=flat-square)](#supported-agents)
[![License: MIT](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square)](LICENSE)

[Overview](#overview) ·
[Features](#features) ·
[Supported agents](#supported-agents) ·
[Architecture](#architecture) ·
[Security and privacy](#security-and-privacy) ·
[Getting started](#getting-started) ·
[Built with Kiro](#built-with-kiro) ·
[Polly Kit, Motioncut and Powers](#polly-kit-motioncut-and-powers)

</div>

<br />

<!-- Teaser video: upload polly-teaser.mp4 in GitHub's editor and put the URL it gives on the line below. -->

## Overview

Polly is a new kind of interface for AI agents: a 3D world they work in. You don't read about their work, you walk into it.

Polly is a native macOS app. It opens on an island with an HQ tower and two studios, where every agent you hire works at a desk as a 3D character. You walk the office as your own avatar and run it from a tablet: hire from a marketplace, form teams, talk to a Chief of Staff who hands out the work, sit in meetings with your agents, and approve what needs approving. **The office is the dashboard**: you see at a glance who is working, who is stuck and who is waiting on you. It is our take on where working with agents goes next.

Your staff are the agents you already have: Kiro CLI, Claude Code, Codex, Cursor, Gemini CLI and others, connected over the open [Agent Client Protocol](https://agentclientprotocol.com). You keep your plans, your models and your settings; Polly gives them a place to work together.

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>Bring your own agents</h3>
      Any agent CLI that speaks ACP becomes staff. Mix vendors in one team, pick the model and effort per agent, or let Polly choose.
    </td>
    <td width="33%" valign="top">
      <h3>Work you can see</h3>
      Status, approvals, team boards and finished work show up in the world: on desks, on floor screens and in meeting rooms.
    </td>
    <td width="33%" valign="top">
      <h3>Private by design</h3>
      Agents, keys and transcripts stay on your Mac. Only presence, and an agent you choose to share, ever leaves it.
    </td>
  </tr>
</table>

<br />

<p align="center">
  <img src=".github/readme/island.jpg" alt="The island: Polly HQ, the two studios and the helipad" width="100%" />
</p>

## Features

### The office

<table>
  <tr>
    <td width="50%"><img src=".github/readme/approval.jpg" alt="An agent standing at her desk with an approval card floating beside her" /></td>
    <td width="50%"><img src=".github/readme/chief.jpg" alt="The Chief of Staff splitting a research job between two agents" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Agents as staff.</b> Each agent has a desk, a face and a name. When it needs a yes, it stands up and waves, and the question floats right there in the world. Every ask also lands in one <b>Needs you</b> list.</td>
    <td valign="top"><b>Chief of Staff.</b> One agent runs the office for you: it hires, splits up jobs and hands out the work. Type to it, or talk to it out loud.</td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/team-proposal.jpg" alt="The Chief proposing a team with roles and apps" /></td>
    <td width="50%"><img src=".github/readme/space-wall.jpg" alt="A live research page on a floor's wall screen" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Teams and floors.</b> Ask for something big and the Chief proposes a team: a lead, specialists and the apps each one needs. Approve it and the team gets a group chat, a routine and its own floor. Mention <code>@Name</code> to wake a member.</td>
    <td valign="top"><b>Spaces on the walls.</b> Agents build live, interactive pages, like a beta tracker or a competitor report, keep them up to date and put them on their floor's screens.</td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/agent-computer.jpg" alt="An agent comparing flight fares on its own cloud computer" /></td>
    <td width="50%"><img src=".github/readme/phone-call.jpg" alt="A finished phone call with its transcript" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Their own computer.</b> Every agent gets a computer in the cloud, with a browser you can watch live. Details come from your vault unseen, and at the payment step the agent hands the computer to you.</td>
    <td valign="top"><b>Phone calls.</b> With your own ElevenLabs and Twilio, agents phone hotels, restaurants and shops for you. You approve each call and follow the live transcript.</td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/marketplace.jpg" alt="The agent marketplace" /></td>
    <td width="50%"><img src=".github/readme/onboarding.jpg" alt="Office setup: picking the first hires" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Marketplace and share links.</b> Hire from 18 ready-made agents, or package one of your own behind a link anyone can add, no sign-in needed.</td>
    <td valign="top"><b>Set up in eight steps.</b> Pick the agent CLI you already use, your character, your first hires, your apps and your house rules. Every agent learns who it works for.</td>
  </tr>
</table>

### Studios

<table>
  <tr>
    <td width="50%"><img src=".github/readme/ui-studio.jpg" alt="Designer agents building one app together on the UI Studio canvas" /></td>
    <td width="50%"><img src=".github/readme/media-poster.jpg" alt="An Ignite poster in the Media Studio image editor" /></td>
  </tr>
  <tr>
    <td valign="top"><b>UI Studio.</b> Designer agents build one app together on a shared canvas, a screen each, and you can watch every cursor. Layers, auto layout and the inspector are real and editable, and you pin comments right on the canvas.</td>
    <td valign="top"><b>Media Studio.</b> Agents make posters and short videos in their own image editor and multi-track video editor. Circle what you don't like, say why, and the next version starts.</td>
  </tr>
</table>

### Meetings and play

<table>
  <tr>
    <td width="50%"><img src=".github/readme/meeting.jpg" alt="People on camera around the meeting table while the agent puts a timeline on the screen" /></td>
    <td width="50%"><img src=".github/readme/bowling.gif" alt="Swiping on a phone to bowl a strike in the Game Room" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Meetings.</b> Invite anyone with a link. They walk in as themselves, with live camera bubbles and voice that fades with distance. Ask the agent at the table out loud and its answer goes up on the screens. When the meeting ends, it writes the notes and sends action items to other agents.</td>
    <td valign="top"><b>Game Room.</b> Bowling, darts, draw &amp; guess, chess, pool and arcade cabinets. Scan a code and your phone is the controller: swipe to bowl, flick to throw. Your agents will sit down for a game of chess.</td>
  </tr>
</table>

**Multiplayer.** Walk, ride, play and meet together, with proximity voice, cameras and screen share. Only presence travels; your agents and their work never do.

### Polly in the notch

A companion that lives in the MacBook notch. Hold <kbd>Control</kbd> + <kbd>Fn</kbd> and talk.

<table>
  <tr>
    <td width="50%"><img src=".github/readme/notch-circle.jpg" alt="Circling a figure in a physics paper while Polly listens" /></td>
    <td width="50%"><img src=".github/readme/lesson-engine.jpg" alt="A 3D lesson on how a four-stroke engine works" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Circle anything and ask.</b> Polly reads the screen you are on: a paper, a video, a web page or code.</td>
    <td valign="top"><b>Live 3D lessons.</b> Your own agent draws an interactive lesson with 3D, plots and math, explained step by step in Polly's voice.</td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/handoff.jpg" alt="Circling a bug and asking Polly to get it fixed" /></td>
    <td width="50%"><img src=".github/readme/pi-fill.jpg" alt="Fill drafting an email reply from the local memory" /></td>
  </tr>
  <tr>
    <td valign="top"><b>Hand it to the office.</b> Circle a bug and say "hand this to the office". It lands with the Chief of Staff, screenshots and marks attached, and a card under the notch follows the fix. Polly can also guide you through an app one step at a time, or click and type for you with your approval for each action.</td>
    <td valign="top"><b>Private Intelligence.</b> An optional mode that runs only on the Mac, on local models. A memory is built overnight from the sources you allow (Mail, Messages, Notes, Contacts, Calendar, chosen folders) and stored encrypted. Ask from the notch, or tap <kbd>Control</kbd> three times to fill any text field.</td>
  </tr>
</table>

### More for agents

| Capability | What agents get |
| --- | --- |
| **Connected apps** | 50 apps through Composio. Agents ask, you grant, one Access screen revokes. |
| **Memory and skills** | Per-agent and office-wide memory. Skills (`SKILL.md`) that agents propose and you approve. |
| **Schedules and vault** | Timed messages and routines. Keys and logins that agents use without ever seeing them. |
| **Voice** | Live voice calls with any agent, from the office or the notch. |

## Supported agents

Polly drives each agent over ACP and gives it Polly's own tools as MCP servers. Adding a harness is a single entry in [`harnesses.py`](backend/src/polly_backend/harnesses.py).

| Harness | Signs in with |
| --- | --- |
| **Kiro CLI** | Kiro account (Builder ID, Google or GitHub) |
| **Claude Code** | Claude plan, or an API key from Anthropic, OpenRouter and other compatible providers |
| **Codex CLI** | ChatGPT plan, or an OpenAI API key |
| **Cursor CLI** | Cursor account or API key |
| **Gemini CLI** | Google account, or a Gemini API key |
| **OpenCode** | OpenCode Zen, or a provider signed in to OpenCode |
| **Goose** | The provider set up in Goose |
| **Hermes Agent** | The provider set up in Hermes |
| **Practice agent** | Nothing. Built in and scripted, for trying Polly without a CLI. |

## Architecture

Polly is three processes on your Mac and one optional serverless service in the cloud.

```mermaid
flowchart LR
  subgraph mac["Your Mac"]
    direction LR
    app["<b>Polly.app</b><br/>Swift 6 · SwiftUI · AppKit"]
    web["<b>Web surfaces</b><br/>office · overlay · canvas<br/>React 19 · three.js in WKWebView"]
    backend["<b>Backend sidecar</b><br/>Python 3.13 · FastAPI<br/>127.0.0.1 · per-launch token"]
    clis["<b>Your agent CLIs</b><br/>Kiro · Claude Code · Codex · …"]
    tools["<b>Polly tools</b><br/>stdio MCP servers"]
    app -- "polly:// bridge" --> web
    app -- "spawns" --> backend
    web -- "HTTP · WebSocket" --> backend
    backend -- "ACP" --> clis
    clis -- "MCP" --> tools
    tools --> backend
  end
  cloud["<b>Multiplayer</b><br/>AWS Lambda · API Gateway WebSockets<br/>DynamoDB · CloudFront"]
  services["<b>Optional services</b><br/>Gemini Live · LiveKit · Daytona<br/>Composio · ElevenLabs · Twilio"]
  web -- "presence only" --> cloud
  backend --> services
```

| Layer | Path | Stack |
| --- | --- | --- |
| **Mac app** | [`apps/macos`](apps/macos) | Swift 6, SwiftUI + AppKit, XcodeGen. Hosts the web surfaces, the notch companion, screen and accessibility access. Testable logic lives in `PollyCompanionCore`, a package with no UI. |
| **Web surfaces** | [`web`](web) | TypeScript, React 19, three.js via React Three Fiber, Vite. The 3D office, the notch overlay, the canvas and the phone pad. Agent chat on AG-UI. |
| **Backend** | [`backend`](backend) | Python 3.13, FastAPI, uv. Drives harnesses over ACP and serves Polly's tools as MCP servers. One folder per area: agents, chief, teams, spaces, meetings, calls, skills, memory, companion and more. |
| **Multiplayer server** | [`server`](server) | TypeScript on Node 24 Lambdas (arm64). Presence, games, meetings, phone pads and share links. Runs as one in-memory process locally. |
| **Infrastructure** | [`infra`](infra) | AWS CDK. One stack per stage, pay per use, no always-on servers, nothing left behind by `cdk destroy`. |

**How the pieces connect**

- On launch, the app spawns the backend with a random port and a per-launch token. The backend prints `POLLY_BACKEND_READY port=<n>`, the app connects with `Authorization: Bearer <token>`, and the backend exits if the app dies.
- Web surfaces are served from the app bundle at `polly://app/<page>.html`. Debug builds try the Vite dev server first and fall back to the bundle.
- Web to native: `window.webkit.messageHandlers.polly.postMessage(msg)`. Native to web: `window.polly.receive(msg)`. See [`bridge.ts`](web/src/shared/bridge.ts) and [`WebSurface.swift`](apps/macos/Polly/Web/WebSurface.swift).
- With no backend, the web office runs on demo data.

## Security and privacy

Polly runs real agents on a real machine, so the boundaries are explicit and enforced in code.

| Principle | How it is enforced |
| --- | --- |
| **Local first** | Agents, transcripts, keys and memory stay on the Mac. The multiplayer server receives presence only, plus an agent you deliberately share. |
| **Locked-down backend** | The backend listens on `127.0.0.1` only and refuses any request without the per-launch token. |
| **Agents never hold Polly's secrets** | Every harness starts from a cleaned environment with no Polly token and no Daytona, Composio, Gemini, ElevenLabs or Twilio keys. Tools act on the agent's behalf instead. |
| **No impersonation** | Tool servers take agent, team and meeting ids from their environment, never from arguments, so one agent cannot act as another. |
| **Untrusted content stays boxed** | Agent-written HTML (spaces, boards, lessons) runs only in a sandboxed frame with no network. Screen text the companion reads is never written to disk. |
| **Human approval** | Approvals for agent actions, connected apps, each phone call and each step the companion takes on the Mac. |
| **Secrets at rest** | Keys live in the macOS Keychain, the user-only settings file, or AWS Parameter Store. Private Intelligence's memory is encrypted with SQLCipher, and one-time codes, password resets and card numbers are dropped before any model sees them. |
| **Tests need no keys** | Every outside service sits behind a small interface with a stand-in, so the full suite runs offline. |

## Getting started

### Requirements

| Tool | Version |
| --- | --- |
| macOS | 26 or later |
| Xcode | 27 |
| [XcodeGen](https://github.com/yonaskolb/XcodeGen) | `brew install xcodegen` |
| [uv](https://docs.astral.sh/uv/) | latest (installs Python 3.13 for you) |
| Node.js and [pnpm](https://pnpm.io) | Node 24 |
| An agent CLI | Optional. The Practice agent works without one. |

### Quick start

```bash
git clone https://github.com/polly-app/Polly.git
```

```bash
cd Polly && make setup
```

```bash
make run
```

`make setup` installs the Python and web dependencies and generates the Xcode project. `make run` builds the web surfaces and the app, then launches it. On first launch, the office setup walks you through choosing a harness and your profile.

### Development loop

For hot reload of the web surfaces while the app runs from Xcode:

```bash
make web-dev
```

```bash
make xcode
```

| Command | What it does |
| --- | --- |
| `make setup` | Install all dependencies and generate `Polly.xcodeproj` |
| `make run` | Build everything and launch the app (quits a running copy first) |
| `make build` | Command-line Debug build without launching |
| `make xcode` | Regenerate and open the Xcode project |
| `make web-dev` | Vite dev server for the web surfaces on `localhost:5173` |
| `make web-build` | Production build of the web surfaces, bundled into the app |
| `make backend-dev` | Backend alone on port 8765 with token `dev` |
| `make server-dev` | Multiplayer server in memory on `localhost:8787` |
| `make server-deploy` | Deploy the multiplayer server to AWS (see below) |
| `make clean` | Remove build output |

> [!NOTE]
> `Polly.xcodeproj` is generated and git-ignored. Change [`apps/macos/project.yml`](apps/macos/project.yml) and run `make project`.

### Configuration

Most keys are set inside the app (Settings on the tablet) and stored in the Keychain. When running the backend on its own, copy [`backend/.env.example`](backend/.env.example) to `backend/.env`.

Every outside service has a stand-in, so Polly runs with no keys, no network and no cost. The `POLLY_*_FAKE=1` switches are listed in [`backend/.env.example`](backend/.env.example).

## Development

### Quality checks

```bash
cd web && pnpm typecheck && pnpm test
```

```bash
cd backend && uv run ruff check . && uv run pytest
```

```bash
cd server && pnpm typecheck && pnpm test
```

```bash
cd infra && pnpm test
```

```bash
cd tools/dev-mcp && pnpm typecheck && pnpm test
```

The suites cover the backend (pytest), the web surfaces (vitest, with property-based tests through fast-check), the multiplayer server and its store contract, the CDK stack, and the Mac app (XCTest). Fixtures in `apps/macos/PollyTests/Fixtures` are shared across Swift, Python and TypeScript so all three agree on the same cases.

### 3D assets

The world is built from optimized glTF with KTX2 textures and baked lighting. From `web/`:

| Command | What it does |
| --- | --- |
| `pnpm assets` | Compress models (KTX2, meshopt) into `public/models-opt/` |
| `pnpm bake` | Bake interior lightmaps in headless Blender |
| `pnpm bake:ao` | Bake furniture ambient occlusion and floor contact shadows |

Third-party models and textures are credited in [`web/public/models`](web/public/models) beside the files they cover.

### Multiplayer on AWS

The multiplayer server runs serverless on AWS: Lambda behind API Gateway WebSockets, rooms in DynamoDB with version-checked writes, CloudFront in front. It costs nothing while rooms are idle.

```bash
make server-deploy RESERVED=0
```

`STAGE=test` deploys a throwaway stage beside the live one, `BUDGET_EMAIL=…` turns on budget alerts, and `RESERVED=0` suits accounts with a low Lambda concurrency limit. Check a deployment with `cd server && pnpm smoke <site>`. AWS credentials and a one-time `cdk bootstrap` are required.

### Repository layout

```
apps/macos/        Mac app: Swift, SwiftUI, AppKit (XcodeGen spec in project.yml)
web/               Web surfaces: office, overlay, canvas, phone pad; asset and bake scripts
backend/           Python sidecar: harnesses, agents and every product area
server/            Multiplayer server: AWS Lambda, or one Node process locally
infra/             AWS CDK stack
tools/dev-mcp/     polly-dev, a development MCP server that drives the running app
powers/            Two Kiro Powers anyone can import
design-lab/        Stand-alone UI style lab, not part of the app build
.kiro/             Specs, steering, hooks, custom agents and workflows
```

## Built with Kiro

Polly was built spec first in [Kiro](https://kiro.dev), and the setup that made that work ships in this repository for anyone to study or reuse.

| | |
| --- | --- |
| **Specs** | Every feature starts as requirements, design and tasks in [`.kiro/specs`](.kiro/specs), with property-based tests where behaviour has rules. |
| **Steering** | Three always-on files (product, tech, structure) plus one file per area, loaded when its files are opened. See [`.kiro/steering`](.kiro/steering). |
| **Hooks** | Checks on save, guards against risky edits, deploys and pushes, and session context. See [`.kiro/hooks`](.kiro/hooks). |
| **Custom agents** | Six agents, one per area of the codebase: world, assets, harness, companion, multiplayer and ship. See [`.kiro/agents`](.kiro/agents). |
| **Workflows** | A harness compatibility matrix, and a look-and-performance gate for 3D changes. See [`.kiro/workflows`](.kiro/workflows). |
| **MCP** | `polly-dev` starts the stack with stand-ins, seeds offices, drives and screenshots the running page, measures frame time, runs real agents and plays saved scenarios. |
| **Powers** | Two Powers anyone can import. See [Kiro Powers](#kiro-powers). |

## Polly Kit, Motioncut and Powers

What we learned building Polly, packed up for anyone building something like it.

<table>
  <tr>
    <td width="50%"><a href="https://github.com/AdithyaVardhanReddyM/polly-kit"><img src=".github/readme/polly-kit.jpg" alt="Polly Kit: build apps where your own coding agent does the work" /></a></td>
    <td width="50%"><a href="https://github.com/AdithyaVardhanReddyM/kirocrew-app-motioncut"><img src=".github/readme/motioncut.jpg" alt="Motioncut's editor inside Kiro Crew" /></a></td>
  </tr>
  <tr>
    <td valign="top"><b><a href="https://github.com/AdithyaVardhanReddyM/polly-kit">Polly Kit</a>.</b> A Kiro-first starter for agent apps, where the user's own agent does the work (Kiro CLI by default, over ACP). Voice, sandboxes, phone calls, browsing, memory and integrations are built in, each on a stand-in until you add a key. Open it in Kiro and it asks what you are building, writes the steering and the first spec, and adds each capability through its own workflow and Power. 9 Powers, 5 agents, 3 workflows and 19 steering docs.</td>
    <td valign="top"><b><a href="https://github.com/AdithyaVardhanReddyM/kirocrew-app-motioncut">Motioncut</a>.</b> A Kiro Crew app for making videos. Describe a video in chat and four Kiro agents (director, quick, composer and stylist) build it scene by scene. Fix it by hand in an editor inside Kiro Crew and render it on your own machine. Learn a style from any motion-graphics video you drop in, then tweak it and save it as a preset.</td>
  </tr>
</table>

### Kiro Powers

| Power | What it gives you |
| --- | --- |
| [`acp-app-kit`](powers/acp-app-kit) | Build apps on the agent CLIs people already have, over ACP and AG-UI. 10 skills and 5 MCP tools, including a fake ACP agent, a wire tap and a probe that never bills a model call. |
| [`web3d-world-kit`](powers/web3d-world-kit) | Get downloaded 3D models into a fast three.js or React Three Fiber world. 8 skills and 16 MCP tools: glTF inspect and optimize, licence records, page screenshots and frame-time numbers. |

Both are MIT licensed and importable from this repository.

## Status

Polly is at **v0.1.0** and under active development.

- **Debug builds only for now.** Release builds do not yet bundle a Python runtime, so the backend launches only when the app runs from a Debug build of this repository.
- **Distribution.** The app is not sandboxed, because it starts CLIs and needs Screen Recording and Accessibility. It will ship outside the Mac App Store with Developer ID signing and notarization.
- **Next.** More department kinds (support, inbox, marketing, research) and business storefronts outside the office.

## License

Polly is released under the [MIT License](LICENSE). Third-party models, characters and textures keep their own licences, recorded beside the files in [`web/public/models`](web/public/models).

<br />

<div align="center">
  <img src="web/public/brand/app-icon.png" alt="Polly" width="64" />
  <br />
  <sub>Polly · your agents, at work.</sub>
</div>
