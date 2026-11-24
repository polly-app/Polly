// Boards on the hall's screens (spec meeting-agent), pure: what a board's picture says from afar
// (the space card's layout: who put it up, its kind, title, summary and key numbers) and the
// letters for an agent with no face yet.

import type { BoardPayload, ScreenNumber } from "../../shared/net";
import type { CardView } from "../spaces/screens/spaceCard";

/** The board templates' names, as their picture's chip says them. */
export const BOARD_KINDS: Readonly<Record<string, string>> = {
  dashboard: "Dashboard",
  timeline: "Timeline",
  takeaways: "Takeaways",
  actions: "Action items",
  decisions: "Decisions",
  compare: "Comparison",
  agenda: "Agenda",
};

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** A board's picture: the space card's layout, said for a board. */
export function boardCard(board: BoardPayload, agentName: string | null, screen: ScreenNumber): CardView {
  const p = board.picture;
  return {
    title: p.title || board.title,
    owner: agentName ? `${agentName}, agent` : "Meeting board",
    word: (p.kind && BOARD_KINDS[p.kind]) || "Board",
    letters: initials(agentName ?? "Board"),
    summary: p.summary,
    highlights: p.highlights,
    updated: `Screen ${screen}`,
    version: 0,
    foot: "Board · walk up or press F for the live page",
  };
}
