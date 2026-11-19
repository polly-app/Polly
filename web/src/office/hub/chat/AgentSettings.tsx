// An agent's harness and its settings, from the chat header: which harness runs it (Claude Code,
// Codex, Kiro...), the folder it works in (its own, or one the user chose) and the settings that
// harness offers over ACP (model, reasoning level, mode).
// The settings are the harness's own, read from the agent's session, so nothing here lists models.
// The button shows the current choice; the panel changes it. Choices are kept and put back
// whenever the agent starts a new session.

import { useEffect, useRef, useState } from "react";
import { agentStore, useAgentStore } from "../../agents/agentStore";
import { FolderField } from "../../agents/FolderField";
import { folderName } from "../../agents/folders";
import { HarnessLogo } from "../../agents/HarnessLogo";
import type { ConfigOption } from "../../agents/types";
import { appsUi } from "../../apps/appsUi";
import { hubUi } from "../hubUi";

/** Settings in this order; the rest after, in the harness's order. */
const ORDER = ["model", "thought_level", "mode", "model_config"];
const LABEL: Record<string, string> = { model: "Model", thought_level: "Reasoning", mode: "Mode" };

function sorted(options: readonly ConfigOption[]): ConfigOption[] {
  const rank = (o: ConfigOption) => {
    const i = ORDER.indexOf(o.category);
    return i < 0 ? ORDER.length : i;
  };
  return [...options].sort((a, b) => rank(a) - rank(b));
}

type Load = { state: "idle" | "loading" | "ready" | "failed"; error: string };

type Props = {
  agentId: string;
  name: string;
  harness: string;
  busy: boolean;
  /** The folder the user chose, or "" for the agent's own. */
  folder?: string;
  /** The folder it works in now. */
  workFolder?: string;
};

