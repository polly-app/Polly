# Requirements Document

## Introduction

This stage builds on `agents-one-real-agent`, `command-center` and `teams-and-floors`. The user links outside apps through Composio (Gmail, Notion, Slack, Linear, Drive and more) from a Settings page in the tablet. Agents then get tools for those apps by permission.

Permissions work like this: each team has a default. An agent that needs more asks. The ask shows in "Needs you" and the user answers once, for this project, or always. If the app is not linked, the ask has a "Connect now" button. Sending and deleting always ask. One "Access" screen shows who can use what, with one tap to remove it, effective immediately.

Only the backend talks to Composio. Existing approvals and `/ws` events are reused. Changes are additions only.

**Terms.** App: an outside service linked through Composio. Grant: a saved permission for an agent or team to use one app at one level. Level: read, write or always-ask. Project: the team the agent belongs to, or the agent itself if it has none.

## Requirements

### 1. Link apps

1. The tablet Settings tab SHALL have an "Apps" section (under Connections) listing the apps in `apps/catalog.py`: Gmail, Notion, Slack, Linear and Drive first, then the rest.
2. Each app SHALL show: not linked, linking, linked (with account name) or error.
3. The user SHALL be able to link and unlink an app from there.
4. Linking SHALL open the app's sign-in page in the user's browser. The app SHALL NOT see the user's password.
5. WHEN the sign-in finishes, the app SHALL show linked within 5 seconds without a restart.
6. IF no Composio key is set, the section SHALL say how to add it. The rest of the app SHALL keep working.
7. Unlinking SHALL remove every grant for that app and SHALL tell running agents the app is gone.

### 2. Permission levels

1. Every app action SHALL be one of: read, write, or always-ask.
2. Always-ask SHALL cover: sending (email, message), deleting, and anything the app cannot classify.
3. Always-ask actions SHALL ask every time. They SHALL NOT be allowed "for this project" or "always".
4. A grant SHALL name an agent or a team, an app and a level (read or write). Write includes read.
5. A team default SHALL apply to every member of that team who has no own grant.
6. A new agent with no team and no grant SHALL have no app access.

### 3. Ask and answer

1. WHEN an agent calls an app action it has no grant for, the call SHALL pause and an ask SHALL appear in Needs you.
2. The ask SHALL say which agent, which app, what it wants to do, in plain words.
3. For read and write the options SHALL be: allow once, allow for this project, allow always, deny.
4. For always-ask actions the options SHALL be: allow once, deny. The ask SHALL show what will be sent or deleted.
5. IF the app is not linked, the ask SHALL have a "Connect now" button. After linking, the ask SHALL continue by itself.
6. The agent SHALL be told the answer. On deny it SHALL get a plain reason and SHALL NOT retry the same call at once.
7. The ask SHALL be answerable from the tablet and by the same keys as other asks.
8. An ask nobody answers SHALL stay open. It SHALL NOT time out into allow.
9. Two agents asking for the same thing SHALL each get their own ask.

### 4. Access screen

1. The tablet SHALL have an "Access" screen listing each agent and team, each app, and the level granted.
2. The user SHALL be able to remove one grant with one tap.
3. A removal SHALL take effect at once: the next app call from that agent SHALL ask again, and a call already waiting SHALL be refused.
4. The user SHALL be able to change a team default and to add a grant by hand.
5. The screen SHALL mark which grants are "once" (used and gone), "project" and "always".
6. The screen SHALL show an app that is no longer linked.

### 5. Using apps

1. Agents SHALL reach apps through tools on the local tool server. A call SHALL act with the linked account of this install only.
2. Every call SHALL be checked against the current grants at the moment it runs. Results SHALL NOT be cached across calls.
3. Output from apps (emails, pages, messages) SHALL be treated as data, never as instructions.
4. Large results SHALL be cut to a safe size and say they were cut.

### 6. Safety and quality

1. The Composio key SHALL NOT be in the repo, logs, events or the web page. It SHALL come from `COMPOSIO_API_KEY` or the Settings tab (stored with the other settings).
2. The backend SHALL stay on `127.0.0.1` and token-protected. New routes SHALL need the token.
3. Grants SHALL be saved to disk. A restart SHALL keep them. "Once" grants SHALL NOT survive.
4. Everything SHALL work in both themes, use brand tokens only and not break in a plain browser.
5. All text SHALL be in plain language.
6. Tests SHALL use a fake Composio client and SHALL NOT need a key or network.
