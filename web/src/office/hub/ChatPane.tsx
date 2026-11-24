// The chat with one agent in the tablet: the Chief's tab, or anyone opened from People.
// The screen itself lives in chat/AgentChat.tsx. It is its own chunk (CopilotKit, Markdown and
// code highlighting come with it), fetched a few seconds after the office starts so the first
// open is instant.

import { lazy, type ReactNode, Suspense } from "react";

const load = () => import("./chat/AgentChat");
const AgentChat = lazy(() => load().then((m) => ({ default: m.AgentChat })));
if (typeof window !== "undefined") setTimeout(() => void load(), 3000);

export function ChatPane({ agentId, onBack, actions, beside }: { agentId: string; onBack?: () => void; actions?: ReactNode; beside?: boolean }) {
  return (
    <Suspense fallback={null}>
      <AgentChat agentId={agentId} onBack={onBack} actions={actions} beside={beside} />
    </Suspense>
  );
}
