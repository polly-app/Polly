// The office's harness, in three parts the onboarding shows one at a time and Settings shows
// together: which harness every agent runs on, how it signs in (the harness's own account, or an
// API key from a provider it can think with), and its model and effort (Auto by default: the
// harness picks). Every change is saved at once; the backend moves every agent to it.

import { useEffect, useState } from "react";
import { agentStore, useAgentStore } from "../agents/agentStore";
import { HarnessLogo } from "../agents/HarnessLogo";
import type { ConfigChoice, HarnessAccount, HarnessSetup, HarnessSetupPatch, HarnessStatus } from "../agents/types";
import { AUTO, accountName, accountPlans } from "./harnessText";
import "./harness.css";

export { AUTO, accountName, choiceName, setupLine } from "./harnessText";

/** The harness the office runs on, from the catalog. */
export function useOfficeHarness(): { setup: HarnessSetup | null; harness: HarnessStatus | null; harnesses: HarnessStatus[] } {
  const { setup, harnesses } = useAgentStore();
  return { setup: setup ?? null, harness: harnesses.find((h) => h.id === setup?.harness) ?? null, harnesses };
}

async function save(patch: HarnessSetupPatch, onError: (text: string) => void): Promise<boolean> {
  try {
    await agentStore.saveSetup(patch);
    return true;
  } catch (e) {
    onError(e instanceof Error ? e.message : "That was not saved.");
    return false;
  }
}

function Copyable({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="hs-cmd">
      <code>{text}</code>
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
    </span>
  );
}

// --- Which harness ---------------------------------------------------------------------------

/**
 * Every harness Polly knows, the office's selected. `confirm` asks before switching (Settings,
 * where agents are already working); the onboarding switches at once.
 */
