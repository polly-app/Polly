// In a team agent's own chat: what was new in its team's chat when it was tagged there. Its answer
// below went to the team chat as its message. Opens the team's chat.

import { useTeams } from "./teamsStore";
import { teamsUi } from "./teamsUi";
import "../schedules/schedules.css";
import "./teams.css";

export function TeamChatNote({ team, text, time }: { team: string; text: string; time: string | null }) {
  const { teams } = useTeams();
  const found = teams.find((t) => t.name === team);
  return (
    <div className="rh-chat" aria-label={`From the ${team} chat`}>
      <div className="rh-chat-head">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 5.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3.5v-3.5H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM17 9.5h3a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1v3l-3.5-3H13" />
        </svg>
        <span className="rh-chat-kind">Team chat</span>
        <span className="rh-chat-name">{team}</span>
        {found && (
          <button type="button" className="rh-chat-open" tabIndex={-1} onClick={() => teamsUi.open(found.id)}>
            Open chat
          </button>
        )}
        {time && <span className="rh-chat-time">{time}</span>}
      </div>
      {text && <p className="rh-chat-text">{text}</p>}
    </div>
  );
}