export function AgentSettings({ agentId, name, harness, busy, folder = "", workFolder = "" }: Props) {
  const store = useAgentStore();
  const live = store.connection === "connected";
  const options = store.options[agentId];
  const harnesses = store.harnesses;
  const harnessName = harnesses.find((h) => h.id === harness)?.name ?? harness;

  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ state: "idle", error: "" });
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // A click anywhere else closes the panel.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  useEffect(() => {
    setOpen(false);
    setLoad({ state: "idle", error: "" });
    setSwitchTo(null);
    setProblem("");
  }, [agentId]);

  const read = () => {
    setLoad({ state: "loading", error: "" });
    agentStore.loadOptions(agentId).then(
      () => setLoad({ state: "ready", error: "" }),
      (e: unknown) => setLoad({ state: "failed", error: e instanceof Error ? e.message : "Could not read the settings." }),
    );
  };
  // Read once the panel opens, if they are not known yet (the session starts for this).
  useEffect(() => {
    if (open && live && !options && load.state === "idle") read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, live, options, load.state]);
  // What the button says: the last settings seen, without starting the harness for them.
  useEffect(() => {
    if (live && !options) agentStore.loadOptions(agentId, false).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, live, harness]);
  // The harness changed: its settings are new.
  useEffect(() => setLoad({ state: "idle", error: "" }), [harness]);

  const change = async (option: ConfigOption, value: string | boolean) => {
    setSaving(option.id);
    setProblem("");
    try {
      await agentStore.setOption(agentId, option.id, value);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That did not change.");
    } finally {
      setSaving(null);
    }
  };
  const moveTo = async (id: string) => {
    setSaving("harness");
    setProblem("");
    try {
      await agentStore.update(agentId, { harness: id });
      setSwitchTo(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The harness did not change.");
    } finally {
      setSaving(null);
    }
  };

  const others = harnesses.filter((h) => !h.installed && h.id !== harness).length;

  return (
    <div className="ac-set" ref={box}>
      <button type="button" className="ac-set-btn" tabIndex={-1} aria-expanded={open} aria-label={`${name}'s setup`} title="Setup: harness, folder, model and reasoning" onClick={() => setOpen((o) => !o)}>
        {/* The agent's face says who it is; how it runs (harness, model) lives in this panel. */}
        <svg className="ac-set-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" />
          <circle cx="10" cy="4.5" r="1.5" />
          <circle cx="6" cy="11.5" r="1.5" />
        </svg>
        {folder ? (
          <span className="ac-set-fold">
            <span className="ac-set-btn-m">{folderName(folder)}</span>
          </span>
        ) : (
          <span className="ac-set-btn-m">Setup</span>
        )}
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden style={{ rotate: open ? "180deg" : undefined }}>
          <path d="M4.5 6.5 8 10l3.5-3.5" />
        </svg>
      </button>

      {open && (
        <div className="ac-set-panel" role="dialog" aria-label={`${name}'s setup`}>
          <header className="ac-set-head">
            <HarnessMark id={harness} name={harnessName} large />
            <div>
              <b>{name}'s setup</b>
              <span>
                Runs on {harnessName}
                {folder ? ` in ${folderName(folder)}` : ""}
              </span>
            </div>
          </header>

          {!live ? (
            <p className="ac-set-note">Connect Polly's backend to choose a harness, folder and model. This is the built-in demo.</p>
          ) : (
            <>
              <section>
                <h5>Harness</h5>
                <ul className="ac-set-group">
                  {harnesses
                    .filter((h) => h.installed || h.id === harness)
                    .map((h) => (
                      <li key={h.id}>
                        <button
                          type="button"
                          className="ac-set-row"
                          tabIndex={-1}
                          aria-pressed={h.id === harness}
                          disabled={!h.installed || saving !== null}
                          onClick={() => h.id !== harness && setSwitchTo(h.id)}
                          title={h.installed ? undefined : `Install ${h.name} to use it`}
                        >
                          <span className="ac-set-radio" aria-hidden />
                          <HarnessMark id={h.id} name={h.name} />
                          <span className="ac-set-hname">{h.name}</span>
                          {!h.installed && <span className="ac-set-tag">Not installed</span>}
                          {h.id === harness && <span className="ac-set-tag is-on">In use</span>}
                        </button>
                      </li>
                    ))}
                  {others > 0 && (
                    <li>
                      <button
                        type="button"
                        className="ac-set-row is-more"
                        tabIndex={-1}
                        onClick={() => {
                          setOpen(false);
                          hubUi.setTab("settings");
                          appsUi.openPanel("harnesses");
                        }}
                      >
                        {others} more {others === 1 ? "is" : "are"} not installed on this Mac
                        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                          <path d="M6 3.5 10.5 8 6 12.5" />
                        </svg>
                      </button>
                    </li>
                  )}
                </ul>
                {switchTo && (
                  <div className="ac-set-confirm">
                    <p>
                      Switch {name} to {harnesses.find((h) => h.id === switchTo)?.name}? {name} starts a new session there and forgets the current one; this chat
                      stays on screen.
                      {busy ? ` Stop ${name}'s current work first.` : ""}
                    </p>
                    <div>
                      <button type="button" className="ac-set-go" tabIndex={-1} disabled={busy || saving !== null} onClick={() => void moveTo(switchTo)}>
                        {saving === "harness" ? "Switching…" : "Switch"}
                      </button>
                      <button type="button" className="ac-set-keep" tabIndex={-1} onClick={() => setSwitchTo(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section>
                <h5>Folder</h5>
                <div className="ac-set-group is-folder">
                  <FolderField
                    value={folder}
                    ownLabel="Its own folder"
                    ownHint={`Kept by Polly for ${name}`}
                    recent={store.folders?.recentFolders}
                    revealPath={workFolder}
                    prompt={`Choose the folder ${name} works in.`}
                    disabled={busy}
                    disabledNote={`Stop ${name}'s current work to change the folder.`}
                    onChange={(next) => agentStore.update(agentId, { folder: next })}
                  />
                </div>
                {!busy && <p className="ac-set-foot">A new folder starts a new session there. This chat stays.</p>}
              </section>

              <section>
                <h5>Session</h5>
                {load.state === "loading" || (!options && load.state === "idle") ? (
                  <div className="ac-set-group">
                    <p className="ac-set-note">
                      <span className="ac-spin" aria-hidden /> Starting {harnessName} to read its models…
                    </p>
                  </div>
                ) : load.state === "failed" && !options ? (
                  <div className="ac-set-group">
                    <div className="ac-set-note is-bad">
                      {load.error}
                      <button type="button" className="ac-set-retry" tabIndex={-1} onClick={read}>
                        Try again
                      </button>
                    </div>
                  </div>
                ) : options && options.length === 0 ? (
                  <div className="ac-set-group">
                    <p className="ac-set-note">{harnessName} offers no settings to Polly. It uses its own defaults; change those in {harnessName} itself.</p>
                  </div>
                ) : (
                  <div className="ac-set-group">
                    {sorted(options ?? []).map((o) => (
                      <label key={o.id} className="ac-set-row is-field" data-kind={o.kind}>
                        <span className="ac-set-label">
                          <b>
                            {LABEL[o.category] ?? o.name}
                            {saving === o.id && <span className="ac-spin" aria-hidden />}
                          </b>
                          {o.description && <small>{o.description}</small>}
                        </span>
                        {o.kind === "boolean" ? (
                          <input type="checkbox" checked={o.value === true} disabled={saving !== null} onChange={(e) => void change(o, e.target.checked)} />
                        ) : (
                          <select value={String(o.value)} disabled={saving !== null} onChange={(e) => void change(o, e.target.value)}>
                            {groups(o).map(([group, choices]) =>
                              group ? (
                                <optgroup key={group} label={group}>
                                  {choices.map((c) => (
                                    <option key={c.value} value={c.value}>
                                      {c.name}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : (
                                choices.map((c) => (
                                  <option key={c.value} value={c.value}>
                                    {c.name}
                                  </option>
                                ))
                              ),
                            )}
                          </select>
                        )}
                      </label>
                    ))}
                  </div>
                )}
              </section>
              {problem && <p className="ac-set-note is-bad">{problem}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** A harness's logo, at the size of a row (or the panel's header). */
export function HarnessMark({ id, name, large = false }: { id: string; name: string; large?: boolean }) {
  return <HarnessLogo id={id} name={name} size={large ? 32 : 18} />;
}

/** A select's choices in the harness's groups, in order; ungrouped ones under "". */
function groups(o: ConfigOption): [string, ConfigOption["choices"]][] {
  const out: [string, ConfigOption["choices"]][] = [];
  for (const c of o.choices) {
    const last = out[out.length - 1];
    if (last && last[0] === c.group) last[1].push(c);
    else out.push([c.group, [c]]);
  }
  return out;
}
