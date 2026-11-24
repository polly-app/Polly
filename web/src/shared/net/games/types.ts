// Types every game module shares. `gameRoom.ts` re-exports them with the messages.

/** A seat at a game: a person, or an agent seated by (and played through the page of) its owner. */
export type Seat =
  | { kind: "person"; id: string; name: string }
  | { kind: "agent"; owner: string; agentId: string; name: string; look: string };

/** Index into the station's seats (chess: 0 white, 1 black). */
export type SeatIndex = number;

/** What a move gives: the new state and what to tell people, or null when it is refused. */
export type Step<S, E> = { s: S; events: E[] } | null;

/** The person id a seat speaks for (an agent seat: its owner). */
export const seatOwner = (s: Seat): string => (s.kind === "person" ? s.id : s.owner);
