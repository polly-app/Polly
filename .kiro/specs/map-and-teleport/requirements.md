# Requirements Document

## Introduction

This stage builds on `command-center` and `teams-and-floors`. The tablet has an empty "map" slot (`registerHubSlot("map", ...)` in `web/src/office/hub/slots.ts`). This stage fills it with a live island map. Every agent and team shows as a dot that matches its real place and state. Clicking a dot or a place moves the player there with a dust animation, and the player lands facing the agent. One key jumps to "whoever needs me next": the oldest item in Needs you.

This is web only. The backend is only read (existing agent, team and approval data). The map must not cost frame rate when it is closed.

**Terms.** Dot: one agent or one team's marker on the map. Place: a named spot such as a floor, the plaza or the Chief's office. Teleport: move the player to a spot at once, with an effect. Needs you: the existing list of asks waiting on the user.

## Requirements

### 1. The map

1. The map slot in the tablet SHALL show a flat 2D map of the island, with the HQ, the plaza and the roads.
2. The map SHALL list the floors of the HQ (and of each studio's tower) in a sidebar next to the map, with the team name on each team floor, and SHALL show a picked floor as a plan from above.
3. Each agent SHALL be a dot. Its place SHALL be where the agent really is: its desk on its floor, or its current spot if it is elsewhere.
4. Each dot SHALL show the agent's state with a color and a shape, so color is not the only sign. States are the existing ones: idle, working, needs you, stuck, offline.
5. (Not built) Each team SHALL show as a group marker at its floor, with its member count and the worst state among its members. The map model works the marker out, but the Map tab does not draw it.
6. WHEN an agent changes state, place or leaves staff, its dot SHALL update within 1 second.
7. The map SHALL show the player's own position and direction.
8. Hovering or focusing a dot SHALL show the name, role and current task.
9. The map SHALL stay readable with up to 40 dots. Dots on the same floor or spot SHALL spread so each can be clicked.

### 2. Teleport

1. Picking a dot and pressing Go (or double-clicking it) SHALL move the player next to that agent, facing the agent.
2. Picking a place (a building, a floor, a spot such as the plaza) and pressing Go SHALL move the player there. Quick trips (such as the Chief of Staff or the plaza) go in one click.
3. The move SHALL show a short dust animation at the start and the end, under 1 second in all.
4. The map SHALL close after a teleport and the player SHALL keep control.
5. IF the target floor is not ready, the teleport SHALL wait for the existing readiness check and SHALL NOT drop the player into an empty room. A "going there" state SHALL show meanwhile.
6. IF the agent is offline or has no place, the dot SHALL be dimmed and picking it SHALL say why. It SHALL NOT move the player.
7. The player SHALL NOT land inside a wall or furniture. The spot SHALL be a free spot near the agent.
8. A teleport SHALL work from outside and from any floor.
9. The player SHALL NOT teleport while a full-screen hub view is the only thing preventing input, such as a zoomed board, unless that view closes first.

### 3. Next that needs me

1. One key SHALL jump to whoever needs the user next: the agent with the oldest item in Needs you.
2. The key SHALL work with the tablet closed and with it open.
3. The key SHALL NOT fire while the user types in a text field.
4. Pressing it again SHALL go to the next oldest item. After the last, it SHALL go back to the first.
5. IF nothing needs the user, the key SHALL say so and not move.
6. Arriving SHALL open the tablet's Needs you item for that agent, or show it as a small prompt, so the user can answer at once.
7. The key SHALL be listed in the map and in the tablet's key help.
8. The key SHALL NOT clash with existing office or tablet keys.

### 4. Performance

1. WHEN the map is closed, it SHALL cost no per-frame work and no extra render pass.
2. The map SHALL be drawn with 2D DOM, SVG or a 2D canvas. It SHALL NOT add a second 3D scene.
3. Updates SHALL be driven by store changes, not by a timer every frame.
4. Opening the map SHALL NOT drop the frame rate below the office's current budget on the reference machine.
5. Dot positions SHALL be computed from data already in memory. The map SHALL NOT scan the 3D scene every frame.

### 5. Quality

1. Everything SHALL work in both themes, use brand tokens only (`var(--polly-*)` in CSS, `brand` in TS) and not break in a plain browser. With no backend it SHALL run on the built-in demo data.
2. The map SHALL be usable by keyboard: arrows to move between dots and floors, Enter to teleport, Esc to close.
3. All text SHALL be in plain language.
4. No backend change beyond reading existing agent, team and approval data. If something is missing, the spec SHALL name it instead of adding it silently.
5. Pure logic (projection, spreading, ordering, landing spot) SHALL have tests.
