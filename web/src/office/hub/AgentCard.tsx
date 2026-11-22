// One agent as a card: face, name and what it is on, then its tags (state, role, folder).
// Home shows a few in its tray; People shows everyone in a grid. The harness an agent runs on is
// not shown here: it is a setting, chosen in the agent's setup panel (and later at onboarding).

import { useAgentAvatars } from "./avatars";
import type { Agent } from "./contract";
import { bannerOf } from "../agents/banner/pattern";
import { Face } from "./Face";
import { STATE_LABEL } from "./hubState";
import { useHub } from "./hubStore";
import { hubUi } from "./hubUi";

/** The last part of the folder the agent works in, or "" when it has none yet. */
export const folderName = (agent: Agent): string => (agent.workFolder || agent.folder || "").replace(/\/+$/, "").split("/").pop() ?? "";

/** What the card's second line says. */
export function agentLine(agent: Agent, waiting: number, activity?: string): string {
  if (waiting > 0) return `Waiting for your answer${waiting > 1 ? ` (${waiting})` : ""}`;
  if (agent.state === "stuck" || agent.state === "offline") return agent.stateDetail || STATE_LABEL[agent.state];
  if (agent.state === "idle") return "Free. Give them something to do.";
  return agent.currentTask || activity || "Working";
}

const FOLDER = "M2.5 4.75A1.25 1.25 0 0 1 3.75 3.5h2.6l1.4 1.5h4.5a1.25 1.25 0 0 1 1.25 1.25v5A1.25 1.25 0 0 1 12.25 12.5h-8.5A1.25 1.25 0 0 1 2.5 11.25z";

export function AgentCard({ agent, compact = false }: { agent: Agent; compact?: boolean }) {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const waiting = data.approvals.filter((a) => a.agentId === agent.id).length;
  const folder = folderName(agent);
  return (
    <button
      type="button"
      className="hub-acard"
      data-state={agent.state}
      data-compact={compact || undefined}
      tabIndex={-1}
      onClick={() => hubUi.openChat(agent.id, agent.role === "chief")}
    >
      <span className="hub-acard-head">
        <Face avatar={avatarOf(agent)} size={compact ? "md" : "lg"} banner={bannerOf(agent)} seed={agent.id} alive />
        <span className="hub-acard-who">
          <b>{agent.name}</b>
          <span className="hub-acard-line" data-waiting={waiting > 0 || undefined}>
            {agentLine(agent, waiting, data.activity[agent.id])}
          </span>
        </span>
      </span>
      <span className="hub-acard-tags">
        {agent.title && <span className="hub-tag is-plain">{agent.title}</span>}
        <span className="hub-tag" data-state={agent.state}>
          {STATE_LABEL[agent.state]}
        </span>
        {agent.role !== "member" && <span className="hub-tag is-role">{agent.role === "chief" ? "Chief" : "Lead"}</span>}
        {folder && (
          <span className="hub-tag is-plain" title={agent.workFolder || agent.folder}>
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
              <path d={FOLDER} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
            {folder}
          </span>
        )}
      </span>
    </button>
  );
}