export function HarnessChoices({ confirm = false }: { confirm?: boolean }) {
  const { setup, harnesses } = useOfficeHarness();
  const { agents } = useAgentStore();
  const [asking, setAsking] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const busy = agents.filter((a) => a.state === "working").length;
  // Kiro CLI first, whichever harness is in use; then the installed ones.
  const rank = (h: HarnessStatus) => (h.id === "kiro" ? 0 : h.installed ? 1 : 2);
  const sorted = [...harnesses].sort((a, b) => rank(a) - rank(b));

  const pick = async (id: string) => {
    setSaving(id);
    setProblem("");
    if (await save({ harness: id }, setProblem)) setAsking(null);
    setSaving(null);
  };

  return (
    <div className="hs-block">
      <ul className="hs-list" role="radiogroup" aria-label="Harness">
        {sorted.map((h) => {
          const on = h.id === setup?.harness;
          const ways = [h.account ? accountName(h) : "", h.providers?.length ? "API key" : ""].filter(Boolean).join(" or ");
          return (
            <li key={h.id}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={-1}
                className="hs-row"
                data-installed={h.installed || undefined}
                disabled={saving !== null}
                onClick={() => !on && (confirm ? setAsking(h.id) : void pick(h.id))}
              >
                <span className="hs-radio" aria-hidden />
                <HarnessLogo id={h.id} name={h.name} size={28} />
                <span className="hs-row-text">
                  <b>{h.name}</b>
                  <span>{h.installed ? `Signs in with ${ways || "its own setup"}` : "Not installed on this Mac"}</span>
                </span>
                {saving === h.id ? <span className="hs-spin" aria-hidden /> : on ? <span className="hs-tag is-on">In use</span> : !h.installed ? <span className="hs-tag">Not installed</span> : null}
              </button>
              {on && !h.installed && h.install && (
                <div className="hs-install">
                  <span>Install it in a terminal, then check again in the next step:</span>
                  <Copyable text={h.install} />
                </div>
              )}
              {asking === h.id && (
                <div className="hs-confirm" role="alertdialog" aria-label={`Switch to ${h.name}`}>
                  <p>
                    Switch every agent to {h.name}? Each one starts a new session on it; chats stay on screen. Model and effort go back to Auto.
                    {busy > 0 ? ` ${busy === 1 ? "One agent is" : `${busy} agents are`} working and will switch when that work is done.` : ""}
                  </p>
                  <div>
                    <button type="button" className="hs-btn is-go" tabIndex={-1} disabled={saving !== null} onClick={() => void pick(h.id)}>
                      Switch to {h.name}
                    </button>
                    <button type="button" className="hs-btn" tabIndex={-1} onClick={() => setAsking(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {problem && <p className="hs-note is-bad">{problem}</p>}
    </div>
  );
}

// --- How it signs in -------------------------------------------------------------------------

/** The account or an API key, and what each needs. */
export function SignIn() {
  const { setup, harness } = useOfficeHarness();
  const [problem, setProblem] = useState("");
  if (!setup || !harness) return null;
  const providers = harness.providers ?? [];
  const both = !!harness.account && providers.length > 0;

  return (
    <div className="hs-block">
      {both && (
        <div className="hs-ways" role="radiogroup" aria-label="Sign in with">
          <button type="button" role="radio" aria-checked={setup.auth === "account"} tabIndex={-1} className="hs-way" onClick={() => void save({ auth: "account" }, setProblem)}>
            <span className="hs-radio" aria-hidden />
            <span>
              <b>{accountName(harness)}</b>
              <span>{accountPlans(harness) || "The account you sign in to it with"}</span>
            </span>
          </button>
          <button type="button" role="radio" aria-checked={setup.auth === "key"} tabIndex={-1} className="hs-way" onClick={() => void save({ auth: "key" }, setProblem)}>
            <span className="hs-radio" aria-hidden />
            <span>
              <b>API key</b>
              <span>{providers.map((p) => p.name).join(", ")}</span>
            </span>
          </button>
        </div>
      )}
      {setup.auth === "account" ? <AccountSignIn harness={harness} /> : <KeySignIn setup={setup} harness={harness} onError={setProblem} />}
      {problem && <p className="hs-note is-bad">{problem}</p>}
    </div>
  );
}

function AccountSignIn({ harness }: { harness: HarnessStatus }) {
  const { connection } = useAgentStore();
  const [account, setAccount] = useState<HarnessAccount | null>(null);
  const [checking, setChecking] = useState(false);
  const look = () => {
    if (connection !== "connected") return;
    setChecking(true);
    agentStore
      .loadAccount()
      .then(setAccount, () => setAccount(null))
      .finally(() => setChecking(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(look, [harness.id, connection]);

  return (
    <div className="hs-well">
      {account?.known && account.signedIn ? (
        <div className="hs-status is-good">
          <span>
            <b>Signed in{account.plan ? ` · ${account.plan} plan` : ""}</b>
            <span>{harness.name} uses this account for every agent.</span>
          </span>
          <button type="button" className="hs-btn" tabIndex={-1} onClick={look} disabled={checking}>
            {checking ? "Checking…" : "Check again"}
          </button>
        </div>
      ) : (
        <>
          <p className="hs-help">
            {account?.known ? `${harness.name} is not signed in yet. ` : ""}Sign in once in a terminal with the command below; {harness.name} keeps the sign-in, and Polly never sees it.
          </p>
          {harness.signIn && <Copyable text={harness.signIn} />}
          {account?.known && (
            <div className="hs-row-end">
              <button type="button" className="hs-btn" tabIndex={-1} onClick={look} disabled={checking}>
                {checking ? "Checking…" : "I signed in, check again"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KeySignIn({ setup, harness, onError }: { setup: HarnessSetup; harness: HarnessStatus; onError(text: string): void }) {
  const providers = harness.providers ?? [];
  const provider = providers.find((p) => p.id === setup.provider) ?? providers[0];
  const state = provider ? setup.keys[provider.id] : undefined;
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setValue("");
    setEditing(false);
  }, [provider?.id]);
  if (!provider) return null;
  const has = !!state?.hasKey;
  const fromEnv = state?.source === "env";

  const submit = async () => {
    if (!value.trim()) return;
    setSaving(true);
    if (await save({ provider: provider.id, apiKey: value.trim() }, onError)) {
      setValue("");
      setEditing(false);
    }
    setSaving(false);
  };

  return (
    <div className="hs-well">
      {providers.length > 1 && (
        <div className="hs-providers" role="radiogroup" aria-label="Provider">
          {providers.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === provider.id} tabIndex={-1} onClick={() => void save({ provider: p.id }, onError)}>
              {p.name}
              {setup.keys[p.id]?.hasKey && <span className="hs-chip-tick" aria-label="has a key" />}
            </button>
          ))}
        </div>
      )}
      {has && !editing ? (
        <div className="hs-status is-good">
          <span>
            <b>{provider.name} key {fromEnv ? "found in the environment" : "saved on this Mac"}</b>
            <span>{fromEnv ? "Polly uses the key the backend was started with." : "Kept in Polly's settings file, readable by you only. It is never shown again."}</span>
          </span>
          {!fromEnv && (
            <span className="hs-row-end">
              <button type="button" className="hs-btn" tabIndex={-1} onClick={() => setEditing(true)}>
                Replace
              </button>
              <button type="button" className="hs-btn is-quiet" tabIndex={-1} onClick={() => void save({ provider: provider.id, apiKey: "" }, onError)}>
                Remove
              </button>
            </span>
          )}
        </div>
      ) : (
        <form
          className="hs-key"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            <span>{provider.name} API key</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={value}
              placeholder={provider.prefix ? `${provider.prefix}…` : "Paste the key"}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <div className="hs-row-end">
            {provider.keysUrl && (
              <a className="hs-link" href={provider.keysUrl} target="_blank" rel="noreferrer">
                Create a {provider.name} key
              </a>
            )}
            {editing && (
              <button type="button" className="hs-btn is-quiet" tabIndex={-1} onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
            <button type="submit" className="hs-btn is-go" tabIndex={-1} disabled={saving || !value.trim()}>
              {saving ? "Saving…" : "Save key"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// --- Model and effort ------------------------------------------------------------------------

type Check = { state: "idle" | "checking" | "ok" | "failed"; problem: string };

/**
 * The model and effort every agent uses, Auto by default. The models are the harness's own:
 * reading them starts the harness once in an empty folder, which also checks that it runs and is
 * signed in. `autoCheck` reads them as soon as this shows.
 */
export function ModelEffort({ autoCheck = false, onCheck }: { autoCheck?: boolean; onCheck?(ok: boolean): void }) {
  const { setup, harness } = useOfficeHarness();
  const [check, setCheck] = useState<Check>({ state: "idle", problem: "" });
  const [problem, setProblem] = useState("");
  const [custom, setCustom] = useState("");

  const run = () => {
    setCheck({ state: "checking", problem: "" });
    agentStore.checkSetup().then(
      (c) => {
        setCheck({ state: c.ok ? "ok" : "failed", problem: c.problem });
        onCheck?.(c.ok);
      },
      (e: unknown) => {
        setCheck({ state: "failed", problem: e instanceof Error ? e.message : "The check did not finish." });
        onCheck?.(false);
      },
    );
  };
  const key = `${setup?.harness}:${setup?.auth}:${setup?.provider}:${setup?.ready}`;
  useEffect(() => {
    if (autoCheck && setup) run();
    else setCheck({ state: "idle", problem: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheck, key]);

  if (!setup || !harness) return null;
  // A harness's own "default" model is what Auto already means.
  const models = setup.models && setup.models.filter((c) => c.value !== "default");
  const listed = !models || models.some((c) => c.value === setup.model) || setup.model === AUTO;
  const name = harness.name;

  return (
    <div className="hs-block">
      <div className="hs-fields">
        <label className="hs-field">
          <span>
            <b>Model</b>
            <small>Auto lets {name} pick, the way it does on its own.</small>
          </span>
          {models === null ? (
            <button type="button" className="hs-btn" tabIndex={-1} onClick={run} disabled={check.state === "checking"}>
              {check.state === "checking" ? "Reading…" : "Read the models"}
            </button>
          ) : (
            <select
              value={listed ? setup.model : "__other"}
              onChange={(e) => {
                if (e.target.value === "__other") setCustom(setup.model === AUTO ? "" : setup.model);
                else void save({ model: e.target.value }, setProblem);
              }}
            >
              <option value={AUTO}>Auto</option>
              {groups(models).map(([group, choices]) =>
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
              {!listed && <option value="__other">{setup.model}</option>}
            </select>
          )}
        </label>
        {setup.efforts.length > 0 && (
          <label className="hs-field">
            <span>
              <b>Effort</b>
              <small>How hard agents think before they answer. Higher is slower and costs more.</small>
            </span>
            <select value={setup.effort} onChange={(e) => void save({ effort: e.target.value }, setProblem)}>
              <option value={AUTO}>Auto</option>
              {setup.efforts.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {models !== null && (
        <form
          className="hs-other"
          onSubmit={(e) => {
            e.preventDefault();
            if (custom.trim()) void save({ model: custom.trim() }, setProblem).then(() => setCustom(""));
          }}
        >
          <input value={custom} placeholder={`Or type a model ${name} knows by name`} spellCheck={false} onChange={(e) => setCustom(e.target.value)} aria-label="Model name" />
          {custom.trim() && (
            <button type="submit" className="hs-btn" tabIndex={-1}>
              Use it
            </button>
          )}
        </form>
      )}
      <CheckLine check={check} name={name} onRetry={run} />
      {problem && <p className="hs-note is-bad">{problem}</p>}
    </div>
  );
}

function CheckLine({ check, name, onRetry }: { check: Check; name: string; onRetry(): void }) {
  if (check.state === "idle") return null;
  if (check.state === "checking") {
    return (
      <p className="hs-note">
        <span className="hs-spin" aria-hidden /> Starting {name} to check it and read its models…
      </p>
    );
  }
  if (check.state === "ok") return <p className="hs-note is-good">{name} started and is ready for your agents.</p>;
  return (
    <div className="hs-note is-bad" role="alert">
      <span>{check.problem || `${name} did not start.`}</span>
      <button type="button" className="hs-btn" tabIndex={-1} onClick={onRetry}>
        Check again
      </button>
    </div>
  );
}

/** A select's choices in the harness's groups, in order; ungrouped ones under "". */
function groups(choices: readonly ConfigChoice[]): [string, ConfigChoice[]][] {
  const out: [string, ConfigChoice[]][] = [];
  for (const c of choices) {
    const last = out[out.length - 1];
    if (last && last[0] === c.group) last[1].push(c);
    else out.push([c.group, [c]]);
  }
  return out;
}
