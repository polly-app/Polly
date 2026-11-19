// The staff panel: who works here, a way into each agent's chat without walking anywhere, and
// hire and fire. A flat panel over the office.

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { INSTALLED_AVATARS, thumbUrl, avatarById } from "../characters/catalog";
import { useCharacterState } from "../characters/store";
import { agentStore, useAgentStore, useApprovals, useFolders } from "./agentStore";
import { FolderField } from "./FolderField";
import { STATE_LABEL } from "./labels";
import { tabletFocus } from "./tabletFocus";
import { Face } from "../hub/Face";
import type { AgentRecord, HarnessStatus } from "./types";

function HireForm({ harnesses, taken, onDone }: { harnesses: HarnessStatus[]; taken: ReadonlySet<string>; onDone(): void }) {
  const { user } = useCharacterState();
  const looks = useMemo(() => INSTALLED_AVATARS.filter((a) => a.id !== user.avatar), [user.avatar]);
  const firstFree = looks.find((a) => !taken.has(a.id)) ?? looks[0];
  const usable = harnesses.filter((h) => h.installed);
  const [name, setName] = useState("");
  const [look, setLook] = useState(firstFree?.id ?? "");
  const [harness, setHarness] = useState("");
  const [instructions, setInstructions] = useState("");
  const folders = useFolders();
  // Starts at the default from Settings; "" is a folder of its own.
  const [folder, setFolder] = useState<string | null>(null);
  const chosenFolder = folder ?? folders?.defaultFolder ?? "";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!harness && usable.length > 0) setHarness((usable.find((h) => h.id === "claude-code") ?? usable[0]).id);
  }, [harness, usable]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !harness) return;
    setBusy(true);
    setError("");
    agentStore
      .hire({ name: name.trim(), appearance: look, harness, instructions, folder: chosenFolder })
      .then(onDone)
      .catch((err: unknown) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : "Could not hire the agent.");
      });
  };

  return (
    <form className="staff-hire" onSubmit={submit}>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ada" autoFocus required />
      </label>
      <fieldset>
        <legend>Look</legend>
        <div className="staff-looks">
          {looks.map((a) => (
            <button
              key={a.id}
              type="button"
              className="staff-look"
              aria-pressed={look === a.id}
              aria-label={a.label}
              title={a.label}
              onClick={() => setLook(a.id)}
            >
              <img src={thumbUrl(a.id)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        Harness
        <select value={harness} onChange={(e) => setHarness(e.target.value)} required>
          {harnesses.length === 0 && <option value="">Loading…</option>}
          {harnesses.map((h) => (
            <option key={h.id} value={h.id} disabled={!h.installed}>
              {h.name}
              {h.installed ? "" : " (not installed)"}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Works in</legend>
        <FolderField
          value={chosenFolder}
          ownLabel="Its own folder"
          ownHint="A folder Polly keeps for this agent"
          recent={folders?.recentFolders}
          prompt="Choose the folder this agent works in."
          onChange={(next) => setFolder(next)}
        />
      </fieldset>
      <label>
        Instructions
        <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={4} placeholder="What this agent is for, and how it should work." />
      </label>
      {error && (
        <p className="staff-error" role="alert">
          {error}
        </p>
      )}
      <div className="staff-hire-actions">
        <button type="button" className="chat-btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="chat-btn is-primary" disabled={busy || !name.trim() || !harness}>
          Hire
        </button>
      </div>
    </form>
  );
}

function Row({ agent, needs }: { agent: AgentRecord; needs: number }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="staff-row" data-state={agent.state}>
      <button type="button" className="staff-open" onClick={() => tabletFocus.open(agent.id)}>
        <Face avatar={avatarById(agent.appearance).id} size="lg" />
        <span className="staff-name">
          {agent.name}
        </span>
        <span className="staff-line">
          <b data-state={agent.state}>{needs > 0 ? `Needs you (${needs})` : STATE_LABEL[agent.state]}</b>
          {agent.currentTask || agent.stateDetail || `Floor ${agent.desk.level}`}
        </span>
      </button>
      {confirm ? (
        <span className="staff-confirm">
          <button type="button" className="chat-btn is-stop" onClick={() => agentStore.fire(agent.id).catch(() => setConfirm(false))}>
            Fire {agent.name}
          </button>
          <button type="button" className="chat-btn" onClick={() => setConfirm(false)}>
            Keep
          </button>
        </span>
      ) : (
        <button type="button" className="staff-fire" onClick={() => setConfirm(true)} aria-label={`Fire ${agent.name}`} title={`Fire ${agent.name}`}>
          ✕
        </button>
      )}
    </li>
  );
}

export function StaffPanel({ onClose }: { onClose(): void }) {
  const { agents, connection, everConnected, harnesses } = useAgentStore();
  const approvals = useApprovals();
  const [hiring, setHiring] = useState(false);
  const taken = useMemo(() => new Set(agents.map((a) => a.appearance)), [agents]);

  useEffect(() => {
    if (connection === "connected") agentStore.refreshHarnesses();
  }, [connection]);

  return (
    <section className="staff" aria-label="Staff">
      <header>
        <h2>Staff</h2>
        <button type="button" className="chat-close" onClick={onClose} aria-label="Close staff">
          Close <kbd>Esc</kbd>
        </button>
      </header>
      {!everConnected ? (
        <p className="staff-note">
          Polly's backend is not connected, so there is no staff to show yet. The people in the office are a demo.
        </p>
      ) : hiring ? (
        <HireForm harnesses={harnesses} taken={taken} onDone={() => setHiring(false)} />
      ) : (
        <>
          {agents.length === 0 ? (
            <p className="staff-note">Nobody works here yet. Hire your first agent.</p>
          ) : (
            <ul className="staff-list">
              {agents.map((a) => (
                <Row key={a.id} agent={a} needs={approvals.filter((p) => p.agentId === a.id).length} />
              ))}
            </ul>
          )}
          <button type="button" className="chat-btn is-primary staff-hire-btn" onClick={() => setHiring(true)} disabled={connection !== "connected"}>
            Hire an agent
          </button>
        </>
      )}
    </section>
  );
}
