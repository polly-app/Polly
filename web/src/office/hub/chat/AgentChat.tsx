// The chat with one agent, in the tablet. One centred reading column:
//   - your messages on the right in a quiet bubble; the agent's replies as full-width text;
//   - its steps (tools, thoughts, files) as dense one-line rows, grouped between messages:
//     open while they run, folded to "Worked through N steps" once done;
//   - asks for permission or answers inline, where they happen;
//   - a live "Working for 1m 05s" line while it works; a quiet note when nothing came back.
// Below the column: the plan strip ("Plan 2/5"), then one composer whose Send turns into Stop.
//
// Steps and timestamps come from the agents store (the backend's ACP stream); with no backend
// (demo data) the chat shows the plain messages only.

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { agentStore, useAgentStore, useConversation } from "../../agents/agentStore";
import { timeline } from "../../agents/agentEvents";
import type { Activity } from "../../agents/types";
import { ComputerButton } from "../../computers/ComputerEntry";
import { useAgentAvatars } from "../avatars";
import type { Approval } from "../contract";
import { Face } from "../Face";
import { STATE_LABEL } from "../hubState";
import { hubStore, useHub } from "../hubStore";
import { MicButton } from "../voice/VoicePill";
import { type Block, blocks as toBlocks, type ChatItem, clock, elapsed, latestPlan, type Plan, stepsLabel, unanswered } from "./chatModel";
import { Markdown } from "./Markdown";
import "./chat.css";

const SUGGEST_CHIEF = ["What is everyone working on?", "Hire me a researcher", "Plan my week"];

