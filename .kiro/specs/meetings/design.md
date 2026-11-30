# Design: Meetings

## Overview

The meeting lives in the office room as one small object in storage, so hibernation keeps it. Its rules are in `server/src/meeting.ts` (`OfficeMeeting`), which `server/src/officeRoom.ts` creates and feeds. Clients learn it from a `meeting` broadcast, as they learn the share holder from `screen` today. The web side has a new `web/src/office/meeting/` folder: a store, the tablet section, the invite card, the seated view and the camera disc. Hall voice is a change to `hearing.ts` (one room becomes a list). No backend or Swift changes.

## Messages (`web/src/shared/net/meeting.ts`)

Pure, no DOM or Workers types, parsed before presence messages like `table.ts`.

| Message | From | Body | Who may send |
| --- | --- | --- | --- |
| `meeting-start` | client | `{ title, invited: id[] }` | anyone, when none runs |
| `meeting-invite` | client | `{ ids: id[] }` | host |
| `meeting-ask-join` | client | `{}` | anyone not invited, on level 28 |
| `meeting-let-in` | client | `{ id }` | host |
| `meeting-host` | client | `{ id }` | host; target present |
| `meeting-end` | client | `{}` | host |
| `meeting` | server | `{ m: MeetingView \| null }` | to all, on every change and on join |
| `meeting-asked` | server | `{ id, name }` | to host |

```ts
type MeetingView = {
  id: string;            // 64 random bits, hex
  title: string;         // 1..80 chars
  hostId: string;
  invited: string[];     // presence ids, at most 16
  present: { id: string; seat: number | null; since: number }[];
  startedAt: number;
};
```

The plan's `meeting-join` is not a message: presence already carries position and space, so the room sees someone enter the hall. Guards clamp titles, cap lists at `MAX_PEOPLE` (16) and check ids with `PEER_ID`. Later specs add their messages to the same module.

## Office room

- State: `meeting: MeetingView | null`, stored under `"meeting"` on each change.
- **Present** is worked out from presence: a person in `invited` whose position is inside the hall on HQ level 28. `inMeetingHall(state)` mirrors `inBoardroomSpace` and shares the rect with `meeting-floor` through `@polly/net` (`MEETING_HALL_RECT` in `shared/net/meeting.ts`, the layout imports it, a test checks it against the walls). The check shrinks the rect by `HALL_DOOR_INSET` (0.2 m), so standing in a doorway does not count.
- **Seats:** when a person becomes present, the room gives the next free seat in `SEAT_ORDER` (1, 5, 9, 3, 7, 11, 2, 6, 10, 4, 8), so people spread round the table and face each other; never the agent's seat (0); none free gives `null`. Seats stay theirs until they leave the hall. A seat that frees up goes to whoever has stood longest (`nextPresent`).
- **Grace:** when `present` goes empty, the room stores `emptySince`. The existing 5 s ghost alarm ends the meeting once 60 s pass. No new alarm or timer: with nobody connected the alarm stops and the next connect checks `emptySince` on start.
- **Host leaves the office:** on `left`, the role passes to the present person with the oldest `since`; with nobody present, to the oldest invited person still connected; else the meeting ends.
- **Rate limits:** meeting messages share the socket's token bucket; `meeting-ask-join` at most one per 10 s per socket.

Budget: a meeting adds only change broadcasts (free, outgoing) and the client's few messages. No new row writes beyond one `put` per change.

## Web

