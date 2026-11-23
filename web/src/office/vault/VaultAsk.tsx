// An agent asks for a key it does not have (`request_secret`). Shown in Needs you and in the
// agent's chat: what the key is for, where it may go, a password field, and Save or Decline. The
// key goes from this field to the Vault on this Mac, never into the chat or to the agent.
//
// Also the paste guard: a message about to go into a chat that carries a key or a password is held
// back, with Save in the Vault, Remove it and Send anyway.

import { useEffect, useRef, useState } from "react";
import type { Approval } from "../hub/contract";
import { useHub } from "../hub/hubStore";
import { envName, hostList, type SecretHit } from "./keyGuard";
import { vaultStore } from "./vaultStore";
import "./vault.css";

export function VaultAskBody({ need, selected }: { need: Approval; selected: boolean }) {
  const { data } = useHub();
  const request = need.vaultRequest;
  const agent = data.agents.find((a) => a.id === need.agentId);
  const name = agent?.name ?? "The agent";
  const [value, setValue] = useState("");
  const [hosts, setHosts] = useState(request?.hosts.join(", ") ?? "");
  const [saveFor, setSaveFor] = useState<"agent" | "all">("agent");
  const [busy, setBusy] = useState<"save" | "decline" | null>(null);
  const [problem, setProblem] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selected) field.current?.focus({ preventScroll: true });
  }, [selected]);
  useEffect(() => vaultStore.start(), []);
  if (!request) return need.detail ? <p>{need.detail}</p> : null;
  const where = hostList(hosts);

  const answer = async (decline: boolean) => {
    setBusy(decline ? "decline" : "save");
    setProblem("");
    const why = await vaultStore.answer(need.id, decline ? { decline: true } : { value, hosts: where, saveFor });
    setBusy(null);
    if (why) setProblem(why);
  };

  return (
    <form
      className="vlt-ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void answer(false);
      }}
    >
      <p className="vlt-ask-what">
        <span className="vlt-ico" data-kind="key" aria-hidden>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 2.5a3.5 3.5 0 1 1-3.2 4.9L2.5 11.7V13.5h2v-1.5H6V10.5h1.4l.9-.9A3.5 3.5 0 0 1 10 2.5ZM11 5.5h.01" />
          </svg>
        </span>
        <span>
          <span>{request.why || `${name} needs this key for its work.`}</span>
          <span>
            On {name}'s computer as <code className="is-mono">${request.name}</code>
          </span>
        </span>
      </p>
      <label className="vlt-field">
        <span className="vlt-label">The key</span>
        <input
          ref={field}
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Paste the key here, not in the chat"
          autoComplete="off"
          onKeyDown={(e) => e.stopPropagation()}
        />
      </label>
      <label className="vlt-field">
        <span className="vlt-label">May be sent to</span>
        <input value={hosts} onChange={(e) => setHosts(e.target.value)} autoComplete="off" spellCheck={false} onKeyDown={(e) => e.stopPropagation()} />
      </label>
      <div className="vlt-seg" role="radiogroup" aria-label="Who may use it">
        <button type="button" role="radio" tabIndex={-1} aria-checked={saveFor === "agent"} onClick={() => setSaveFor("agent")}>
          Only {name}
        </button>
        <button type="button" role="radio" tabIndex={-1} aria-checked={saveFor === "all"} onClick={() => setSaveFor("all")}>
          Every agent
        </button>
      </div>
      <p className="vlt-privacy">
        <LockIcon />
        Saved in the Vault on this Mac. {name}'s computer only gets a placeholder that works for {where.length ? where.join(", ") : "the hosts above"}; {name} never sees the key.
      </p>
      {problem && (
        <p className="vlt-warn" role="alert">
          {problem}
        </p>
      )}
      <div className="hub-options">
        <button type="submit" className="hub-option is-allow" tabIndex={-1} disabled={!value.trim() || busy !== null}>
          {busy === "save" ? "Saving…" : "Save to the Vault"}
        </button>
        <button type="button" className="hub-option is-deny" tabIndex={-1} disabled={busy !== null} onClick={() => void answer(true)}>
          Decline
        </button>
      </div>
    </form>
  );
}

/** Over the composer when the message holds a key or a password. */
export function KeyGuard({
  hit,
  agentId,
  agentName,
  onSaved,
  onRemove,
  onSendAnyway,
}: {
  hit: SecretHit;
  agentId: string;
  agentName: string;
  onSaved(envVar: string): void;
  onRemove(): void;
  onSendAnyway(): void;
}) {
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(hit.suggest || "API_KEY");
  const [hosts, setHosts] = useState(hit.hosts.join(", "));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const password = hit.kind === "password";
  useEffect(() => vaultStore.start(), []);

  const save = async () => {
    setBusy(true);
    const env = envName(name);
    const why = await vaultStore.create({ kind: "key", name: env, hosts: hostList(hosts), value: hit.match, agents: [agentId] });
    setBusy(false);
    if (why) setProblem(why);
    else onSaved(env);
  };

  return (
    <div className="vlt-guard" role="alert">
      <div className="vlt-guard-head">
        <LockIcon />
        <span>
          <strong>{password ? "This looks like a password" : "This looks like an API key"}</strong>
          <span>
            Everything in the chat is seen by agents and kept in the conversation.{" "}
            {password ? `Sign in on ${agentName}'s computer yourself, or save the login in the Vault.` : "Keep it in the Vault instead."}
          </span>
        </span>
      </div>
      {saving && !password ? (
        // Not a <form>: this sits inside the chat composer's form, and forms do not nest.
        <div
          className="vlt-guard-form"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            }
          }}
        >
          <input className="is-mono" value={name} onChange={(e) => setName(e.target.value)} placeholder="ELEVENLABS_API_KEY" aria-label="Name of the key" spellCheck={false} />
          <input value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder="api.elevenlabs.io" aria-label="Hosts it may be sent to" spellCheck={false} />
          <button type="button" className="apps-btn is-go" disabled={busy || !name.trim() || !hosts.trim()} onClick={() => void save()}>
            {busy ? "Saving…" : `Save for ${agentName}`}
          </button>
        </div>
      ) : null}
      {problem && <p className="vlt-warn">{problem}</p>}
      <div className="vlt-guard-actions">
        {!password && !saving && (
          <button type="button" className="apps-btn is-go" onClick={() => setSaving(true)}>
            Save in the Vault
          </button>
        )}
        <button type="button" className="apps-btn" onClick={onRemove}>
          Remove it
        </button>
        <button type="button" className="vlt-link" onClick={onSendAnyway}>
          Send anyway
        </button>
      </div>
    </div>
  );
}

function LockIcon() {
  return (
    <svg className="vlt-lock" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2" />
    </svg>
  );
}