export function AgentChat({ agentId, onBack, actions }: { agentId: string; onBack?: () => void; actions?: ReactNode }) {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const agent = data.agents.find((a) => a.id === agentId);
  const store = useAgentStore();
  const conv = useConversation(agentId);
  const approvals = data.approvals.filter((a) => a.agentId === agentId);

  useEffect(() => {
    void hubStore.loadHistory(agentId);
    agentStore.loadConversation(agentId);
  }, [agentId]);

  // Live (steps and times) when the agents store has this conversation; else the plain messages.
  const live = store.connection === "connected" && conv.loaded;
  const items: ChatItem[] = useMemo(() => {
    if (live) return timeline(conv) as ChatItem[];
    return (data.messages[agentId] ?? []).map((m, i) => ({ kind: "message" as const, ts: i, message: { id: m.id, role: m.role, text: m.text, streaming: !m.done, ts: 0 } }));
  }, [live, conv, data.messages, agentId]);
  const list = useMemo(() => toBlocks(items), [items]);
  const plan = useMemo(() => latestPlan(items), [items]);

  const busy = agent?.state === "working";
  // When the current piece of work started: your last message, or when the agent turned busy.
  const busySince = useRef<number | null>(null);
  if (busy && busySince.current === null) {
    const lastUser = [...list].reverse().find((b) => b.kind === "user");
    busySince.current = lastUser && lastUser.kind === "user" && lastUser.ts > 1e12 ? lastUser.ts : Date.now();
  }
  if (!busy) busySince.current = null;

  const scroller = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  const lastSize = list.length + (list[list.length - 1]?.kind === "reply" ? (list[list.length - 1] as { text: string }).text.length : 0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned) el.scrollTop = el.scrollHeight;
  }, [lastSize, approvals.length, busy, pinned]);

  if (!agent) return <p className="hub-empty">This agent no longer works here.</p>;
  const trouble = (agent.state === "stuck" || agent.state === "offline") && agent.stateDetail;
  const noReply = !busy && approvals.length === 0 && unanswered(list);

  return (
    <section className="ac" aria-label={`Chat with ${agent.name}`}>
      <header className="ac-bar">
        {onBack && (
          <button type="button" className="ac-back" tabIndex={-1} onClick={onBack} aria-label="Back to People">
            <Glyph d="M15 6l-6 6 6 6" />
          </button>
        )}
        <Face avatar={avatarOf(agent)} size="lg" />
        <div className="ac-who">
          <span className="ac-name">
            {agent.name}
            {agent.role !== "member" && !(agent.role === "chief" && agent.name === "Chief of Staff") && <span className="ac-role">{agent.role === "chief" ? "Chief of Staff" : "Lead"}</span>}
          </span>
          <span className="ac-status" data-state={agent.state}>
            {busy ? <Working since={busySince.current ?? Date.now()} /> : STATE_LABEL[agent.state]}
          </span>
        </div>
        <div className="ac-bar-actions">
          <ComputerButton agentId={agentId} />
          <MicButton agentId={agentId} />
          {actions}
        </div>
      </header>

      <div
        className="ac-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
        }}
        aria-live="polite"
      >
        <div className="ac-col">
          {list.length === 0 && !busy ? (
            <Empty name={agent.name} chief={agent.role === "chief"} onPick={(t) => void hubStore.send(agentId, t)} />
          ) : (
            list.map((b) => <BlockView key={b.id} block={b} live={live} />)
          )}
          {approvals.map((a) => (
            <Ask key={a.id} approval={a} />
          ))}
          {busy && !list.some((b) => b.kind === "steps" && b.running) && !(list[list.length - 1]?.kind === "reply" && (list[list.length - 1] as { streaming: boolean }).streaming) && (
            <div className="ac-working">
              <Spinner />
              <span className="ac-shimmer">{agent.currentTask || data.activity[agentId] || "Working"}</span>
            </div>
          )}
          {noReply && (
            <p className="ac-noreply">
              No reply yet. {agent.name} may not be running. Check its harness on the Agents page, then send again.
            </p>
          )}
        </div>
      </div>

      {!pinned && (
        <button
          type="button"
          className="ac-jump"
          tabIndex={-1}
          onClick={() => {
            const el = scroller.current;
            if (el) el.scrollTop = el.scrollHeight;
            setPinned(true);
          }}
        >
          <Glyph d="M12 5v14M6 13l6 6 6-6" /> Latest
        </button>
      )}

      <div className="ac-foot">
        {trouble && (
          <p className="ac-banner" role="status">
            <Glyph d="M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            {agent.stateDetail}
          </p>
        )}
        {plan && <PlanStrip plan={plan} />}
        <Composer agentId={agentId} name={agent.name} busy={busy} />
      </div>
    </section>
  );
}

// --- Blocks ------------------------------------------------------------------------------------

function BlockView({ block, live }: { block: Block; live: boolean }) {
  if (block.kind === "user") {
    return (
      <div className="ac-user">
        <div className="ac-user-bubble">{block.text}</div>
        {live && <span className="ac-time">{clock(block.ts)}</span>}
      </div>
    );
  }
  if (block.kind === "reply") return <Reply text={block.text} streaming={block.streaming} ts={live ? block.ts : null} />;
  return <Steps block={block} />;
}

function Reply({ text, streaming, ts }: { text: string; streaming: boolean; ts: number | null }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ac-reply" data-streaming={streaming || undefined}>
      <div className="ac-md">{text ? <Markdown text={text} /> : <p className="ac-dim">…</p>}</div>
      {!streaming && text && (
        <div className="ac-reply-tools">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              void navigator.clipboard?.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              });
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          {ts !== null && <span className="ac-time">{clock(ts)}</span>}
        </div>
      )}
    </div>
  );
}