| File | Job |
| --- | --- |
| `meeting/meetingStore.ts` | The `meeting` view, my role, my seat, the pending invite and ask cards |
| `meeting/meetingApi.ts` | Sends meeting messages over the presence session |
| `meeting/MeetingsSection.tsx` | Tablet section via `registerHubSlot`: start form, running meeting, invite more, end, hand over |
| `meeting/MeetingHud.tsx` | HUD cards: Join, Not now; host's ask cards (Let in, Not now); the "Meeting in progress" prompt with Ask to join |
| `meeting/joinMeeting.ts` | Lift (when standing in an HQ lift cabin) or the map's teleport to 28; then `MeetingDirector.tsx` walks the body into the hall and to the seat the room gives, along a path from the floor's nav grid (`seatPlaces.ts` `personPath`) |
| `meeting/hallGate.ts` | A blocker across the hall doorway for people not invited, plus the "Meeting in progress" prompt |
| `meeting/SeatCamera.ts` | Seated framing; turn to screen N (`voice/theaterShot.ts` `theaterShot`, which takes any screen's pose, through `seatPlaces.ts` `screenShot`); 0 back |
| `meeting/CameraDisc.tsx` | The disc (below) |
| `meeting/meeting.css` | Card and section styles on `--pf-*` tokens |

Sitting is done by `meeting/MeetingDirector.tsx`: the body is held in the chair (`playerControl.puppet`) and lowered with the agents' sit blend (`interior/agentBehavior.ts` `seatBlend`). Keys: `meeting/seatKeys.ts`, a window listener installed by `main.tsx` ahead of the tablet's, reads 1 to 4, 0, Esc and E only while seated and the tablet is closed; `hubKeys.ts` only reads digits while the tablet is open, and no `onShortcut` takes a digit, so they do not clash.

## Hearing (`voice/hearing.ts`)

```ts
export type VoiceRoom = { id: "boardroom" | "meeting-hall"; building: string; level: number; rect: FloorRect; members?: ReadonlySet<string> };
export const MEETING_HALL_ROOM; // the hall, next to BOARDROOM
hearing(me, peers, rooms: Boardroom | readonly Boardroom[], subscribed);
```

There is no `ROOMS` constant: `lkSession.ts` builds the list each step (`BOARD` and `HALL`, the hall with `members` while a meeting runs).

- `roomOf(place, rooms)` is added next to `inBoardroom` (kept, also as `inRoom`); both in the same room gives gain 1, one in and one out gives 0.
- For the meeting hall, `members` is the meeting's invited set: a non-member in the hall hears nothing and is heard by no one.
- `linkStep` company: someone else in my room, as now, for any room.
- The `Boardroom` type stays, as a `VoiceRoom` with optional `id` and `members`; `BOARD` in `lkSession.ts` is the first entry of the list; the boardroom's share code keeps working (screen share on the meeting screens is `meeting-screens`).

## Camera disc (`meeting/CameraDisc.tsx`)

- Four draw calls per disc, geometries shared by every disc: the rim (a front ring and a short open cylinder for the coin's edge, 0.085 of the disc's size thick), the shade (inner lip and back), the video face (a circle, the `VideoTexture` cropped to cover it by a texture transform) and the name. Disc 0.62 m across (`DISC` from `meeting-floor`). No new program: all materials are `MeshBasicMaterial` like the bubble's (`meeting/discMaterials.ts`, warmed at load), no `uRound` uniform.
- Name along the inside bottom edge: a canvas texture drawn once per name (`meeting/discName.ts`), over the video.
- Camera off, or no picture yet: the person's initials on their colour; under the disc, two round marks for mic and camera (`meeting/discBadges.ts`). A camera with no picture for 5 s is subscribed again (`refreshCamera`).
- Billboard on yaw only: `rotation.y = atan2(cam.x - x, cam.z - z)` each frame for visible discs only.
- Height: the head bone plus 0.14 m to the head's top (`HEAD_BONE_TO_TOP`), plus the 0.16 m gap, plus half the disc (`discCentreY`). Seated tops come out at `DISC_TOP_SEATED`; a test checks the sum.
- Rim lights in the person's colour while LiveKit reports them speaking (`ActiveSpeakersChanged`), replacing `VoiceMarks`' ring for that person.
- Away from the table (more than 1.5 m from their seat, or no seat) the disc eases to the head bubble's size (`DISC_AWAY_SIZE`, 0.56 m) over 0.3 s.
- On the Meeting floor `VoiceMarks` draws the disc for anyone with a camera and for everyone present in the meeting. Off the Meeting floor it draws the bubble as now.
- `mix.ts`: `pickCameras(..., cap)` takes `MAX_PEOPLE` while I am in the meeting hall and a meeting runs, else `CAMERA_CAP` (the cap is chosen in `lkSession.ts`).

## Testing

- `shared/net/__tests__/meeting.test.ts`: guards accept good messages, clamp and refuse bad ones.
- `server/test/meeting.test.ts`: start, a second start refused, invite, ask and let in, seat assignment, host-only refusals, host hand-off when the host leaves, end on 60 s empty via `runDurableObjectAlarm`, state survives a restart.
- `voice/__tests__/hearing.test.ts`: rooms list, meeting members only, foyer and huddle are proximity.
- `meeting/__tests__/`: seat camera poses, disc height sum, store reducers.
- By hand: two browser tabs and a Node bot over the real sockets (`#cloudflare-worker` testing).

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Meeting rules in `officeRoom.ts` -> in their own module, `OfficeMeeting`, created by the room. `server/src/meeting.ts`, `server/src/officeRoom.ts`.
- Hall rect `MEETING_HALL` moved to the wire module -> `MEETING_HALL_RECT`, with the presence check shrunk by `HALL_DOOR_INSET` (0.2 m). `web/src/shared/net/meeting.ts`.
- Lowest free seat -> next free seat in `SEAT_ORDER`, spread round the table; a freed seat goes to who stood longest. `web/src/shared/net/meeting.ts`.
- `InviteCard.tsx` -> the cards live in `MeetingHud.tsx`. `web/src/office/meeting/MeetingHud.tsx`.
- Walk and sit in `joinMeeting.ts` with the talk layer's poses -> `MeetingDirector.tsx` walks, puppets and sits with the agents' `seatBlend`. `web/src/office/meeting/MeetingDirector.tsx`.
- Digit keys through `onShortcut` -> a window listener, `seatKeys.ts`. `web/src/office/meeting/seatKeys.ts`.
- `theater.ts` generalised -> `theaterShot` in `theaterShot.ts` takes the screen pose. `web/src/office/voice/theaterShot.ts`, `web/src/office/meeting/seatPlaces.ts`.
- `ROOMS` list in `hearing.ts`, `inBoardroom` replaced -> `MEETING_HALL_ROOM` added, `hearing()` takes a list, `roomOf` added, `inBoardroom` and `Boardroom` kept; the list is built in `lkSession.ts`. `web/src/office/voice/hearing.ts`, `web/src/office/voice/lkSession.ts`.
- Disc as one cylinder with the bubble's shader and a `uRound` uniform -> four `MeshBasicMaterial` draw calls, no custom shader. `web/src/office/meeting/CameraDisc.tsx`, `web/src/office/meeting/discMaterials.ts`.
- Disc 0.7 m, 0.08 m gap, height from the rig template -> 0.62 m, 0.16 m gap with mic and camera marks, height from the head bone. `web/src/office/interior/meetingFloor.ts`, `web/src/office/meeting/seatPlaces.ts`.
- Camera off: no disc -> a present person keeps a disc with their initials. `web/src/office/voice/VoiceMarks.tsx`, `web/src/office/meeting/discBadges.ts`.
- Camera cap 16 while I am present -> while I am in the hall and a meeting runs. `web/src/office/voice/lkSession.ts`.
