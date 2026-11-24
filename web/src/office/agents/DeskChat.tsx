// The chat at an agent's desk tablet: the tablet's own chat (the same one the Hub shows) beside
// the files the agent made. Esc closes it (AgentsLayer).

import { useEffect, useMemo } from "react";
import { ChatPane as AgentChat } from "../hub/ChatPane";
import { hubStore } from "../hub/hubStore";
import { fileName, filesOf } from "./agentEvents";
import { useAgent, useConversation } from "./agentStore";
import { folderName, shortPath } from "./folders";

export function DeskChat({ agentId, onClose }: { agentId: string; onClose(): void }) {
  const agent = useAgent(agentId);
  const conversation = useConversation(agentId);
  const files = useMemo(() => filesOf(conversation), [conversation]);
  useEffect(() => void hubStore.start(), []);
  return (
    <div className="desk-chat">
      <div className="desk-chat-main">
        <AgentChat
          agentId={agentId}
          beside
          actions={
            <button type="button" className="hub-mic desk-chat-close" tabIndex={-1} onClick={onClose} aria-label="Close chat">
              Close <kbd>Esc</kbd>
            </button>
          }
        />
      </div>
      <aside className="desk-files" aria-label="Files">
        <h3>Files</h3>
        {files.length === 0 ? (
          <p>Files {agent?.name ?? "the agent"} makes or changes show up here.</p>
        ) : (
          <ul>
            {files.map((f) => (
              <li key={f} title={f}>
                <span>{fileName(f)}</span>
                <small>{whereIs(f, agent?.workFolder, agent?.folder)}</small>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

/** Where a file is, for the files list: inside the agent's folder by that folder's name (or "its
 * folder" for its own), anywhere else as a short path. */
export function whereIs(file: string, workFolder = "", folder = ""): string {
  const dir = file.slice(0, Math.max(0, file.length - fileName(file).length - 1));
  const label = folder ? folderName(folder) : "its folder";
  if (workFolder && (dir === workFolder || dir.startsWith(workFolder + "/"))) return label + dir.slice(workFolder.length);
  return shortPath(dir.replace(/^.*\/workspaces\/[^/]+/, "its folder")) || "/";
}
