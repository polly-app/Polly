// The running meeting as the screens and the foyer sign say it: title, host, who is in the hall.
// Changes only when one of those does, so the canvases are drawn again only then.

import { useMemo, useSyncExternalStore } from "react";
import { presence, savedName } from "../../multiplayer/session";
import { boardFor } from "../meetingRules";
import { meetingStore } from "../meetingStore";
import type { MeetingBoard } from "./emptyPicture";

const key = (b: MeetingBoard | null) => (b ? JSON.stringify(b) : "");

export function useMeetingBoard(): MeetingBoard | null {
  const k = useSyncExternalStore(
    (l) => {
      const a = meetingStore.subscribe(l);
      const b = presence.subscribe(l);
      return () => {
        a();
        b();
      };
    },
    () => {
      const p = presence.get();
      return key(boardFor(meetingStore.get().view, p.people, p.selfId, savedName()));
    },
  );
  return useMemo(() => (k ? (JSON.parse(k) as MeetingBoard) : null), [k]);
}
