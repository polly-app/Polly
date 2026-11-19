// The agent chat screen: an ordinary flat screen (DOM only) for one agent. Messages and the
// agent's step-by-step activity run down one column in the order they happened; the files it
// made sit in a side strip; pending approvals are pinned above the text box; the stop button
// shows while the agent works.

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { avatarById } from "../characters/catalog";
import { Face } from "../hub/Face";
import { fileName, filesOf, timeline, type TimelineItem } from "./agentEvents";
import { agentStore, useAgent, useAgentStore, useApprovals, useConversation } from "./agentStore";
import { folderName, shortPath } from "./folders";
import { STATE_LABEL } from "./labels";
import type { Activity, AgentRecord, Approval } from "./types";

const STATUS_MARK: Record<Activity["status"], string> = { pending: "○", running: "◐", done: "●", failed: "✕" };

function ActivityRow({ activity }: { activity: Activity }) {
  const body = activity.detail.trim();
  const head = (
    <>
      <span className="chat-step-mark" aria-hidden>
        {STATUS_MARK[activity.status]}
      </span>
      <span className="chat-step-title">{activity.title}</span>
      {activity.files.length > 0 && <span className="chat-step-files">{activity.files.map(fileName).join(", ")}</span>}
    </>
  );
  // A plan is short and worth reading: it stays open. Other detail opens on demand.
  if (activity.kind === "plan" && body) {
    return (
      <div className="chat-step" data-kind="plan" data-status={activity.status}>
        <div className="chat-step-head">{head}</div>
        <pre className="chat-step-detail">{body}</pre>
      </div>
    );
  }
  if (!body) {
    return (
      <div className="chat-step" data-kind={activity.kind} data-status={activity.status}>
        <div className="chat-step-head">{head}</div>
      </div>
    );
  }
  return (
    <details className="chat-step" data-kind={activity.kind} data-status={activity.status}>
      <summary className="chat-step-head">{head}</summary>
      <pre className="chat-step-detail">{body}</pre>
    </details>
  );
}

function Item({ item }: { item: TimelineItem }) {
  if (item.kind === "activity") return <ActivityRow activity={item.activity} />;
  const m = item.message;
  return (
    <div className="chat-msg" data-role={m.role} data-streaming={m.streaming || undefined}>
      {m.text}
    </div>
  );
}

function ApprovalCard({ approval }: { approval: Approval }) {
  const [busy, setBusy] = useState(false);
  const decide = (decision: "allow" | "deny") => {
    setBusy(true);
    agentStore.decide(approval.id, decision).catch(() => setBusy(false));
  };
  return (
    <div className="chat-approval" role="group" aria-label="Permission request">
      <div className="chat-approval-text">
        <strong>Asks permission</strong>
        <span>{approval.title}</span>
        {approval.detail && (
          <details>
            <summary>Details</summary>
            <pre>{approval.detail}</pre>
          </details>
        )}
      </div>
      <div className="chat-approval-actions">
        <button type="button" className="chat-btn" disabled={busy} onClick={() => decide("deny")}>
          Deny
        </button>
        <button type="button" className="chat-btn is-primary" disabled={busy} onClick={() => decide("allow")}>
          Allow
        </button>
      </div>
    </div>
  );
}

function Header({ agent, onClose }: { agent: AgentRecord; onClose(): void }) {
  return (
    <header className="chat-head">
      <Face avatar={avatarById(agent.appearance).id} size="xl" />
      <div className="chat-who">
        <h2>
          {agent.name}
        </h2>
        <p>
          <span className="chat-state" data-state={agent.state}>
            {STATE_LABEL[agent.state]}
          </span>
          {agent.currentTask && <span className="chat-task">{agent.currentTask}</span>}
        </p>
      </div>
      <button type="button" className="chat-close" onClick={onClose} aria-label="Close chat">
        Close <kbd>Esc</kbd>
      </button>
    </header>
  );
}

/**
 * `active` is false while the camera is still flying into (or out of) the tablet: the screen is
 * mounted but not shown yet, and takes no keyboard focus (the key that opened it must not be
 * typed into the text box).
 */
