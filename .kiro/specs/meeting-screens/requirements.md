# Requirements Document

## Introduction

Phase 3 of `docs/plans/meeting-floor.md`. The four screens in the meeting hall (`meeting-floor`) come alive in a meeting (`meetings`): each shows an empty state or a person's shared desktop, with a menu at the screen, a theater view per screen and a full view overlay. Boards from the agent use the same screens and arrive in `meeting-agent`; this spec leaves room for them.

**Out of scope:** boards and the agent, captions. The level 27 boardroom share keeps working as it does.

**Terms.**
- Screen content: what one screen shows: `empty`, `share` (a person's desktop) or `board` (from `meeting-agent`).
- Screen lock: the office room's per-screen record of who shares onto it.
- Full view: a large overlay over the room with what one screen shows.

## Requirements

### 1. What a screen shows

1. Each of the four screens SHALL show one of: empty (the meeting title, its host and who's here), a board, or a person's shared desktop. (Not built: the agenda on the empty picture.)
2. With no meeting, the screens SHALL show the floor's empty picture from `meeting-floor`.
3. A share SHALL render as a video texture, as the boardroom display does.
4. Only people present in the meeting SHALL subscribe to a meeting screen's share, and only while inside the hall.

### 2. Sharing onto a screen

**User story:** As someone in a meeting, I want to put my desktop on a screen of my choice, so everyone can follow along.

1. The share flow SHALL match the boardroom: `getDisplayMedia` before any await, then a claim that names the screen, `screen-claim { screen }`.
2. Each screen SHALL have its own lock in the office room. A claim SHALL be granted only when that screen holds no share and the sender is present in the meeting.
3. **One share at a time by default.** A host setting "Allow two shares" SHALL allow two at once. A claim past the limit SHALL be refused with who is sharing.
4. A refused claim SHALL stop the captured track and never publish.
5. A share SHALL stop when the sharer stops it, leaves the hall, leaves the meeting or disconnects. The screen SHALL go back to what it showed before, or empty.
6. A share with no screen named SHALL go to Screen 1 (S1), or the first free screen when S1 is busy.
7. The boardroom share (`screen-claim` with no screen, on level 27) SHALL keep working unchanged.

### 3. The screen menu (F)

1. Walking up to a screen or sitting with it in view SHALL show the hint "F Screen <n>".
2. F SHALL open the screen's menu: Share my screen here, Stop sharing (when it is mine), Full view.
3. The host SHALL also get Clear (ends a share or removes a board on that screen) and Move to screen N.
4. Move SHALL move what the screen shows to another screen, swapping with it.

### 4. Theater and full view

1. Seated, keys 1 to 4 SHALL turn to that screen, as `meetings` set up. 0 SHALL turn back.
2. Clicking a screen, or Full view in its menu, SHALL open a full view overlay with what it shows and a close button in the corner. Esc SHALL close it.
3. The full view SHALL leave the camera discs in view below it, so faces stay visible while reading a share.
4. A share in full view SHALL be drawn from the same video track, not a second subscription.

### 5. Limits and budget

1. A budget line SHALL go into `#livekit-voice` before shipping: one 1 Mbps share to 5 viewers is about 2.3 GB an hour of the 50 GB a month.
2. Share encoding SHALL stay as the boardroom's: 1280 x 720, 15 fps, 1 Mbps, `contentHint = "detail"`.
3. Screen messages SHALL be checked by shared guards in `web/src/shared/net/`. Tests SHALL pass on both sides.
