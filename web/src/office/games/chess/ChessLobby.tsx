// "Play an agent" in a chess table's lobby card (spec game-room-play, C1), while I sit alone at it:
// my agents from my own backend (`GET /games/agents`), each with its face; a working one is not
// offered (it says "Busy"). With no backend that has games (the demo's data), the office's agents
// are listed and play with the built-in pick. Picking one seats it opposite me; it walks over.

import { useEffect, useState } from "react";
import "./chess.css";
import type { Agent } from "../../hub/contract";
import { useAgentAvatars } from "../../hub/avatars";
import { Face } from "../../hub/Face";
import type { HudProps } from "../types";
import { type AgentRow, listAgents, playAgent } from "./agentBridge";
import type { ChessStation } from "./chessStore";

type Row = AgentRow;

export function ChessLobby({ st, view, me }: HudProps) {
  const avatarOf = useAgentAvatars();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<{ agents: Row[]; demo: boolean } | null>(null);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setList(null);
    void listAgents().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [open]);

  const alone = view.seats.length === 1 && view.seats[0].kind === "person" && view.seats[0].id === me;
  const agentSeat = view.seats.find((s) => s.kind === "agent");
  if (agentSeat) return <p className="gm-line ch-lobby-line">{agentSeat.name} is on the way to the table.</p>;
  if (!alone) return null;

  const lookOf = (r: Row): string => avatarOf({ id: r.id, appearance: r.appearance } as Agent);

  const pick = async (r: Row, demo: boolean) => {
    if (picking) return;
    setPicking(r.id);
    const why = await playAgent(st as ChessStation, { id: r.id, name: r.name, look: lookOf(r) }, demo);
    setPicking(null);
    if (why) setBusy((b) => ({ ...b, [r.id]: why }));
    else setOpen(false);
  };

  if (!open) {
    return (
      <button type="button" className="gm-btn ch-play-agent" tabIndex={-1} onClick={() => setOpen(true)}>
        Play an agent
      </button>
    );
  }
  return (
    <div className="ch-agents">
      <div className="ch-agents-head">
        <span>Play an agent</span>
        <button type="button" className="ch-link" tabIndex={-1} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      {!list && <p className="gm-quiet">Looking for your agents</p>}
      {list && list.agents.length === 0 && <p className="gm-quiet">No agents yet. Hire one from the tablet.</p>}
      {list && list.demo && list.agents.length > 0 && <p className="gm-quiet">No backend here: the agent plays a built-in pick.</p>}
      {list && list.agents.length > 0 && (
        <ul className="ch-agent-list">
          {list.agents.map((r) => {
            const why = busy[r.id] ?? (r.idle ? null : "Busy");
            return (
              <li key={r.id}>
                <button type="button" tabIndex={-1} disabled={!!why || picking !== null} title={why ?? undefined} onClick={() => void pick(r, list.demo)}>
                  <Face avatar={lookOf(r)} size="sm" />
                  <span className="ch-agent-name">{r.name}</span>
                  <span className="ch-agent-state">{picking === r.id ? "Asking" : (why ?? "")}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
