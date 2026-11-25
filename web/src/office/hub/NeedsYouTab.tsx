// Needs you: every approval and question from every agent, answered right here with the keyboard.
// Up and Down choose a request. For an approval: A allows, D denies, Left and Right move between
// the options and Enter takes the focused one. A question focuses its answer box: type, Enter.

import { useEffect, useRef, useState } from "react";
import { AppAskBody } from "../apps/AppAsk";
import { CallAskBody } from "../calls/CallAsk";
import { isCallAskId } from "../calls/types";
import { isAppAskId } from "../apps/types";
import { DeptAskBody } from "../departments/DeptAskBody";
import { isDeptAskId } from "../departments/types";
import { isVaultAskId } from "../vault/types";
import { VaultAskBody } from "../vault/VaultAsk";
import { selectedNeed } from "./actions";
import { useAgentAvatars } from "./avatars";
import type { Approval } from "./contract";
import { Face } from "./Face";
import { hubStore, useHub } from "./hubStore";
import { hubUi, useHubUi } from "./hubUi";

function Question({ need, selected }: { need: Approval; selected: boolean }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selected) input.current?.focus({ preventScroll: true });
    else input.current?.blur();
  }, [selected]);
  const submit = () => {
    if (text.trim()) void hubStore.resolve(need.id, "answer", text.trim());
  };
  return (
    <form
      className="hub-answer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your answer" aria-label={`Answer: ${need.title}`} />
      <button type="submit" className="hub-option is-allow" disabled={!text.trim()}>
        Send <kbd className="hub-kbd">↵</kbd>
      </button>
    </form>
  );
}

const isComputerAsk = (need: Approval): boolean => need.computerLogin === true;

/** A choice or form an agent asked with a card: one pick answers a single choice right here; a
 *  form or a pick of several opens in the agent's chat, where the card has its fields. */
function CardAsk({ need, selected, isChief }: { need: Approval; selected: boolean; isChief: boolean }) {
  const card = need.card;
  if (card?.type === "choice" && !card.multiple)
    return (
      <div className="hub-options">
        {card.options.map((o) => (
          <button key={o} type="button" tabIndex={-1} className="hub-option is-other" onClick={() => void hubStore.resolve(need.id, "answer", JSON.stringify(o))}>
            {o}
          </button>
        ))}
      </div>
    );
  return (
    <div className="hub-options">
      <button type="button" tabIndex={-1} className="hub-option is-allow" data-focused={selected || undefined} onClick={() => hubUi.openChat(need.agentId, isChief)}>
        Answer in the chat
      </button>
    </div>
  );
}

export function NeedsYouTab() {
  const { data } = useHub();
  const ui = useHubUi();
  const avatarOf = useAgentAvatars();
  const current = selectedNeed(data.approvals, ui.needsIndex);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    list.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current?.id]);

  if (data.approvals.length === 0) return <p className="hub-empty">Nothing needs you. Everyone is getting on with it.</p>;

  return (
    <div className="hub-needs">
      <div className="hub-needs-list" ref={list}>
        {data.approvals.map((need, index) => {
          const agent = data.agents.find((a) => a.id === need.agentId);
          const selected = need.id === current?.id;
          const firstAllow = need.options.findIndex((o) => o.kind === "allow");
          const firstDeny = need.options.findIndex((o) => o.kind === "deny");
          return (
            <article key={need.id} className="hub-need" data-selected={selected} onPointerDown={() => hubUi.selectNeed(index)}>
              <header>
                {agent && <Face avatar={avatarOf(agent)} size="sm" />}
                <span className="hub-need-who">{agent?.name ?? "An agent"}</span>
                <span className="hub-need-kind">{need.kind === "question" ? "asks" : isCallAskId(need.id) ? "wants to make a call" : isVaultAskId(need.id) ? "asks for a key" : isComputerAsk(need) ? "needs you on its computer" : "wants approval"}</span>
              </header>
              <h3>{need.title}</h3>
              {need.detail && !isAppAskId(need.id) && !isDeptAskId(need.id) && !isVaultAskId(need.id) && <p>{need.detail}</p>}
              {isCallAskId(need.id) ? (
                <CallAskBody need={need} selected={selected} isChief={agent?.role === "chief"} />
              ) : isVaultAskId(need.id) ? (
                <VaultAskBody need={need} selected={selected} />
              ) : isDeptAskId(need.id) ? (
                <DeptAskBody need={need} selected={selected} optionIndex={ui.optionIndex} />
              ) : isAppAskId(need.id) ? (
                <AppAskBody need={need} selected={selected} optionIndex={ui.optionIndex} />
              ) : need.card ? (
                <CardAsk need={need} selected={selected} isChief={agent?.role === "chief"} />
              ) : need.kind === "question" ? (
                <Question need={need} selected={selected} />
              ) : (
                <div className="hub-options">
                  {need.options.map((o, k) => (
                    <button
                      key={o.id}
                      type="button"
                      tabIndex={-1}
                      className={`hub-option is-${o.kind}`}
                      data-focused={selected && k === ui.optionIndex}
                      onClick={() => void hubStore.resolve(need.id, o.id)}
                    >
                      {o.label}
                      {selected && k === firstAllow && <kbd className="hub-kbd">A</kbd>}
                      {selected && k === firstDeny && <kbd className="hub-kbd">D</kbd>}
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <footer className="hub-keys">
        <span>
          <kbd className="hub-kbd">↑</kbd>
          <kbd className="hub-kbd">↓</kbd> choose
        </span>
        <span>
          <kbd className="hub-kbd">A</kbd> allow
        </span>
        <span>
          <kbd className="hub-kbd">D</kbd> deny
        </span>
        <span>
          <kbd className="hub-kbd">←</kbd>
          <kbd className="hub-kbd">→</kbd> other options, <kbd className="hub-kbd">↵</kbd> confirm
        </span>
      </footer>
    </div>
  );
}
