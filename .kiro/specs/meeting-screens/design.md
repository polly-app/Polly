# Design: Meeting screens

## Overview

The meeting view (`meetings`) gains `screens`, four slots with what each shows. The office room owns them, so every client draws the same thing. Shares use the boardroom's path (capture, then claim, then publish), with the claim now naming a screen. One component, `meeting/MeetingScreens.tsx`, draws the four faces; a full view overlay and the F menu sit on top.

## Messages

In `web/src/shared/net/voice.ts` (the share lock lives there today):

```ts
export type ScreenClaimMsg = { t: "screen-claim"; screen?: 1 | 2 | 3 | 4 };
export type ScreenReleaseMsg = { t: "screen-release"; screen?: 1 | 2 | 3 | 4 };
```

No `screen` means the boardroom, so old clients and the boardroom are unchanged. The `screen` broadcast stays for the boardroom.

In `web/src/shared/net/meeting.ts`:

```ts
type ScreenContent =
  | { kind: "empty" }
  | { kind: "share"; holder: string }
  | { kind: "board"; boardId: string; title: string }; // filled by meeting-agent
// MeetingView gains
screens: [ScreenContent, ScreenContent, ScreenContent, ScreenContent];
twoShares: boolean;
```

| Message | From | Who may send |
| --- | --- | --- |
| `screen-clear { screen }` | client | host |
| `screen-move { from, to }` | client | host (swaps) |
| `meeting-settings { twoShares }` | client | host |

## Office room

- `screen-claim { screen }`: granted when the sender is present, that screen is not a share, and the count of shares is below 1 (or 2 with `twoShares`). A board on that screen is pushed aside: the room keeps it as `under` on the slot and puts it back on release. Refused: the room sends `meeting` back unchanged and the client reads the holder from it.
- No screen named: S1, else the first slot that is not a share.
- Released on `screen-release`, on leaving the hall (presence update), on `left`, and on `meeting-end`.
- The whole `meeting` object is stored on each change, as in `meetings`.

## Web

| File | Job |
| --- | --- |
| `meeting/MeetingScreens.tsx` | Draws the four faces from `meetingStore`: empty picture (title, agenda, who's here, redrawn on change only), share as a `VideoTexture` (`voice/videoTexture.ts`), board slot left for `meeting-agent` |
| `meeting/shareToScreen.ts` | The click path: busy check from the store, `getDisplayMedia` first, then `screen-claim { screen }`, then `publishTrack` with the boardroom's settings, or stop the track on refusal |
| `meeting/ScreenMenu.tsx` | F menu at a screen: Share here, Stop sharing, Full view; host: Clear, Move to |
| `meeting/FullView.tsx` | Overlay: the share's `<video>` element from the same track (`track.attach()`), or the board frame; close button; Esc; laid out to leave the bottom band clear so discs stay in view |
| `meeting/screenPrompt.ts` | 5 Hz proximity and view check for the F hint, no `useFrame` |
| `voice/lkSession.ts` | Subscribe to each present share holder's screen track while I am present in the hall |
| `voice/theater.ts` | Takes a screen pose; the meeting passes `MEETING_SCREENS[n]` |

The empty picture is one canvas per screen, redrawn only when the title, agenda or roster change. Shares reuse the boardroom's video texture code, so no new program.

## Testing

- Guards for the new message fields; old `screen-claim` with no screen still parses.
- `server/test/meeting.screens.test.ts`: claim per screen, one-share limit, two with the setting, refusal, board pushed aside and restored, release on leaving the hall and on `left`, host-only clear and move.
- Headless Chrome with fake media: share onto S2, a second tab sees it, full view, stop.
