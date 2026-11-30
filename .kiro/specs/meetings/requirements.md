# Requirements Document

## Introduction

Phase 2 of `docs/plans/meeting-floor.md`. People in a shared office start a meeting, invite each other, walk or ride to the Meeting floor (level 28, spec `meeting-floor`) and sit at the round table. In the hall everyone in the meeting hears everyone. Each person's camera is a round disc floating just above their avatar's head.

Builds on `multiplayer-presence` (office room, presence), `voice-and-boardroom` (LiveKit, hearing, cameras) and `meeting-floor` (seats, hall rect, screens).

**Out of scope:** screen content and share on the meeting screens (`meeting-screens`), the meeting agent (`meeting-agent`, `meeting-agent-voice`), captions and notes (`meeting-notes`). The four screens keep showing an empty state, now with the meeting title and who is here.

**Terms.**
- Meeting: one per office at a time, held in the office room Durable Object while it lasts.
- Host: whoever started the meeting, or whoever the host handed the role to.
- Invited: people the host asked in. Present: people in the meeting who are inside the hall.
- Camera disc: a person's camera video on a round disc above their avatar's head.

## Requirements

### 1. Start a meeting

**User story:** As someone in a shared office, I want to start a meeting from my tablet, so I can gather people in one place.

1. The tablet SHALL have a new **Meetings** section with "Start a meeting", filled through `registerHubSlot` (no edit to `Hub.tsx`).
2. The form SHALL take a title (1 to 80 characters) and a pick of people now in the office. It SHALL offer "Copy office link" for people not in the office.
3. Any person in the office SHALL be able to start one. The starter SHALL be the host.
4. While a meeting runs, "Start a meeting" SHALL show the running one (title, host, who's in) with Join instead. An office SHALL have at most one meeting.
5. In a single-player office (no shared office), the section SHALL say meetings need a shared office and offer to make one.

### 2. Invites and entry

**User story:** As an invited person, I want a clear card that takes me to the meeting in one click.

1. Each invitee SHALL get a HUD card: "<Name> invited you to <Title>", with Join and Not now. Not now SHALL hide it; the Meetings section keeps Join.
2. Join SHALL take the person to level 28 (the lift, or the map's teleport when not in the HQ) and walk them to a free seat, then sit them down.
3. Invited people SHALL enter the hall freely.
4. Anyone else who reaches the hall's doorway SHALL be stopped at it with "Meeting in progress" and an "Ask to join" button. The host SHALL get the ask as a card with Let in and Not now. Let in SHALL add them to the invited list.
5. Seats SHALL be given by the office room, one person per seat, never the agent's seat. With all 11 people seats taken, a joiner SHALL stand in the hall.
6. The host SHALL be able to invite more people during the meeting.

### 3. End and hand over

1. The host SHALL be able to end the meeting for everyone. People SHALL stay where they are, standing up.
2. The meeting SHALL end when the last person in it leaves the hall, after a 60 s grace period (so a reload does not end it).
3. The host SHALL be able to hand the host role to anyone present. If the host leaves the office, the role SHALL pass to the person present longest.
4. When a meeting ends, the room SHALL clear all its state.

### 4. Seated view

**User story:** As someone at the table, I want to see the table and the screens without fighting the camera.

1. Sitting at a meeting seat SHALL frame the table with the screens around it.
2. Keys 1 to 4 SHALL turn the view to that screen (theater view for it). 0 SHALL turn back to the table. These keys SHALL work only while seated and the tablet is closed.
3. Esc or E SHALL stand up. Standing SHALL keep the person in the meeting while inside the hall.

### 5. Hall voice

1. In the hall, everyone in the meeting SHALL hear everyone at full volume, like the boardroom.
2. People in the foyer or the huddle corner SHALL use normal proximity voice and SHALL NOT hear the hall.
3. `hearing.ts`'s single `BOARDROOM` SHALL become a list of rooms: the level 27 boardroom and the meeting hall.
4. Being in a meeting with at least one other present person SHALL count as company for `linkStep`.
5. Only people in the meeting SHALL be heard in the hall. Someone standing in the hall uninvited (not possible by rule 2.4, but on a race) SHALL hear nothing from it.

### 6. Camera discs

**User story:** As someone in a meeting, I want to see each person's face right above their avatar, so the avatar and the face read as one person.

1. A person with their camera on SHALL show a round disc about 0.62 m across, just above the avatar's head with a small gap (0.16 m, holding the disc's mic and camera marks), so head and hair stay visible.
2. The disc SHALL have a thick light rim like a coin's edge.
3. The person's name SHALL be written along the inside bottom edge, over the video, and SHALL replace their name tag while the camera is on.
4. The disc SHALL turn to face the viewer around its upright axis only. The avatar SHALL keep facing the table.
5. The rim SHALL light in the person's colour while they talk, replacing the talking ring.
6. The disc SHALL follow the avatar sitting, standing and walking. Away from the table it SHALL shrink to the head bubble's size.
7. Camera off: a person present in the running meeting keeps their disc, showing their initials on their colour. Anyone else: no disc; the usual name tag and talking ring.
8. A seated disc's top SHALL stay under the screens' bottom edge (`DISC_TOP_SEATED` from `meeting-floor`).
9. Elsewhere in the office, the camera bubble SHALL keep its current shape.
10. In a meeting, every present person's camera SHALL show (up to 16, low layer) instead of the 8 nearest. Cameras SHALL stay off until each person turns theirs on.

### 7. Meeting sign and empty screens

1. The foyer sign SHALL show the running meeting's title, host and who's inside, or "No meeting right now".
2. The four screens' empty state SHALL show the title, and who's here.

### 8. Rules and limits

1. All meeting messages SHALL be checked by shared pure guards in `web/src/shared/net/meeting.ts`, used by both `web/` and `server/`.
2. Host-only actions (end, hand over, invite, let in) SHALL be refused from anyone else.
3. Meeting messages SHALL be rate-limited per socket like other messages. No new timer SHALL run while the office is idle.
4. No agent data SHALL go to the Worker in this spec.
5. `cd server && pnpm test`, `cd web && pnpm test` and both typechecks SHALL pass.
