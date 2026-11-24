// A board in the full view (spec meeting-agent): the same page as on the screen, in the spaces
// frame, the largest 16:9 that fits the stage. Registered with ScreenHud's `registerBoardView`.

import { useMemo } from "react";
import { SpaceFrame } from "../../spaces/SpaceFrame";
import { useAgentRoom } from "../agentStore";

export function FullBoard({ boardId, title }: { boardId: string; title: string }) {
  const board = useAgentRoom().boards.get(boardId);
  const doc = useMemo(() => (board ? { version: 1, html: board.html, state: {} } : null), [board]);
  if (!board || !doc) return <p className="ms-stage-wait">{title}</p>;
  return <SpaceFrame className="ms-board-full" spaceId={board.boardId} doc={doc} title={board.title} surface="screen" saves={false} />;
}
