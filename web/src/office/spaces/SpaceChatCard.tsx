// In the agent's chat: it made or changed a space. The title, what changed, the version, Open.

import type { SpaceCardBlock } from "./chatCards";
import { spaceUi } from "./spaceUi";
import "./spaces.css";

export function SpaceChatCard({ card }: { card: SpaceCardBlock }) {
  return (
    <button type="button" className="sp-chat-card" tabIndex={-1} onClick={() => spaceUi.openSpace(card.spaceId)} aria-label={`${card.made ? "Made" : "Updated"} ${card.title}. Open it`}>
      <span className="sp-chat-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
          <path d="M3.5 9h17M9 9v11M12.5 13h5M12.5 16.5h3.5" />
        </svg>
      </span>
      <span className="sp-chat-text">
        <small>{card.made ? "Made a space" : `Updated a space · version ${card.version}`}</small>
        <b>{card.title}</b>
        {card.note && <span>{card.note}</span>}
      </span>
      <span className="sp-chat-open">Open</span>
    </button>
  );
}
