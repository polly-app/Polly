// The chat with one agent, in the tablet. One centred reading column:
//   - your messages on the right in a quiet bubble; the agent's replies as full-width text;
//   - its steps (tools, thoughts, files) as dense one-line rows, grouped between messages:
//     open while they run, folded to "Worked through N steps" once done;
//   - asks for permission or answers inline, where they happen;
//   - a live "Working for 1m 05s" line while it works; a quiet note when nothing came back.
// Below the column: the plan strip ("Plan 2/5"), then one composer whose Send turns into Stop.
//
// Steps and timestamps come from the agents store (the backend's ACP stream); with no backend
// (demo data) the chat shows the plain messages only. The conversation is read as AG-UI messages
// and drawn with CopilotKit's renderer registry (copilot.tsx, render/registry.tsx): an edit opens
// to its diff, a command to its output, and cards the agent made (tables, charts, choices,
// forms) stand on their own.

import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { agentStore, useAgentStore, useConversation } from "../../agents/agentStore";
import { timeline } from "../../agents/agentEvents";
import type { Activity } from "../../agents/types";
import { ComputerButton } from "../../computers/ComputerEntry";
import { teleportTo } from "../../map/teleport";
import { ScheduleMessage } from "../../schedules/ScheduleMessage";
import { useAgentAvatars } from "../avatars";
import { Banner } from "../../agents/banner/Banner";
import { bannerOf } from "../../agents/banner/pattern";
import type { Agent, Approval } from "../contract";
import { Face } from "../Face";
import { STATE_LABEL } from "../hubState";
import { hubStore, useHub } from "../hubStore";
import { chatDraft, hubUi } from "../hubUi";
import { CallLine } from "../voice/CallLine";
import { MicButton, useVoiceFiles, VoiceCard } from "../voice/VoiceCard";
import { useVoice } from "../voice/voiceStore";
import { findSecret, type SecretHit, withoutSecret } from "../../vault/keyGuard";
import { isVaultAskId } from "../../vault/types";
import { vaultStore } from "../../vault/vaultStore";
import { KeyGuard, VaultAskBody } from "../../vault/VaultAsk";
import { useAnswerStyle } from "../../harness/AnswerForm";
import { useRenderToolCall } from "@copilotkit/react-core/v2/headless";
import type { ImageRef } from "../../agents/types";
import { type ChatBlock, chatBlocks, latestPlan, metaOf, type Plan, type Step, toAgUi } from "./agui";
import { type ChatItem, type ChatUnit, chatUnits, clock, elapsed, followAfterScroll, progressLabel, stepsLabel, toMs, unanswered } from "./chatModel";
import { ChatKit, useAgentMessages, usePollyAgentReady } from "./copilot";
import { AgentSettings } from "./AgentSettings";
import { Markdown } from "./Markdown";
import { AttachButton, type Attachments, AttachTray, DropVeil, pastedFiles, SentFiles, useAttachments, useFileDrop } from "./attach";
import { TeamChatNote } from "../../teams/TeamChatNote";
import { ChoiceCard, FormCard } from "./render/cards";
import { diffStat } from "./render/steps";
import { changesBy, type SpaceCardBlock, withSpaceCards } from "../../spaces/chatCards";
import { SpaceChatCard } from "../../spaces/SpaceChatCard";
import { spacesOf } from "../../spaces/byOwner";
import { useSpaces } from "../../spaces/spacesStore";
import { spaceUi } from "../../spaces/spaceUi";
import { SkillCard } from "../../skills/SkillCard";
import { SkillOffer } from "../../skills/SkillOffer";
import { skillOffer } from "../../skills/offer";
import "./chat.css";
import "./render/rich.css";

const SUGGEST_CHIEF = ["What is everyone working on?", "Hire me a researcher", "Plan my week"];

type ChatProps = { agentId: string; onBack?: () => void; actions?: ReactNode; beside?: boolean };

/** `beside`: the user is sitting with the agent (office/talk), so there is nowhere to go to. */
export function AgentChat(props: ChatProps) {
  return (
    <ChatKit>
      <ChatGate {...props} />
    </ChatKit>
  );
}

/** The chat once its agent is registered with CopilotKit (before the first paint). */
function ChatGate(props: ChatProps) {
  return usePollyAgentReady(props.agentId) ? <ChatView key={props.agentId} {...props} /> : null;
}