function Steps({ block }: { block: Extract<Block, { kind: "steps" }> }) {
  // Open while it runs; folded once done, unless opened by hand.
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? block.running;
  if (block.steps.length === 1) return <StepRow step={block.steps[0]} />;
  return (
    <div className="ac-steps" data-running={block.running || undefined}>
      <button type="button" className="ac-steps-head" tabIndex={-1} onClick={() => setOpen(!shown)} aria-expanded={shown}>
        {block.running ? <Spinner /> : block.failed ? <StatusIcon status="failed" /> : <Glyph d="M4 7h16M4 12h10M4 17h7" />}
        <span className={block.running ? "ac-shimmer" : undefined}>{stepsLabel(block)}</span>
        <Chevron open={shown} />
      </button>
      {shown && (
        <div className="ac-steps-list">
          {block.steps.map((s) => (
            <StepRow key={s.id} step={s} />
          ))}
        </div>
      )}
    </div>
  );
}

const fileName = (p: string) => p.split("/").filter(Boolean).pop() ?? p;

function StepRow({ step }: { step: Activity }) {
  const [open, setOpen] = useState(false);
  const detail = step.detail.trim();
  const title = step.kind === "thought" ? (step.status === "done" ? "Thought" : "Thinking") : step.title;
  const head = (
    <>
      <StatusIcon status={step.status} kind={step.kind} />
      <span className="ac-step-title">{title}</span>
      {step.kind === "thought" && detail && <span className="ac-step-peek">{detail.split("\n")[0]}</span>}
      {step.files.length > 0 && (
        <span className="ac-step-files">
          {step.files.slice(0, 3).map((f) => (
            <span key={f} title={f}>
              {fileName(f)}
            </span>
          ))}
          {step.files.length > 3 && <span>+{step.files.length - 3}</span>}
        </span>
      )}
      {detail && <Chevron open={open} />}
    </>
  );
  return (
    <div className="ac-step" data-status={step.status} data-kind={step.kind}>
      {detail ? (
        <button type="button" className="ac-step-head" tabIndex={-1} onClick={() => setOpen(!open)} aria-expanded={open}>
          {head}
        </button>
      ) : (
        <div className="ac-step-head">{head}</div>
      )}
      {open && detail && <pre className="ac-step-detail">{detail}</pre>}
    </div>
  );
}

// --- Asks --------------------------------------------------------------------------------------

