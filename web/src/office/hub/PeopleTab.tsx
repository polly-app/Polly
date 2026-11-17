// People: one live card per agent. Whoever needs the user comes first.

import { thumbUrl } from "../characters/catalog";
import { useAgentAvatars } from "./avatars";
import type { Agent } from "./contract";
import { sortPeople, STATE_LABEL } from "./hubState";
import { useHub } from "./hubStore";
import { hubUi } from "./hubUi";

export function StatePill({ agent }: { agent: Agent }) {
  return (
    <span className="hub-state" data-state={agent.state}>
      {STATE_LABEL[agent.state]}
    </span>
  );
}

export function PeopleTab() {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const people = sortPeople(data.agents);
  if (people.length === 0) return <p className="hub-empty">Nobody works here yet. Ask the Chief of Staff to hire someone.</p>;
  return (
    <ul className="hub-people">
      {people.map((agent) => {
        const waiting = data.approvals.filter((a) => a.agentId === agent.id).length;
        const trouble = agent.state === "stuck" || agent.state === "offline" ? agent.stateDetail : "";
        const line = agent.state === "idle" ? "Free. Open to give them something to do." : trouble || agent.currentTask || data.activity[agent.id] || "";
        return (
          <li key={agent.id}>
            <button type="button" className="hub-card" data-state={agent.state} onClick={() => hubUi.openChat(agent.id, agent.role === "chief")}>
              <img className="hub-face" src={thumbUrl(avatarOf(agent))} alt="" />
              <span className="hub-card-name">
                {agent.name}
                {agent.role !== "member" && <span className="hub-role">{agent.role === "chief" ? "Chief" : "Lead"}</span>}
              </span>
              <StatePill agent={agent} />
              <span className="hub-card-task">{waiting > 0 ? `Waiting for your answer${waiting > 1 ? ` (${waiting})` : ""}` : line}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