function ChatView({ agentId, onBack, actions, beside = false }: ChatProps) {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const agent = data.agents.find((a) => a.id === agentId);
  const store = useAgentStore();
  const conv = useConversation(agentId);
  const asked = data.approvals.filter((a) => a.agentId === agentId);

  useEffect(() => {
    void hubStore.loadHistory(agentId);
    agentStore.loadConversation(agentId);
  }, [agentId]);

  // Live (steps and times) when the agents store has this conversation; else the plain messages.
  const live = store.connection === "connected" && conv.loaded;
  const items: ChatItem[] = useMemo(() => {
    // Files the agent made show in its folder; the chat keeps to what it said and did.
    if (live) return (timeline(conv) as ChatItem[]).filter((it) => it.kind !== "activity" || it.activity.kind !== "file");
    return (data.messages[agentId] ?? []).map((m, i) => ({ kind: "message" as const, ts: i, message: { id: m.id, role: m.role, text: m.text, streaming: !m.done, ts: 0, files: m.files } }));
  }, [live, conv, data.messages, agentId]);
  const style = useAnswerStyle();
  // The conversation as AG-UI messages, kept in CopilotKit's agent; the blocks come from there.
  const agUi = useMemo(() => toAgUi(items), [items]);
  const messages = useAgentMessages(agentId, agUi.messages);
  const meta = useMemo(() => metaOf(items), [items]);
  const list = useMemo(() => chatBlocks(messages, agUi.images, meta, { steps: style.steps, thinking: style.thinking }, agUi.files, agUi.said), [messages, agUi.images, agUi.files, agUi.said, meta, style.steps, style.thinking]);
  // A choice or form the agent asked shows as its card in the chat, not again below.
  const approvals = useMemo(() => {
    const inChat = new Set(list.flatMap((b) => (b.kind === "card" && b.step.activity.card && "askId" in b.step.activity.card ? [b.step.activity.card.askId] : [])));
    return asked.filter((a) => !(a.card && inChat.has(a.id)));
  }, [asked, list]);
  // The agent's changes to its space (and its team's) as cards where they happened.
  const { spaces } = useSpaces();
  const teamId = agent?.teamId ?? null;
  const shown = useMemo(() => {
    const mine = [...spacesOf(spaces, agentId), ...(teamId ? spacesOf(spaces, teamId) : [])];
    return withSpaceCards(list, changesBy(agentId, mine), live);
  }, [list, spaces, agentId, teamId, live]);
  const plan = useMemo(() => latestPlan(messages), [messages]);

  const busy = agent?.state === "working";
  // When the current piece of work started: your last message, or when the agent turned busy.
  const busySince = useRef<number | null>(null);
  if (busy && busySince.current === null) {
    const lastUser = [...list].reverse().find((b) => b.kind === "user");
    busySince.current = lastUser && lastUser.kind === "user" && lastUser.ts > 0 ? Math.min(toMs(lastUser.ts), Date.now()) : Date.now();
  }
  if (!busy) busySince.current = null;

  // Each turn's progress (steps and the updates between them) as one timeline; answers alone.
  const units = useMemo(() => chatUnits(shown, busy), [shown, busy]);

  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const lastSent = [...list].reverse().find((b) => b.kind === "user")?.id ?? "";
  const follow = useFollow(scroller, column, lastSent, !!agent);

  // Files attached to the next message: from the paperclip, a paste, or dropped on the chat.
  const upload = useCallback(
    (file: File) => {
      const send = hubStore.uploader(agentId);
      return send ? send(file) : Promise.reject(new Error("Attaching needs the office backend."));
    },
    [agentId],
  );
  const att = useAttachments(upload);
  const drop = useFileDrop(att.add);
  // On a call with this agent: files added here are told to the voice (voice mode).
  useVoiceFiles(agentId, att);
  const voice = useVoice();
  const onCall = voice.agentId === agentId && voice.status !== "off" && voice.status !== "error";
  // Asks answered by voice a moment ago: said where the card was.
  const answered = (data.answered ?? []).filter((a) => a.agentId === agentId && Date.now() - a.at < 120_000);

  if (!agent) return <p className="hub-empty">This agent no longer works here.</p>;
  const trouble = (agent.state === "stuck" || agent.state === "offline") && agent.stateDetail;
  const noReply = !busy && approvals.length === 0 && unanswered(list);
  // A long piece of work just finished: offer to keep how it was done as a skill.
  const offerFor = approvals.length === 0 && live ? skillOffer(items, busy) : "";
  // The live "what it is doing" line, while nothing else shows that it is working.
  const lastBlock = list[list.length - 1];
  const working = busy && !list.some((b) => b.kind === "steps" && b.running) && !(lastBlock?.kind === "reply" && lastBlock.streaming) ? runningStep(items) || "Thinking" : null;
  // A new chat: the greeting, the composer and suggestions sit together in the middle.
  const fresh = list.length === 0 && !busy && approvals.length === 0;
  const avatar = avatarOf(agent);

  return (
    <section className="ac" data-fresh={fresh || undefined} data-away={(follow.away && !fresh) || undefined} aria-label={`Chat with ${agent.name}`} {...drop.handlers}>
      <DropVeil over={drop.over} to={agent.name} />
      <header className="ac-bar" data-banner="">
        <Banner className="ac-bar-banner" banner={bannerOf(agent)} seed={agent.id} cell={4} />
        {onBack && (
          <button type="button" className="ac-back" tabIndex={-1} onClick={onBack} aria-label="Back to People">
            <Glyph d="M15 6l-6 6 6 6" />
          </button>
        )}
        <button type="button" className="ac-face-btn" tabIndex={-1} onClick={() => hubUi.openProfile(agentId)} aria-label={`${agent.name}'s profile`}>
          <Face avatar={avatar} size="lg" banner={bannerOf(agent)} seed={agent.id} alive />
        </button>
        <div className="ac-who">
          <span className="ac-name">
            <b>{agent.name}</b>
            {agent.title ? (
              <span className="ac-role">{agent.title}</span>
            ) : (
              agent.role !== "member" && !(agent.role === "chief" && agent.name === "Chief of Staff") && <span className="ac-role">{agent.role === "chief" ? "Chief of Staff" : "Lead"}</span>
            )}
          </span>
          <span className="ac-status" data-state={agent.state} title={busy && agent.currentTask ? agent.currentTask : undefined}>
            {busy ? <Working since={busySince.current ?? Date.now()} /> : STATE_LABEL[agent.state]}
            {busy && agent.currentTask && <span className="ac-status-task">{agent.currentTask}</span>}
          </span>
        </div>
        {/* What you open about this agent, as one frosted dock: its profile, its space, its
            computer, and how it runs. */}
        <nav className="ac-dock" aria-label={`${agent.name}'s pages`}>
          <button type="button" className="ac-dock-btn" tabIndex={-1} onClick={() => hubUi.openProfile(agentId)} title="Instructions, memory, skills, apps and schedules">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <circle cx="8" cy="5.5" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M3 13.5c.6-2.4 2.6-3.7 5-3.7s4.4 1.3 5 3.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <span>Profile</span>
          </button>
          <button type="button" className="ac-dock-btn" tabIndex={-1} onClick={() => spaceUi.open(agentId)} title="The page this agent keeps for you">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <rect x="2.2" y="2.5" width="11.6" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M2.2 6h11.6M6 6v7.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span>Space</span>
          </button>
          <ComputerButton agentId={agentId} />
          <span className="ac-dock-sep" aria-hidden />
          <AgentSettings agentId={agentId} name={agent.name} harness={agent.harness} busy={busy} folder={agent.folder} workFolder={agent.workFolder} />
        </nav>
        <div className="ac-bar-actions">
          {!beside && <GoTo agentId={agentId} name={agent.name} />}
          {!fresh && <ClearChat agentId={agentId} name={agent.name} busy={busy} empty={false} />}
          {actions}
        </div>
      </header>

      <div className="ac-scroll" ref={scroller} onScroll={follow.onScroll} aria-live="polite">
        <div className="ac-col" ref={column}>
          <CallLine agentId={agentId} />
          {fresh ? (
            <Empty agent={agent} name={agent.name} avatar={avatar} chief={agent.role === "chief"} onPick={(t) => void hubStore.send(agentId, t)}>
              <VoiceCard agentId={agentId} />
              <Composer agentId={agentId} name={agent.name} busy={busy} att={att} />
            </Empty>
          ) : (
            units.map((u, i) => {
              const b = u.kind === "block" ? u.block : null;
              const kind = b ? b.kind : "progress";
              return (
                <div key={u.kind === "progress" ? `${u.id}${u.live ? ":live" : ""}` : u.id} className="ac-turn" data-kind={kind}>
                  {/* Who is talking, once at the start of each of the agent's turns. */}
                  {kind !== "user" && kind !== "call" && (i === 0 || isUser(units[i - 1]) || isCall(units[i - 1])) && (
                    <span className="ac-turn-who">
                      <Face avatar={avatar} size="xs" />
                      {agent.name}
                    </span>
                  )}
                  {u.kind === "progress" ? (
                    <Progress unit={u} agentId={agentId} working={working && i === units.length - 1 && u.live ? working : null} />
                  ) : b?.kind === "space" ? (
                    <SpaceChatCard card={b} />
                  ) : b?.kind === "card" ? (
                    <CardView step={b.step} />
                  ) : (
                    b && <BlockView block={b} live={live} agentId={agentId} />
                  )}
                </div>
              );
            })
          )}
          {approvals.length > 0 && (list.length === 0 || list[list.length - 1].kind === "user") && (
            <span className="ac-turn-who">
              <Face avatar={avatar} size="xs" />
              {agent.name}
            </span>
          )}
          {approvals.map((a) => (
            <Ask key={a.id} approval={a} />
          ))}
          {onCall && approvals.length > 0 && <p className="ac-ask-voice">Say an option, or pick one</p>}
          {approvals.length === 0 &&
            answered.map((a) => (
              <p key={a.approvalId} className="ac-voice-answered">
                Answered by voice: {a.label || "done"}
              </p>
            ))}
          {offerFor && <SkillOffer key={offerFor} agentId={agentId} turnId={offerFor} />}
          {working && !(units.length > 0 && units[units.length - 1].kind === "progress" && (units[units.length - 1] as { live: boolean }).live) && (
            <div className="ac-working" role="status">
              <span className="ac-working-mark" aria-hidden>
                <Spinner />
              </span>
              <span className="ac-shimmer">{working}</span>
            </div>
          )}
          {noReply && (
            <p className="ac-noreply">
              No reply yet. {agent.name} may not be running. Check its harness on the Agents page, then send again.
            </p>
          )}
        </div>
      </div>

      <div className="ac-foot">
        {/* Shown once you scroll back; sits just above the composer, out of the reading column's way. */}
        {follow.away && !fresh && (
          <button type="button" className="ac-jump" tabIndex={-1} onClick={follow.jump}>
            <Glyph d="M12 5v14M6 13l6 6 6-6" /> Latest
          </button>
        )}
        {trouble && (
          <p className="ac-banner" role="status">
            <Glyph d="M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            {agent.stateDetail}
          </p>
        )}
        {plan && <PlanStrip plan={plan} />}
        {!fresh && <VoiceCard agentId={agentId} />}
        {!fresh && <Composer agentId={agentId} name={agent.name} busy={busy} att={att} />}
      </div>
    </section>
  );
}