function Ask({ approval }: { approval: Approval }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState("");
  const pick = (optionId: string, answer?: string) => {
    setBusy(optionId);
    hubStore.resolve(approval.id, optionId, answer).catch(() => setBusy(null));
  };
  const question = approval.kind === "question";
  return (
    <div className="ac-ask" role="group" aria-label={question ? "Question for you" : "Permission request"}>
      <div className="ac-ask-head">
        <Glyph d={question ? "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z" : "M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6l-8-3z"} />
        <span>{question ? "Asks you" : "Needs your permission"}</span>
      </div>
      <p className="ac-ask-title">{approval.title}</p>
      {approval.detail && <pre className="ac-ask-detail">{approval.detail}</pre>}
      {question ? (
        <form
          className="ac-ask-answer"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) pick("answer", text.trim());
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your answer" aria-label="Your answer" />
          <button type="submit" className="ac-btn is-primary" disabled={!text.trim() || busy !== null}>
            Answer
          </button>
        </form>
      ) : (
        <div className="ac-ask-options">
          {approval.options.map((o) => (
            <button key={o.id} type="button" tabIndex={-1} className={`ac-btn${o.kind === "allow" ? " is-primary" : o.kind === "deny" ? " is-deny" : ""}`} disabled={busy !== null} onClick={() => pick(o.id)}>
              {busy === o.id ? <Spinner /> : null}
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// --- Plan, composer, empty ---------------------------------------------------------------------

function PlanStrip({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false);
  const total = plan.entries.length;
  const now = plan.entries.find((e) => e.state === "active") ?? plan.entries.find((e) => e.state === "todo");
  return (
    <div className="ac-plan" data-open={open || undefined}>
      <button type="button" className="ac-plan-head" tabIndex={-1} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="ac-plan-count">
          Plan {plan.done}/{total}
        </span>
        <span className="ac-plan-bar" aria-hidden>
          <span style={{ width: `${(plan.done / total) * 100}%` }} />
        </span>
        <span className="ac-plan-now">{plan.done === total ? "All done" : now?.text}</span>
        <Chevron open={open} up />
      </button>
      {open && (
        <ol className="ac-plan-list">
          {plan.entries.map((e, i) => (
            <li key={i} data-state={e.state}>
              <span className="ac-plan-mark" aria-hidden>
                {e.state === "done" ? <Glyph d="M5 12l4 4 10-10" /> : e.state === "active" ? <Spinner /> : null}
              </span>
              {e.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Composer({ agentId, name, busy }: { agentId: string; name: string; busy: boolean }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), [agentId]);
  useEffect(() => {
    if (!busy) setStopping(false);
  }, [busy]);
  // Grow with the text, up to a few lines.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [draft]);
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setError("");
    hubStore.send(agentId, text).catch(() => {
      setDraft(text);
      setError("That did not go through. Check the connection and send again.");
    });
  };
  return (
    <form
      className="ac-composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {error && <p className="ac-composer-error">{error}</p>}
      <textarea
        ref={box}
        rows={1}
        value={draft}
        placeholder={`Message ${name}`}
        aria-label={`Message ${name}`}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="ac-composer-row">
        <span className="ac-hint">
          <kbd>↵</kbd> send <kbd>⇧↵</kbd> new line
        </span>
        {busy ? (
          <button
            type="button"
            className="ac-round is-stop"
            tabIndex={-1}
            disabled={stopping}
            title={stopping ? "Stopping…" : "Stop"}
            aria-label="Stop"
            onClick={() => {
              setStopping(true);
              hubStore.cancel(agentId).catch(() => setStopping(false));
            }}
          >
            {stopping ? <Spinner /> : <span className="ac-stop-glyph" />}
          </button>
        ) : (
          <button type="submit" className="ac-round is-send" tabIndex={-1} disabled={!draft.trim()} title="Send (Enter)" aria-label="Send">
            <Glyph d="M12 19V5M5 12l7-7 7 7" />
          </button>
        )}
      </div>
    </form>
  );
}

function Empty({ name, chief, onPick }: { name: string; chief: boolean; onPick(text: string): void }) {
  return (
    <div className="ac-empty">
      <h2>{chief ? "What should the office do today?" : `What should ${name} work on?`}</h2>
      <p>{chief ? "The Chief of Staff plans the work, hires and briefs the team, and reports back." : `${name} works on it at their desk and tells you when it needs you.`}</p>
      {chief && (
        <div className="ac-suggest">
          {SUGGEST_CHIEF.map((s) => (
            <button key={s} type="button" tabIndex={-1} onClick={() => onPick(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// --- Bits --------------------------------------------------------------------------------------

function Working({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="ac-shimmer">Working for {elapsed(now - since)}</span>;
}

function Glyph({ d, children }: { d?: string; children?: ReactNode }) {
  return (
    <svg className="ac-glyph" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d && <path d={d} />}
      {children}
    </svg>
  );
}

function Chevron({ open, up = false }: { open: boolean; up?: boolean }) {
  return <span className="ac-chev" data-open={open || undefined} data-up={up || undefined} aria-hidden />;
}

function Spinner() {
  return <span className="ac-spin" aria-hidden />;
}

const KIND_ICON: Record<Activity["kind"], string> = {
  tool: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5",
  thought: "M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3zM9.5 19h5M10.5 21.5h3",
  plan: "M4 7h16M4 12h16M4 17h10",
};

function StatusIcon({ status, kind }: { status: Activity["status"]; kind?: Activity["kind"] }) {
  if (status === "running") return <Spinner />;
  if (status === "failed") return <Glyph d="M6 6l12 12M18 6 6 18" />;
  if (status === "pending") return <Glyph d="M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z" />;
  return <Glyph d={kind ? KIND_ICON[kind] : "M5 12l4 4 10-10"} />;
}
