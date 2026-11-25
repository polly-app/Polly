// The ways into an agent's computer from the tablet, each one line in the file that hosts it:
//   <ComputerLayer />            in the tablet screen (Hub.tsx): shows the pane when one is open
//   <ComputerButton agentId />   in an agent's chat header (ChatPane.tsx)
//   <ComputerChip agent />       beside an agent's card in People (PeopleTab.tsx), only once the
//                                agent has a computer
// The pane also opens by itself when the user answers a login ask with "Open computer".

import { useEffect } from "react";
import type { Agent } from "../hub/contract";
import { chiefOf } from "../hub/hubState";
import { hubStore, useHub } from "../hub/hubStore";
import { useHubUi } from "../hub/hubUi";
import { ComputerGlyph } from "./ComputerGlyph";
import { ComputerPane } from "./ComputerPane";
import { computerStore, useComputers } from "./computerStore";
import { computerUi, useComputerUi } from "./computerUi";
import { stateWord } from "./controlState";
import "./computers.css";

const isChief = (agentId: string) => chiefOf(hubStore.get().data.agents)?.id === agentId;

/** Starts the store the first time any computer part is on screen. */
function useComputerStore() {
  useEffect(() => {
    computerStore.start();
    computerStore.onOpenLogin((agentId) => computerUi.open(agentId, isChief(agentId)));
  }, []);
  return useComputers();
}

export function ComputerLayer() {
  const ui = useComputerUi();
  const hub = useHubUi();
  const { data } = useHub();
  useComputerStore();
  const agentId = ui.agentId;
  // The pane belongs to one agent's chat: moving to another tab or person closes it.
  const inPlace = agentId !== null && ((hub.tab === "people" && hub.chatAgentId === agentId) || (hub.tab === "chief" && chiefOf(data.agents)?.id === agentId));
  useEffect(() => {
    if (agentId !== null && !inPlace) computerUi.close();
  }, [agentId, inPlace]);
  return agentId !== null && inPlace ? <ComputerPane key={agentId} agentId={agentId} /> : null;
}

export function ComputerButton({ agentId }: { agentId: string }) {
  const { computers } = useComputerStore();
  const computer = computers[agentId];
  const word = stateWord(computer);
  // Said only when it needs the user: the button is quiet otherwise.
  const asking = computer?.state === "running" && computer.loginAsk !== null && computer.control === "agent";
  return (
    <button type="button" className="hub-mic cmp-open" tabIndex={-1} aria-label={`Open computer (${word})`} onClick={() => computerUi.open(agentId, isChief(agentId))}>
      <ComputerGlyph />
      <span>Computer</span>
      {asking && <span className="cmp-open-note">· Needs you</span>}
    </button>
  );
}

/** On an agent's card in People, only when its computer needs the user or has a problem. */
export function ComputerChip({ agent }: { agent: Agent }) {
  const { computers } = useComputerStore();
  const computer = computers[agent.id];
  if (!computer) return null;
  const asking = computer.state === "running" && computer.loginAsk !== null && computer.control === "agent";
  const broken = computer.state === "error";
  if (!asking && !broken) return null;
  const word = asking ? `Needs you · ${computer.loginAsk?.task || `Sign in to ${computer.loginAsk?.site}`}` : "Computer has a problem";
  return (
    <button
      type="button"
      className="cmp-chip"
      tabIndex={-1}
      data-kind={asking ? "ask" : "error"}
      aria-label={`${agent.name}'s computer: ${word}. Open it.`}
      onClick={() => computerUi.open(agent.id, agent.role === "chief")}
    >
      <ComputerGlyph size={14} />
      {word}
    </button>
  );
}