/** What the agent is doing right now: the latest step still running, if any. */
function runningStep(items: readonly ChatItem[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "message" && it.message.role === "user") return "";
    if (it.kind === "activity" && (it.activity.status === "running" || it.activity.status === "pending")) return it.activity.kind === "thought" ? "Thinking" : it.activity.title;
  }
  return "";
}

// --- Blocks ------------------------------------------------------------------------------------

function BlockView({ block, live, agentId }: { block: Exclude<ChatBlock, { kind: "card" }>; live: boolean; agentId: string }) {
  if (block.kind === "user" && block.schedule) return <ScheduleMessage schedule={block.schedule} text={block.text} time={live ? clock(block.ts) : null} />;
  if (block.kind === "user" && block.team) return <TeamChatNote team={block.team} text={block.text} time={live ? clock(block.ts) : null} />;
  if (block.kind === "user") {
    return (
      <div className="ac-user">
        {block.files && <SentFiles files={block.files} fetchFile={(id) => hubStore.file(`/agents/${encodeURIComponent(agentId)}/files/${encodeURIComponent(id)}`)} />}
        {block.said === "voice" && (
          <span className="ac-said" title="Passed on by the voice during a call">
            <Glyph d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
            Said
          </span>
        )}
        {block.said === "companion" && (
          <span className="ac-said" title="Handed over from Polly in the notch, with your screen">
            <Glyph d="M3.5 6.5h17v11h-17zM9 6.5v1.6a1.5 1.5 0 0 0 1.5 1.5h3a1.5 1.5 0 0 0 1.5-1.5V6.5" />
            From Polly
          </span>
        )}
        {block.text && <div className="ac-user-bubble">{block.text}</div>}
        {live && <span className="ac-time">{clock(block.ts)}</span>}
      </div>
    );
  }
  if (block.kind === "call") return <CallMark block={block} />;
  if (block.kind === "reply") return <Reply text={block.text} streaming={block.streaming} ts={live ? block.ts : null} images={block.images} agentId={agentId} />;
  return <Steps block={block} />;
}

