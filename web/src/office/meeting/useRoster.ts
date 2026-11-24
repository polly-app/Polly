// Names and faces of the people in the shared office, me included, for the meeting's cards.

import { useMemo } from "react";
import { useCharacterState } from "../characters/store";
import { savedName, usePresence } from "../multiplayer/session";

export type RosterPerson = { id: string; name: string; avatar: string; you: boolean };

export function useRoster(): { me: string | null; people: RosterPerson[]; who: (id: string) => RosterPerson } {
  const p = usePresence();
  const { user } = useCharacterState();
  return useMemo(() => {
    const me = p.selfId;
    const people: RosterPerson[] = p.people.map((x) => ({ id: x.id, name: x.name, avatar: x.avatar, you: false }));
    const mine: RosterPerson | null = me ? { id: me, name: savedName() || "You", avatar: user.avatar, you: true } : null;
    const all = mine ? [mine, ...people] : people;
    const byId = new Map(all.map((x) => [x.id, x]));
    const who = (id: string): RosterPerson => byId.get(id) ?? { id, name: "Someone who left", avatar: user.avatar, you: false };
    return { me, people, who };
  }, [p.selfId, p.people, user.avatar]);
}

/** "You" for me, else the name. */
export const called = (x: RosterPerson): string => (x.you ? "You" : x.name);
