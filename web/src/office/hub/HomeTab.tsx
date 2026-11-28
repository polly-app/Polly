// Home: where the tablet opens. A greeting, one composer that sends to whoever you pick (the
// Chief by default) and opens their chat, and a tray with the staff who need you or are busy.

import { useCallback, useEffect, useRef, useState } from "react";
import { useAgentAvatars } from "./avatars";
import { AgentCard } from "./AgentCard";
import type { Agent } from "./contract";
import { Face } from "./Face";
import { chiefOf, sortPeople } from "./hubState";
import { hubStore, useHub } from "./hubStore";
import { hubUi } from "./hubUi";
import { MicButton, useVoiceFiles, VoiceCard } from "./voice/VoiceCard";
import { AttachButton, AttachTray, DropVeil, pastedFiles, useAttachments, useFileDrop } from "./chat/attach";

function greeting(hour: number): string {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const TRAY = 3;

export function HomeTab() {
  const { data } = useHub();
  const chief = chiefOf(data.agents);
  const people = sortPeople(data.agents);
  const [to, setTo] = useState<string | null>(null);
  const target: Agent | undefined = data.agents.find((a) => a.id === to) ?? chief ?? people[0];
  const needs = data.approvals.length;
  const staff = people.filter((a) => a.role !== "chief");

  return (
    <div className="hub-home">
      <div className="hub-home-hero">
        {needs > 0 && (
          <button type="button" className="hub-home-alert" tabIndex={-1} onClick={() => hubUi.setTab("needs")}>
            <span className="hub-badge">{needs}</span>
            {needs === 1 ? "request is" : "requests are"} waiting for your answer
            <span className="hub-home-alert-go">
              Review
              <Arrow />
            </span>
          </button>
        )}
        <img className="hub-home-logo" src="./brand/app-icon.png" alt="" draggable={false} />
        <h1 className="hub-home-title">
          {greeting(new Date().getHours())}
          <span>What should the office work on?</span>
        </h1>

        <div className="hub-home-card">
          {target ? <Composer target={target} agents={people} onPick={setTo} /> : <p className="hub-home-none">Nobody works here yet.</p>}
          {staff.length > 0 && (
            <div className="hub-home-tray">
              <div className="hub-home-tray-head">
                <span>Your staff</span>
                <button type="button" tabIndex={-1} onClick={() => hubUi.setTab("people")}>
                  See all {staff.length}
                  <Arrow />
                </button>
              </div>
              <div className="hub-home-cards">
                {staff.slice(0, TRAY).map((a) => (
                  <AgentCard key={a.id} agent={a} compact />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Composer({ target, agents, onPick }: { target: Agent; agents: Agent[]; onPick(id: string): void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const isChief = target.role === "chief";

  // Attached files go to whoever the message is for, so a new recipient gets them again.
  const upload = useCallback(
    (file: File) => {
      const send = hubStore.uploader(target.id);
      return send ? send(file) : Promise.reject(new Error("Attaching needs the office backend."));
    },
    [target.id],
  );
  const att = useAttachments(upload);
  const drop = useFileDrop(att.add);
  const sentTo = useRef(target.id);
  useEffect(() => {
    if (sentTo.current === target.id) return;
    sentTo.current = target.id;
    const files = att.items.map((i) => i.file);
    if (!files.length) return;
    att.clear();
    att.add(files);
    // Only when the recipient changes.
  }, [target.id]);
  const ready = !att.uploading && att.items.every((i) => i.state === "done");

  const send = () => {
    const message = text.trim();
    if ((!message && !att.ids.length) || busy) return;
    if (!ready) {
      setError(att.uploading ? "Still attaching. Send once the files are in." : "Remove or retry the files that did not attach.");
      return;
    }
    setBusy(true);
    setError("");
    hubStore
      .send(target.id, message, att.ids)
      .then(() => {
        setText("");
        att.clear();
        hubUi.openChat(target.id, isChief);
      })
      .catch(() => setError("That did not go through. Check the connection and send again."))
      .finally(() => setBusy(false));
  };

  useVoiceFiles(target.id, att);

  return (
    <>
    <div className="hub-compose-voice">
      <VoiceCard agentId={target.id} />
    </div>
    <form
      className="hub-compose"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) field.current?.focus();
      }}
      {...drop.handlers}
    >
      <DropVeil over={drop.over} to={target.name} />
      <AttachTray att={att} />
      <textarea
        ref={field}
        value={text}
        rows={2}
        onChange={(e) => setText(e.target.value)}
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
        placeholder={isChief ? "Ask the Chief of Staff to hire, plan or check on anyone…" : `Give ${target.name} something to do…`}
        aria-label={`Message ${target.name}`}
      />
      {error && <p className="hub-error">{error}</p>}
      <div className="hub-compose-bar">
        <AttachButton onFiles={att.add} className="att-btn hub-attach" />
        <Recipient target={target} agents={agents} onPick={onPick} />
        <span className="hub-compose-hint">
          <kbd className="hub-kbd">↵</kbd> send
        </span>
        <MicButton agentId={target.id} />
        <button type="submit" className="hub-send" disabled={(!text.trim() && !att.ids.length) || !ready || busy} aria-label={`Send to ${target.name}`}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </form>
    </>
  );
}

/** Who the message goes to: a chip that opens a short list of everyone. */
function Recipient({ target, agents, onPick }: { target: Agent; agents: Agent[]; onPick(id: string): void }) {
  const avatarOf = useAgentAvatars();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div className="hub-to" ref={box}>
      <button type="button" className="hub-to-btn" tabIndex={-1} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Face avatar={avatarOf(target)} size="xs" />
        <span>{target.name}</span>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="hub-to-menu" role="listbox" aria-label="Send to">
          {agents.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={a.id === target.id}
                onClick={() => {
                  onPick(a.id);
                  setOpen(false);
                }}
              >
                <Face avatar={avatarOf(a)} size="xs" />
                <span>{a.name}</span>
                {a.role === "chief" && <em>Chief</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
      <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
