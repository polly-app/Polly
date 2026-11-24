# Design: Meetings

## Overview

The meeting lives in the office room (`server/src/officeRoom.ts`) as one small object in storage, so hibernation keeps it. Clients learn it from a `meeting` broadcast, as they learn the share holder from `screen` today. The web side has a new `web/src/office/meeting/` folder: a store, the tablet section, the invite card, the seated view and the camera disc. Hall voice is a change to `hearing.ts` (one room becomes a list). No backend or Swift changes.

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
- **Present** is worked out from presence: a person in `invited` whose position is inside `MEETING_HALL` on HQ level 28. `inMeetingHall(state)` mirrors `inBoardroomSpace` and shares the rect from `meeting-floor` through `@polly/net` (the rect constant moves to `shared/net/meeting.ts`, the layout imports it, a test checks they match).
- **Seats:** when a person becomes present, the room gives the lowest free seat number from 0 to 11 that is not the agent's seat; none free gives `null`. Seats stay theirs until they leave the hall.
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
| `meeting/InviteCard.tsx` | HUD card: Join, Not now; host's ask cards |
| `meeting/joinMeeting.ts` | Lift or teleport to 28, then walk to the seat the room gives (the walk uses the explore nav like the talk layer does) |
| `meeting/hallGate.ts` | A blocker across the hall doorway for people not invited, plus the "Meeting in progress" prompt |
| `meeting/SeatCamera.ts` | Seated framing; turn to screen N (`theater.ts`, generalised to take a screen pose); 0 back |
| `meeting/CameraDisc.tsx` | The disc (below) |
| `meeting/meeting.css` | Card and section styles on `--pf-*` tokens |

Seat sitting reuses the talk layer's sit and stand poses (`office/talk/`). Keys: `onShortcut("Digit1".."Digit4", "Digit0")` gated on seated and tablet closed; `hubKeys.ts` only reads digits while the tablet is open, so they do not clash (task 1 greps for other users).

## Hearing (`voice/hearing.ts`)

```ts
export type VoiceRoom = { id: "boardroom" | "meeting-hall"; building: string; level: number; rect: FloorRect; members?: ReadonlySet<string> };
export const ROOMS: readonly VoiceRoom[];
```

- `inBoardroom` becomes `roomOf(place)`; both in the same room gives gain 1, one in and one out gives 0.
- For the meeting hall, `members` is the meeting's invited set: a non-member in the hall hears nothing and is heard by no one.
- `linkStep` company: someone else in my room, as now, for any room.
- The `Boardroom` type and `BOARD` in `lkSession.ts` become the list; the boardroom's share code keeps working (screen share on the meeting screens is `meeting-screens`).

## Camera disc (`meeting/CameraDisc.tsx`)

- One mesh per disc: a flat cylinder (0.7 m, 0.06 m thick) with the video as a `VideoTexture` on the front cap through a circular mask in the shader of the existing camera bubble material, a lighter rim material on the side and a ring on the front edge. No new program: the bubble's material is reused with a `uRound` uniform set in both cases (task 1 confirms the bubble material; if it must change, it changes for both shapes at once so only one program exists).
- Name along the inside bottom edge: a canvas texture drawn once per name, on a thin ring over the video.
- Billboard on yaw only: `rotation.y = atan2(cam.x - x, cam.z - z)` each frame for visible discs only.
- Height: head top from the rig template plus 0.08 m gap plus 0.35 m. Seated tops come out at `DISC_TOP_SEATED`; a test checks the sum.
- Rim lights in the person's colour while LiveKit reports them speaking (`ActiveSpeakersChanged`), replacing `VoiceMarks`' ring for that person.
- Away from the table (standing more than 1.5 m from their seat) the disc eases to the head bubble's size over 0.3 s.
- Off the Meeting floor `VoiceMarks` draws the bubble as now.
- `mix.ts`: `pickCameras(..., cap)` takes `MAX_PEOPLE` while I am present in the meeting, else `CAMERA_CAP`.

## Testing

- `shared/net/__tests__/meeting.test.ts`: guards accept good messages, clamp and refuse bad ones.
- `server/test/meeting.test.ts`: start, a second start refused, invite, ask and let in, seat assignment, host-only refusals, host hand-off when the host leaves, end on 60 s empty via `runDurableObjectAlarm`, state survives a restart.
- `voice/__tests__/hearing.test.ts`: rooms list, meeting members only, foyer and huddle are proximity.
- `meeting/__tests__/`: seat camera poses, disc height sum, store reducers.
- By hand: two browser tabs and a Node bot over the real sockets (`#cloudflare-worker` testing).
