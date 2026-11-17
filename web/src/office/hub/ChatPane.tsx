// A normal flat chat with one agent: history, a text box, streaming replies, Stop while it works,
// and a microphone button for the voice layer. Used for the Chief and for anyone opened from People.

import { useEffect, useRef, useState } from "react";
import { ComputerButton } from "../computers/ComputerEntry";
import { useAgentAvatars } from "./avatars";
import { Face } from "./Face";
import { hubStore, useHub } from "./hubStore";
import { hubUi } from "./hubUi";
import { StatePill } from "./PeopleTab";
import { MicButton } from "./voice/VoicePill";

export function ChatPane({ agentId, onBack }: { agentId: string; onBack?: () => void }) {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const agent = data.agents.find((a) => a.id === agentId);
  const messages = data.messages[agentId] ?? [];
  const waiting = data.approvals.filter((a) => a.agentId === agentId).length;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const last = messages[messages.length - 1];

  useEffect(() => void hubStore.loadHistory(agentId), [agentId]);
  useEffect(() => box.current?.focus({ preventScroll: true }), [agentId]);
  // Follow the newest text while it streams.
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, last?.text.length]);

  if (!agent) return <p className="hub-empty">This agent no longer works here.</p>;
  const busy = agent.state === "working";

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setError("");
    hubStore.send(agentId, text).catch(() => setError("That did not go through. Try again."));
  };

  return (
    <section className="hub-chat" aria-label={`Chat with ${agent.name}`}>
      <header className="hub-chat-head">
        {onBack && (
          <button type="button" className="hub-close hub-back" tabIndex={-1} onClick={onBack}>
            ← People <kbd className="hub-kbd">Esc</kbd>
          </button>
        )}
        <Face avatar={avatarOf(agent)} />
        <span className="hub-chat-who">
          <span className="hub-card-name">{agent.name}</span>
          <span className="hub-chat-doing">{busy ? agent.currentTask || data.activity[agentId] : agent.role === "chief" && agent.name !== "Chief of Staff" ? "Chief of Staff" : ""}</span>
        </span>
        <StatePill agent={agent} />
        <ComputerButton agentId={agentId} />
        <MicButton agentId={agentId} />
      </header>
      <div className="hub-log" ref={log} aria-live="polite">
        {messages.length === 0 && (
          <p className="hub-empty">
            {agent.role === "chief" ? 'Tell the Chief of Staff what you need. For example: "hire me a researcher".' : `Give ${agent.name} something to do.`}
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="hub-msg" data-role={m.role}>
            {m.text || (m.done ? "" : "…")}
          </div>
        ))}
        {busy && last?.role !== "agent" && <div className="hub-msg is-typing" data-role="agent">{data.activity[agentId] || "Working"}…</div>}
      </div>
      {waiting > 0 && (
        <button type="button" className="hub-waiting" onClick={() => hubUi.setTab("needs")}>
          {agent.name} is waiting for your answer. Go to Needs you <kbd className="hub-kbd">2</kbd>
        </button>
      )}
      {(agent.state === "stuck" || agent.state === "offline") && agent.stateDetail && (
        <p className="hub-error" role="status">
          {agent.stateDetail}
        </p>
      )}
      {error && <p className="hub-error">{error}</p>}
      <form
        className="hub-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          ref={box}
          rows={2}
          value={draft}
          placeholder={`Message ${agent.name}`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        {busy ? (
          <button type="button" className="hub-option is-deny" onClick={() => void hubStore.cancel(agentId)}>
            Stop
          </button>
        ) : (
          <button type="submit" className="hub-option is-allow" disabled={!draft.trim()}>
            Send <kbd className="hub-kbd">↵</kbd>
          </button>
        )}
      </form>
    </section>
  );
}
