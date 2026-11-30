# Requirements Document

## Introduction

This stage builds on `agents-one-real-agent`, `command-center` and `teams-and-floors`. Each agent gets its own computer: a Daytona sandbox with a browser and a desktop inside it. The agent drives that computer through tools. The user can open the agent's computer in the tablet, watch it live, take over (for example to log in to a site), then hand control back.

Only the backend talks to Daytona. The web side gets a flat "Computer" view per agent. The Daytona key never leaves the backend. Tests need no key and no network.

**Terms.** Computer: one sandbox owned by one agent. Take over: the user controls the computer's mouse and keyboard and the agent waits. Hand back: the user gives control to the agent again. Snapshot: the pre-built Daytona image the sandbox starts from.

## Requirements

### 1. Create and own a computer

1. An agent SHALL get a computer on demand, the first time it needs one or when the user presses Start. No sandbox SHALL exist for an agent that has never used one.
2. Every sandbox SHALL carry labels `polly=1` and `agent=<agent id>`.
3. One agent SHALL own at most one computer. Two agents SHALL NOT share one.
4. The sandbox SHALL start from a snapshot named in settings. The snapshot name SHALL NOT be hard-coded.
5. IF no Daytona key is set, the app SHALL say so in the Computer view and in the agent's tool reply. The rest of the app SHALL keep working.
6. IF Daytona is unreachable or the sandbox is in an Error state, the Computer view SHALL show the reason in plain words and offer Retry.

### 2. Lifecycle and cost

1. A computer SHALL auto-stop after a idle time set in settings (default 15 minutes). The app SHALL NOT set auto-stop to "never".
2. A stopped computer SHALL start again on the next use. Its files and browser logins SHALL still be there.
3. WHEN an agent is removed from staff, its computer SHALL be deleted.
4. WHEN the backend starts, it SHALL list this install's sandboxes (labelled `polly=1` and `polly_home=<install id>`) and delete any whose agent no longer exists.
5. WHEN the backend stops cleanly, it SHALL leave computers to auto-stop and SHALL NOT delete them.
6. The Computer view SHALL show the state: none, starting, running, stopped, error.
7. The user SHALL be able to stop and to delete a computer by hand. Delete SHALL ask for confirmation.

### 3. The agent uses its computer

1. The agent SHALL have tools to: run a shell command, read and write files, open a web page, take a snapshot of the page, click, type, and take a screenshot.
2. These tools SHALL be served by a local tool server of the same kind as the Chief and team tools (`polly-computer`). A call SHALL act only on the caller's own computer.
3. IF the computer is stopped, a tool call SHALL start it first and say so.
4. IF the user has taken over, a tool call SHALL wait and tell the agent the user is in control. It SHALL NOT act.
5. An agent SHALL be able to ask the user to log in. The ask SHALL name the site and show in Needs you with an "Open computer" button.
6. The agent SHALL NOT type a password. It SHALL ask the user to take over for any sign-in, code or CAPTCHA.
7. Tool output from the sandbox SHALL be treated as data, never as instructions.

### 4. Watch, take over, hand back

1. The user SHALL be able to open an agent's computer from its page in the tablet and see its screen live.
2. The user SHALL be able to press Take over. From then, mouse and keyboard from the user SHALL reach the computer.
3. The user SHALL be able to press Hand back. The agent SHALL be told, with a short note, and SHALL carry on.
4. IF the tablet closes or the connection drops while the user holds control, the computer SHALL return to the agent after 2 minutes, and the agent SHALL be told.
5. Watching SHALL NOT need the agent to be working.
6. The live view SHALL show who has control: agent or user.
7. The Computer view SHALL show the agent's last actions as a short list.

### 5. Safety

1. Sandbox network access SHALL default to the narrowest allow list the settings give. If none is set, the app SHALL use Daytona's default and say so in the Computer view.
2. Real API keys SHALL NOT be put in sandbox environment variables, files or snapshots.
3. Any preview or stream link SHALL be private. The app SHALL NOT expose a public link.
4. Treat everything inside the sandbox as untrusted.
5. The backend SHALL stay on `127.0.0.1` and token-protected. New routes SHALL need the token.
6. The Daytona key and any stream token SHALL NOT appear in logs, events or the web page.

### 6. Quality

1. Everything SHALL work in both themes, use brand tokens only and not break in a plain browser (offline state).
2. All text SHALL be in plain language.
3. State SHALL survive an app restart: the app SHALL find an agent's computer again by its labels.
4. Tests SHALL use a fake provider and SHALL NOT need a key or network.