/** A voice call in the chat: "Voice call · 3:52 PM", and at its end the length with the call's
 *  lines folded under it. The voice's own lines are never chat messages. */
function CallMark({ block }: { block: Extract<ChatBlock, { kind: "call" }> }) {
  const [open, setOpen] = useState(false);
  const at = block.ts ? new Date(toMs(block.ts)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  if (block.which === "started") {
    return (
      <div className="ac-call">
        <span className="ac-call-rule">Voice call{at ? ` · ${at}` : ""}</span>
      </div>
    );
  }
  const length = block.minutes ? `${block.minutes} min` : "under a minute";
  return (
    <div className="ac-call">
      <span className="ac-call-rule">Voice call ended · {length}</span>
      {block.lines.length > 0 && (
        <button type="button" className="ac-call-fold" tabIndex={-1} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide what was said" : `What was said (${block.lines.length})`}
        </button>
      )}
      {open && (
        <ol className="ac-call-lines">
          {block.lines.map((line, i) => (
            <li key={i}>
              <b>{line.role === "you" ? "You" : "Voice"}</b>
              <span>{line.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Reply({ text, streaming, ts, images, agentId }: { text: string; streaming: boolean; ts: number | null; images: ImageRef[]; agentId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ac-reply" data-streaming={streaming || undefined}>
      {(text || images.length === 0) && <div className="ac-md">{text ? <Markdown text={text} /> : <p className="ac-dim">…</p>}</div>}
      {images.length > 0 && (
        <div className="ac-images">
          {images.map((img) => (
            <ChatImage key={img.name} agentId={agentId} image={img} />
          ))}
        </div>
      )}
      {!streaming && text && (
        <div className="ac-reply-tools">
          <button
            type="button"
            className="ac-icon-btn"
            tabIndex={-1}
            data-done={copied || undefined}
            aria-label={copied ? "Copied" : "Copy reply"}
            title={copied ? "Copied" : "Copy"}
            onClick={() => {
              void navigator.clipboard?.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              });
            }}
          >
            {copied ? <Glyph d="M5 12.5l4.5 4.5L19 7.5" /> : <Glyph d="M9 9h10v11H9zM5 15V4h10" />}
          </button>
          {ts !== null && <span className="ac-time">{clock(ts)}</span>}
        </div>
      )}
    </div>
  );
}

/** An image the agent showed, fetched with the backend's token; opens full size on click. */
function ChatImage({ agentId, image }: { agentId: string; image: ImageRef }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let gone = false;
    hubStore
      .file(`/agents/${encodeURIComponent(agentId)}/images/${encodeURIComponent(image.name)}`)
      .then((blob) => {
        if (gone) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [agentId, image.name]);
  if (failed) return <span className="ac-image is-missing">The image could not be loaded.</span>;
  if (!url) return <span className="ac-image is-loading" aria-label="Loading image" />;
  return (
    <>
      <button type="button" className="ac-image" tabIndex={-1} onClick={() => setBig(true)} aria-label="Open image">
        <img src={url} alt="" />
      </button>
      {big && (
        <div className="ac-lightbox" role="dialog" aria-label="Image" onClick={() => setBig(false)}>
          <img src={url} alt="" />
        </div>
      )}
    </>
  );
}

function Steps({ block }: { block: Extract<ChatBlock, { kind: "steps" }> }) {
  // Open while it runs; folded once done, unless opened by hand.
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? block.running;
  if (block.steps.length === 1) return <StepRow step={block.steps[0]} />;
  return (
    <div className="ac-steps" data-running={block.running || undefined}>
      <button type="button" className="ac-steps-head" tabIndex={-1} onClick={() => setOpen(!shown)} aria-expanded={shown}>
        {block.running ? <Spinner /> : <Glyph d="M4 7h16M4 12h10M4 17h7" />}
        <span className={block.running ? "ac-shimmer" : undefined}>{stepsLabel(block)}</span>
        <Chevron open={shown} />
      </button>
      {shown && (
        <div className="ac-steps-list">
          {block.steps.map((s) => (
            <StepRow key={s.activity.id} step={s} />
          ))}
        </div>
      )}
    </div>
  );
}

type Shown = ChatBlock | SpaceCardBlock;
type ProgressUnit = Extract<ChatUnit<Shown>, { kind: "progress" }>;

const isUser = (u: ChatUnit<Shown>) => u.kind === "block" && u.block.kind === "user";
/** A voice call's divider: what the agent says after it starts with its name again. */
const isCall = (u: ChatUnit<Shown>) => u.kind === "block" && u.block.kind === "call";

/** Updates of a live run shown at once; earlier ones fold into one row. */
const KEEP = 3;

/**
 * A turn's progress as one timeline: each step group with the short update the agent gave after
 * it. While it runs, the newest few show and earlier ones fold away; once the answer is in, the
 * whole run folds to one line above it.
 */
function Progress({ unit, agentId, working }: { unit: ProgressUnit; agentId: string; working: string | null }) {
  const [open, setOpen] = useState(false);
  const only = unit.entries[0];
  if (!unit.live && unit.entries.length === 1 && only.steps && !only.note) return <Steps block={only.steps} />;
  const hidden = unit.live && !open ? Math.max(0, unit.entries.length - KEEP) : 0;
  const entries = (
    <div className="ac-tl" data-live={unit.live || undefined}>
      {hidden > 0 && (
        <button type="button" className="ac-steps-head ac-tl-more" tabIndex={-1} onClick={() => setOpen(true)}>
          <Glyph d="M12 5v14M6 11l6-6 6 6" />
          <span>
            {hidden} earlier {hidden === 1 ? "update" : "updates"}
          </span>
        </button>
      )}
      {unit.entries.slice(hidden).map((e) => (
        <div key={e.id} className="ac-tl-entry">
          {e.steps && <Steps block={e.steps} />}
          {e.note && <Note reply={e.note} agentId={agentId} bare={!e.steps} />}
        </div>
      ))}
      {working && (
        <div className="ac-tl-entry">
          <div className="ac-steps-head ac-tl-working" role="status">
            <Spinner />
            <span className="ac-shimmer">{working}</span>
          </div>
        </div>
      )}
    </div>
  );
  if (unit.live) return entries;
  return (
    <div className="ac-steps">
      <button type="button" className="ac-steps-head" tabIndex={-1} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Glyph d="M4 7h16M4 12h10M4 17h7" />
        <span>{progressLabel(unit)}</span>
        <Chevron open={open} />
      </button>
      {open && <div className="ac-tl-sub">{entries}</div>}
    </div>
  );
}

/** An update on the way: the agent's words under the steps they follow, set as part of the run. */
function Note({ reply, agentId, bare }: { reply: Extract<ChatBlock, { kind: "reply" }>; agentId: string; bare: boolean }) {
  return (
    <div className="ac-tl-note" data-streaming={reply.streaming || undefined} data-bare={bare || undefined}>
      {reply.text && (
        <div className="ac-md">
          <Markdown text={reply.text} />
        </div>
      )}
      {reply.images.length > 0 && (
        <div className="ac-images">
          {reply.images.map((img) => (
            <ChatImage key={img.name} agentId={agentId} image={img} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Keeps the chat on its newest output while you are there. A ResizeObserver on the column (and
 * the scroll area) catches every change in height: streamed words, new steps, a group opening, an
 * image arriving, the composer growing. Only scrolling up stops it (followAfterScroll); scrolling
 * back to the bottom, "Latest" or sending a message starts it again.
 */
function useFollow(scroller: RefObject<HTMLDivElement | null>, column: RefObject<HTMLDivElement | null>, sent: string, ready: boolean) {
  const follow = useRef(true);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);
  const toBottom = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  }, [scroller]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !ready) return;
    const grew = new ResizeObserver(() => {
      if (follow.current) toBottom();
    });
    grew.observe(el);
    if (column.current) grew.observe(column.current);
    return () => grew.disconnect();
  }, [scroller, column, toBottom, ready]);
  // A new message of yours (or the conversation arriving) goes to the bottom.
  useLayoutEffect(() => {
    follow.current = true;
    setAway(false);
    toBottom();
  }, [sent, toBottom, ready]);
  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const next = followAfterScroll({ follow: follow.current, lastTop: lastTop.current, top: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight });
    lastTop.current = el.scrollTop;
    follow.current = next;
    setAway(!next);
  }, [scroller]);
  const jump = useCallback(() => {
    follow.current = true;
    setAway(false);
    toBottom();
  }, [toBottom]);
  return { away, onScroll, jump };
}

/** True when an opened step has something to show. */
const hasBody = (a: Activity): boolean => !!(a.detail.trim() || a.diffs?.length || a.output || a.command || a.locations?.length);

function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const render = useRenderToolCall();
  const a = step.activity;
  const detail = a.detail.trim();
  const title = a.kind === "thought" ? (a.status === "done" ? "Thought" : "Thinking") : a.title;
  const stat = diffStat(a);
  const body = hasBody(a);
  const head = (
    <>
      <StatusIcon status={a.status} kind={a.kind} tool={a.tool} />
      <span className="ac-step-title">{title}</span>
      {a.status === "failed" && <span className="ac-step-flag">Failed</span>}
      {stat && (
        <span className="ac-step-stat">
          <b className="is-add">+{stat.added}</b> <b className="is-del">−{stat.removed}</b>
        </span>
      )}
      {a.kind === "thought" && detail && <span className="ac-step-peek">{detail.split("\n")[0]}</span>}
      {body && <Chevron open={open} />}
    </>
  );
  return (
    <div className="ac-step" data-status={a.status} data-kind={a.kind}>
      {body ? (
        <button type="button" className="ac-step-head" tabIndex={-1} onClick={() => setOpen(!open)} aria-expanded={open}>
          {head}
        </button>
      ) : (
        <div className="ac-step-head">{head}</div>
      )}
      {open && body && <div className="ac-step-body">{render({ toolCall: step.call, toolMessage: step.result })}</div>}
    </div>
  );
}

/** A card the agent put in the chat, drawn by its renderer. */
function CardView({ step }: { step: Step }) {
  const render = useRenderToolCall();
  return <div className="ac-card-wrap">{render({ toolCall: step.call, toolMessage: step.result })}</div>;
}

// --- Asks --------------------------------------------------------------------------------------

function Ask({ approval }: { approval: Approval }) {
  // A choice or form whose card is not in this chat (an older conversation): the card itself.
  if (approval.card?.type === "choice") return <ChoiceCard card={{ ...approval.card, askId: approval.id }} />;
  if (approval.card?.type === "form") return <FormCard card={{ ...approval.card, askId: approval.id }} />;
  // A skill an agent wrote whose card is not in this chat: the card itself.
  if (approval.card?.type === "skill") return <SkillCard card={approval.card} />;
  if (isVaultAskId(approval.id))
    return (
      <div className="ac-ask" role="group" aria-label="Key request">
        <div className="ac-ask-head">
          <Glyph d="M15 3a6 6 0 1 1-5.5 8.4L3 17.9V21h3v-2.3h2.3v-2.3h2.1l1.4-1.4A6 6 0 0 1 15 3zm1.5 4.5h.01" />
          <span>Asks for a key</span>
        </div>
        <p className="ac-ask-title">{approval.title}</p>
        <VaultAskBody need={approval} selected={false} />
      </div>
    );
  return <PlainAsk approval={approval} />;
}

function PlainAsk({ approval }: { approval: Approval }) {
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
        <span>{question ? "Asks you" : approval.computerLogin ? "Needs you on its computer" : "Needs your permission"}</span>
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
  const now = plan.entries.find((e) => e.status === "in_progress") ?? plan.entries.find((e) => e.status !== "completed");
  return (
    <div className="ac-plan" data-open={open || undefined}>
      <button type="button" className="ac-plan-head" tabIndex={-1} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="ac-plan-count">
          Plan {plan.done}/{total}
        </span>
        <span className="ac-plan-bar" aria-hidden>
          <span style={{ width: `${(plan.done / total) * 100}%` }} />
        </span>
        <span className="ac-plan-now">{plan.done === total ? "All done" : now?.content}</span>
        <Chevron open={open} up />
      </button>
      {open && (
        <ol className="ac-plan-list">
          {plan.entries.map((e, i) => {
            const state = e.status === "completed" ? "done" : e.status === "in_progress" ? "active" : "todo";
            return (
              <li key={i} data-state={state}>
                <span className="ac-plan-mark" aria-hidden>
                  {state === "done" ? <Glyph d="M5 12l4 4 10-10" /> : state === "active" ? <Spinner /> : null}
                </span>
                {e.content}
                {e.priority === "high" && state !== "done" && <span className="ac-plan-high">High</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function Composer({ agentId, name, busy, att }: { agentId: string; name: string; busy: boolean; att: Attachments }) {
  const [draft, setDraft] = useState(() => chatDraft.take());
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
  const [guard, setGuard] = useState<SecretHit | null>(null);
  // The Vault is ready before a pasted key needs it.
  useEffect(() => vaultStore.start(), []);
  const ready = !att.uploading && att.items.every((i) => i.state === "done");
  const canSend = (!!draft.trim() || att.ids.length > 0) && ready;
  const send = (anyway = false) => {
    const text = draft.trim();
    if (!text && !att.ids.length) return;
    if (!ready) {
      setError(att.uploading ? "Still attaching. Send once the files are in." : "Remove or retry the files that did not attach.");
      return;
    }
    // A key or a password does not go into the chat unless the user says so.
    const hit = anyway || !text ? null : findSecret(text);
    if (hit) {
      setGuard(hit);
      return;
    }
    const files = att.ids;
    const kept = att.items;
    setGuard(null);
    setDraft("");
    setError("");
    att.clear();
    hubStore.send(agentId, text, files).catch((e: unknown) => {
      setDraft(text);
      att.restore(kept);
      setError(e instanceof Error && e.message && !e.message.startsWith("POST ") ? e.message : "That did not go through. Check the connection and send again.");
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
      <AttachTray att={att} />
      {guard && (
        <KeyGuard
          hit={guard}
          agentId={agentId}
          agentName={name}
          onSaved={(env) => {
            setDraft(withoutSecret(draft, guard, `$${env}`));
            setGuard(null);
            box.current?.focus();
          }}
          onRemove={() => {
            setDraft(withoutSecret(draft, guard));
            setGuard(null);
            box.current?.focus();
          }}
          onSendAnyway={() => send(true)}
        />
      )}
      <textarea
        ref={box}
        rows={1}
        value={draft}
        placeholder={`Message ${name}`}
        aria-label={`Message ${name}`}
        autoCorrect="off"
        autoCapitalize="sentences"
        // No system writing suggestions over the composer (WebKit's `writingsuggestions`).
        {...{ writingsuggestions: "false" }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (guard && !e.target.value.includes(guard.match)) setGuard(null);
        }}
        onPaste={(e) => {
          const files = pastedFiles(e);
          if (!files.length) return;
          e.preventDefault();
          att.add(files);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="ac-composer-row">
        <AttachButton onFiles={att.add} className="att-btn ac-attach" />
        <span className="ac-hint">
          <kbd>↵</kbd> send <kbd>⇧↵</kbd> new line
        </span>
        <MicButton agentId={agentId} />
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
          <button type="submit" className="ac-round is-send" tabIndex={-1} disabled={!canSend} title="Send (Enter)" aria-label="Send">
            <Glyph d="M12 19V5M5 12l7-7 7 7" />
          </button>
        )}
      </div>
    </form>
  );
}

const SUGGEST_MEMBER = ["What are you working on?", "Show me what you made today", "Plan your next steps"];

/** Icons for the suggestion cards, in order. */
const SUGGEST_ICON = [
  "M4 6h16M4 12h16M4 18h10",
  "M12 4v16M4 12h16",
  "M7 4v3M17 4v3M4.5 9h15M5.5 6h13a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z",
];
const SUGGEST_ICON_MEMBER = ["M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z", "M4 6h16v12H4zM4 14l4-4 4 4 3-3 5 5", SUGGEST_ICON[2]];

function Empty({ agent, name, avatar, chief, onPick, children }: { agent: Agent; name: string; avatar: string; chief: boolean; onPick(text: string): void; children: ReactNode }) {
  // An agent from the marketplace suggests its own first messages.
  const own = (agent.starters ?? []).slice(0, 3);
  const ideas = chief ? SUGGEST_CHIEF : own.length ? own : SUGGEST_MEMBER;
  const icons = chief ? SUGGEST_ICON : SUGGEST_ICON_MEMBER;
  return (
    <div className="ac-empty">
      <Face avatar={avatar} size="xxl" banner={bannerOf(agent)} seed={agent.id} alive />
      <h2>
        {chief ? "What should the office do today?" : `What should ${name} work on?`}
        <span>
          {chief
            ? "The Chief of Staff plans the work, hires and briefs the team, and reports back."
            : agent.profile?.summary
              ? `${agent.title ? `${name}, your ${agent.title}. ` : ""}${agent.profile.summary}`
              : `${name} works on it at their desk and tells you when it needs you.`}
        </span>
      </h2>
      <div className="ac-empty-compose">{children}</div>
      <div className="ac-suggest">
        {ideas.map((idea, k) => (
          <button key={idea} type="button" tabIndex={-1} onClick={() => onPick(idea)}>
            <span className="ac-suggest-icon">
              <Glyph d={icons[k % icons.length]} />
            </span>
            <span className="ac-suggest-text">{idea}</span>
            <span className="ac-suggest-go">
              Ask
              <Glyph d="M5 12h14M13 6l6 6-6 6" />
            </span>
          </button>
        ))}
      </div>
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

/** Teleports you to the agent in the office (the map's teleport): the tablet closes on arrival. If
 *  the agent cannot be reached, the teleport says why and nothing moves. */
function GoTo({ agentId, name }: { agentId: string; name: string }) {
  const [going, setGoing] = useState(false);
  return (
    <button
      type="button"
      className="hub-mic ac-round-btn"
      tabIndex={-1}
      disabled={going}
      title={`Go to ${name}'s desk`}
      aria-label={`Go to ${name}`}
      onClick={() => {
        setGoing(true);
        void teleportTo({ kind: "agent", agentId }).finally(() => setGoing(false));
      }}
    >
      {going ? <Spinner /> : <Glyph d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />}
    </button>
  );
}

/** Clears the conversation after asking: the agent forgets it and starts fresh. */
function ClearChat({ agentId, name, busy, empty }: { agentId: string; name: string; busy: boolean; empty: boolean }) {
  const [asking, setAsking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asking) return;
    // A click anywhere else puts the question away.
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setAsking(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [asking]);
  useEffect(() => {
    setAsking(false);
    setFailed(false);
  }, [agentId]);
  const clear = async () => {
    setClearing(true);
    setFailed(false);
    try {
      await hubStore.clear(agentId);
      setAsking(false);
    } catch {
      setFailed(true);
    } finally {
      setClearing(false);
    }
  };
  return (
    <div className="ac-clear" ref={box}>
      <button
        type="button"
        className="hub-mic ac-round-btn"
        tabIndex={-1}
        disabled={empty}
        aria-expanded={asking}
        aria-label="Clear this chat"
        title={empty ? "Nothing to clear" : "Clear this chat"}
        onClick={() => setAsking((a) => !a)}
      >
        <Glyph d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
      </button>
      {asking && (
        <div className="ac-clear-ask" role="dialog" aria-label="Clear this chat">
          <b>Clear this chat?</b>
          <p>
            {name} forgets this conversation and starts fresh with your next message.
            {busy ? ` This also stops what ${name} is doing.` : ""} Files in its folder stay.
          </p>
          {failed && <p className="ac-clear-failed">Could not clear it. Is Polly's backend running?</p>}
          <div className="ac-clear-actions">
            <button type="button" className="ac-clear-go" tabIndex={-1} disabled={clearing} onClick={() => void clear()}>
              {clearing ? "Clearing…" : "Clear chat"}
            </button>
            <button type="button" className="ac-clear-keep" tabIndex={-1} onClick={() => setAsking(false)}>
              Keep
            </button>
          </div>
        </div>
      )}
    </div>
  );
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
  card: "M4 5h16v14H4zM4 10h16M10 10v9",
  call: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21",
};

/** A tool step's icon by the kind of tool the harness says it is (ACP's tool kinds). */
const TOOL_ICON: Record<string, string> = {
  read: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5M9 13h6M9 17h4",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  delete: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  move: "M5 12h14M13 6l6 6-6 6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  execute: "M4 5h16v14H4zM7.5 10l2.5 2-2.5 2M12.5 14.5h4",
  fetch: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9s1.2-6.4 3.7-9z",
};

/** A failed step keeps its own icon; the row says "Failed" in words instead of a red cross. */
function StatusIcon({ status, kind, tool }: { status: Activity["status"]; kind?: Activity["kind"]; tool?: string }) {
  if (status === "running") return <Spinner />;
  if (status === "pending") return <Glyph d="M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z" />;
  if (kind === "tool" && tool && TOOL_ICON[tool]) return <Glyph d={TOOL_ICON[tool]} />;
  return <Glyph d={kind ? KIND_ICON[kind] : "M5 12l4 4 10-10"} />;
}
