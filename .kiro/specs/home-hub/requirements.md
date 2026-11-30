# Requirements Document

> Superseded by stage2-command-center (teleport: map-and-teleport). Kept for history; see "Changed from plan" in design.md.

## Introduction

The Home Hub is a tab in the Polly app. When the user opens it, the 3D office camera zooms in and the Hub fills the whole window. It is the user's go-to screen: see what every agent is doing, answer what needs them, chat with any agent, and teleport to any agent in the office. This is a high-level, early-stage spec. Details are settled in design.

## Requirements

1. **Open and close.** The Hub opens from an app-bar tab and a keyboard shortcut. Opening plays a zoom of about 400 ms from the office into the Hub. Esc or the same shortcut closes it with the reverse zoom. With reduced motion on, it cross-fades instead. Open and close each finish in under 1 second.
2. **Agent wall.** One live card per agent: avatar, name, department, state (working, waiting on you, idle, failed), current task, last output line. Cards that wait on the user sort first.
3. **Needs you.** One list of approvals, questions and errors from all agents. The user can approve or answer inline with the keyboard. The tab shows a badge with the count.
4. **Chat dock.** The user can chat with the selected agent without leaving the Hub. Tab cycles agents. Typing `@name` switches the target.
5. **Teleport.** A `Cmd+K` palette finds agents, departments and rooms. Enter closes the Hub and flies the office camera to that agent's desk.
6. **Activity strip.** A live feed of one-line events. Clicking an event opens that agent.
7. **Keyboard first.** Every action above works without a mouse.
8. **Quality bar.** The Hub is a layer on top of the office, not a separate app. It works in both themes, uses brand tokens only, and does not break in a plain browser.

## Later ideas (not in v0.1)

Pulse map of the island with glowing dots; quick commands ("pause all", "ask everyone for status"); broadcast to a department; hold-Space peek at an agent's screen; morning brief on first open of the day; pinned agents; agents that wave or show "!" over their head in the 3D world when they need the user.

## Open questions

- Is the shortcut app-only or system-wide?
- One chat thread per agent, or per department?
- Do "Needs you" items also send macOS notifications?