export function ChatScreen({ agentId, onClose, active = true }: { agentId: string; onClose(): void; active?: boolean }) {
  const agent = useAgent(agentId);
  const { connection } = useAgentStore();
  const conversation = useConversation(agentId);
  const approvals = useApprovals(agentId);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);

  useEffect(() => {
    if (connection === "connected") agentStore.loadConversation(agentId);
  }, [agentId, connection]);
  useEffect(() => {
    if (active) box.current?.focus();
  }, [agentId, active]);

  const items = useMemo(() => timeline(conversation), [conversation]);
  const files = useMemo(() => filesOf(conversation), [conversation]);

  // Stay at the bottom while new text streams in, unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [items, approvals.length]);
  const onScroll = () => {
    const el = scroller.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  // The agent was fired while its chat was open.
  useEffect(() => {
    if (!agent && connection === "connected") onClose();
  }, [agent, connection, onClose]);
  if (!agent) return null;

  const working = agent.state === "working" || agent.state === "needs_you";
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setError("");
    pinned.current = true;
    agentStore.send(agent.id, text).catch((err: unknown) => {
      setDraft(text);
      setError(err instanceof Error ? err.message : "The message could not be sent.");
    });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <section className="chat" aria-label={`Chat with ${agent.name}`}>
      <Header agent={agent} onClose={onClose} />
      <div className="chat-body">
        <div className="chat-main">
          <div className="chat-scroll" ref={scroller} onScroll={onScroll}>
            {items.length === 0 && (
              <p className="chat-empty">
                {conversation.loaded || connection !== "connected" ? `Say hello to ${agent.name}, or give it something to do.` : "Loading the conversation…"}
              </p>
            )}
            {items.map((item) => (
              <Item key={item.kind === "message" ? item.message.id : item.activity.id} item={item} />
            ))}
            {agent.state === "working" && (
              <div className="chat-working" aria-live="polite">
                <i />
                <i />
                <i />
              </div>
            )}
          </div>
          {(agent.state === "stuck" || agent.state === "offline") && agent.stateDetail && (
            <p className="chat-banner" data-state={agent.state} role="status">
              {agent.stateDetail}
            </p>
          )}
          {connection !== "connected" && (
            <p className="chat-banner" data-state="offline" role="status">
              Polly's backend is not connected. Trying again…
            </p>
          )}
          {approvals.map((a) => (
            <ApprovalCard key={a.id} approval={a} />
          ))}
          {error && (
            <p className="chat-banner" data-state="stuck" role="alert">
              {error}
            </p>
          )}
          <form className="chat-compose" onSubmit={submit}>
            <textarea
              ref={box}
              value={draft}
              rows={2}
              placeholder={`Message ${agent.name}`}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              aria-label={`Message ${agent.name}`}
            />
            {working && (
              <button type="button" className="chat-btn is-stop" onClick={() => agentStore.cancel(agent.id).catch(() => {})}>
                Stop
              </button>
            )}
            <button type="submit" className="chat-btn is-primary" disabled={!draft.trim() || connection !== "connected"}>
              Send
            </button>
          </form>
        </div>
        <aside className="chat-files" aria-label="Files">
          <h3>Files</h3>
          {files.length === 0 ? (
            <p>Files {agent.name} makes or changes show up here.</p>
          ) : (
            <ul>
              {files.map((f) => (
                <li key={f} title={f}>
                  <span>{fileName(f)}</span>
                  <small>{whereIs(f, agent.workFolder, agent.folder)}</small>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}

/** Where a file is, for the files list: inside the agent's folder by that folder's name (or "its
 * folder" for its own), anywhere else as a short path. */
function whereIs(file: string, workFolder = "", folder = ""): string {
  const dir = file.slice(0, Math.max(0, file.length - fileName(file).length - 1));
  const label = folder ? folderName(folder) : "its folder";
  if (workFolder && (dir === workFolder || dir.startsWith(workFolder + "/"))) return label + dir.slice(workFolder.length);
  return shortPath(dir.replace(/^.*\/workspaces\/[^/]+/, "its folder")) || "/";
}
