// The chat with one agent in the tablet: the Chief's tab, or anyone opened from People.
// The screen itself lives in chat/AgentChat.tsx.

import type { ReactNode } from "react";
import { AgentChat } from "./chat/AgentChat";

export function ChatPane({ agentId, onBack, actions }: { agentId: string; onBack?: () => void; actions?: ReactNode }) {
  return <AgentChat agentId={agentId} onBack={onBack} actions={actions} />;
}
