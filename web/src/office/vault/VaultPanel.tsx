// The Vault in Settings: the keys, website logins and personal details agents use without seeing
// them. Add one, change who may use it, replace its value, or remove it. A saved value never comes
// back to this page: a key shows its last four characters, a password nothing.

import { useEffect, useState } from "react";
import type { Agent } from "../hub/contract";
import { useHub } from "../hub/hubStore";
import { envName, hostList } from "./keyGuard";
import { DETAIL_FIELDS, type VaultItem, type VaultKind } from "./types";
import { useVault, vaultStore } from "./vaultStore";
import "./vault.css";

const KIND_LABEL: Record<VaultKind, string> = { key: "Keys", login: "Website logins", details: "Personal details" };
const ADD_LABEL: Record<VaultKind, string> = { key: "Key", login: "Login", details: "Details" };

export function VaultPanel({ demo }: { demo: boolean }) {
  const vault = useVault();
  const { data } = useHub();
  const [adding, setAdding] = useState<VaultKind | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => vaultStore.start(), []);
  const staff = data.agents;

  if (demo || vault.link === "demo")
    return <p className="set-help">This is the built-in demo: there is no backend here to keep a Vault. Open Polly's app to add keys and logins.</p>;

  return (
    <div className="vlt">
      <p className="set-help">
        Agents use these without seeing them. Values stay in this Mac's Keychain and never show again. A key reaches an agent's computer only as a placeholder that works for the
        hosts you name; a login is typed into its own site only.
      </p>
      <div className="vlt-add" role="group" aria-label="Add to the Vault">
        {(Object.keys(ADD_LABEL) as VaultKind[]).map((k) => (
          <button key={k} type="button" className="apps-btn" data-on={adding === k || undefined} onClick={() => setAdding(adding === k ? null : k)}>
            <PlusIcon />
            {ADD_LABEL[k]}
          </button>
        ))}
      </div>
      {adding && <ItemForm kind={adding} staff={staff} onDone={() => setAdding(null)} />}
      {!vault.loaded ? (
        <p className="set-help">Reading the Vault…</p>
      ) : vault.items.length === 0 && !adding ? (
        <div className="vlt-empty">
          <strong>Nothing here yet</strong>
          <span>When an agent needs a key, it asks you here instead of in the chat.</span>
        </div>
      ) : (
        (["key", "login", "details"] as VaultKind[]).map((kind) => {
          const items = vault.items.filter((i) => i.kind === kind);
          if (items.length === 0) return null;
          return (
            <section key={kind} className="vlt-group">
              <h4>{KIND_LABEL[kind]}</h4>
              <ul>
                {items.map((item) =>
                  editing === item.id ? (
                    <li key={item.id}>
                      <ItemForm kind={item.kind} item={item} staff={staff} onDone={() => setEditing(null)} />
                    </li>
                  ) : (
                    <Row key={item.id} item={item} staff={staff} onEdit={() => setEditing(item.id)} />
                  ),
                )}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

function who(item: VaultItem, staff: Agent[]): string {
  if (item.agents === "all") return "Every agent";
  const names = item.agents.map((id) => staff.find((a) => a.id === id)?.name).filter(Boolean);
  return names.length === 0 ? "No agent yet" : names.join(", ");
}

function Row({ item, staff, onEdit }: { item: VaultItem; staff: Agent[]; onEdit(): void }) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState("");
  const last = item.uses[item.uses.length - 1];
  const sub =
    item.kind === "key"
      ? `${item.hint ? `…${item.hint} · ` : ""}${item.hosts.join(", ")}`
      : item.kind === "login"
        ? `${item.username || "No username"} · ${item.match === "site" ? item.site : `only ${item.site}`}`
        : item.fields.map((f) => DETAIL_FIELDS.find(([k]) => k === f)?.[1] ?? f).join(", ");
  return (
    <li className="vlt-row">
      <span className="vlt-ico" data-kind={item.kind} aria-hidden>
        <KindIcon kind={item.kind} />
      </span>
      <span className="vlt-text">
        <strong className={item.kind === "key" ? "is-mono" : undefined}>{item.name}</strong>
        <span>{sub}</span>
        <span className="vlt-meta">
          {who(item, staff)}
          {last && ` · Last used by ${staff.find((a) => a.id === last.agentId)?.name ?? "an agent"}: ${last.what.toLowerCase()}`}
        </span>
        {item.kind === "key" && !item.synced && <span className="vlt-warn">Not on the computers yet: {item.syncError || "it tries again on its own"}.</span>}
        {problem && <span className="vlt-warn">{problem}</span>}
      </span>
      {asking ? (
        <span className="vlt-confirm">
          <button
            type="button"
            className="apps-btn is-danger"
            onClick={async () => {
              const why = await vaultStore.remove(item.id);
              if (why) setProblem(why);
              setAsking(false);
            }}
          >
            Remove
          </button>
          <button type="button" className="apps-btn" onClick={() => setAsking(false)}>
            Keep
          </button>
        </span>
      ) : (
        <span className="vlt-actions">
          <button type="button" className="vlt-link" onClick={onEdit}>
            Change
          </button>
          <button type="button" className="vlt-link is-deny" onClick={() => setAsking(true)}>
            Remove
          </button>
        </span>
      )}
    </li>
  );
}

/** Add an item, or change one (its value is replaced only when a new one is typed). */
function ItemForm({ kind, item, staff, onDone }: { kind: VaultKind; item?: VaultItem; staff: Agent[]; onDone(): void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [value, setValue] = useState("");
  const [hosts, setHosts] = useState(item?.hosts.join(", ") ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const [site, setSite] = useState(item?.site ?? "");
  const [whole, setWhole] = useState(item ? item.match === "site" : true);
  const [username, setUsername] = useState(item?.username ?? "");
  const [details, setDetails] = useState<Record<string, string>>({});
  const [agents, setAgents] = useState<"all" | string[]>(item?.agents ?? "all");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const save = async () => {
    setBusy(true);
    setProblem("");
    const common = { name: kind === "key" ? envName(name) : name.trim(), agents };
    const filled = Object.fromEntries(Object.entries(details).filter(([, v]) => v.trim()));
    const body =
      kind === "key"
        ? { ...common, note, hosts: hostList(hosts), ...(value ? { value } : {}) }
        : kind === "login"
          ? { ...common, site, match: whole ? ("site" as const) : ("address" as const), username, ...(value ? { value } : {}) }
          : { ...common, ...(Object.keys(filled).length || !item ? { details: filled } : {}) };
    const why = item ? await vaultStore.update(item.id, body) : await vaultStore.create({ kind, ...body });
    setBusy(false);
    if (why) setProblem(why);
    else onDone();
  };

  return (
    <form
      className="vlt-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <strong className="vlt-form-title">{item ? `Change ${item.name}` : kind === "key" ? "Add a key" : kind === "login" ? "Add a website login" : "Add personal details"}</strong>
      {kind === "key" && (
        <>
          <Field label="Name" hint="The environment variable agents use">
            <input className="is-mono" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => setName(envName(name))} placeholder="ELEVENLABS_API_KEY" autoComplete="off" spellCheck={false} />
          </Field>
          <Field label={item ? "New key" : "Key"} hint={item ? "Leave empty to keep the saved one" : undefined}>
            <input type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder={item ? `…${item.hint || "saved"}` : "Paste the key"} autoComplete="off" />
          </Field>
          <Field label="May be sent to" hint="Host names, separated by commas. It works nowhere else.">
            <input value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder="api.elevenlabs.io" autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="What it's for" hint="Optional">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Voice-overs for the launch video" />
          </Field>
        </>
      )}
      {kind === "login" && (
        <>
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="GitHub" />
          </Field>
          <Field label="Site">
            <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="github.com" autoComplete="off" spellCheck={false} />
          </Field>
          <div className="vlt-seg" role="radiogroup" aria-label="Where it may be used">
            <button type="button" role="radio" aria-checked={whole} onClick={() => setWhole(true)}>
              Whole site
            </button>
            <button type="button" role="radio" aria-checked={!whole} onClick={() => setWhole(false)}>
              Only this address
            </button>
          </div>
          <Field label="Username or email">
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
          <Field label={item ? "New password" : "Password"} hint={item ? "Leave empty to keep the saved one" : undefined}>
            <input type="password" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="new-password" />
          </Field>
        </>
      )}
      {kind === "details" && (
        <>
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Me" />
          </Field>
          {item && <p className="vlt-note">Saved details are not shown. Fill in only what you want to replace.</p>}
          <div className="vlt-grid">
            {DETAIL_FIELDS.map(([key, label]) => (
              <Field key={key} label={label}>
                <input value={details[key] ?? ""} onChange={(e) => setDetails({ ...details, [key]: e.target.value })} placeholder={item?.fields.includes(key) ? "Saved" : ""} autoComplete="off" />
              </Field>
            ))}
          </div>
        </>
      )}
      <Who agents={agents} staff={staff} onChange={setAgents} />
      {problem && (
        <p className="vlt-warn" role="alert">
          {problem}
        </p>
      )}
      <div className="vlt-form-foot">
        <button type="button" className="apps-btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="apps-btn is-go" disabled={busy}>
          {busy ? "Saving…" : item ? "Save" : "Add to the Vault"}
        </button>
      </div>
    </form>
  );
}

function Who({ agents, staff, onChange }: { agents: "all" | string[]; staff: Agent[]; onChange(next: "all" | string[]): void }) {
  const chosen = agents === "all" ? [] : agents;
  return (
    <div className="vlt-who">
      <span className="vlt-label">Who may use it</span>
      <div className="vlt-seg" role="radiogroup" aria-label="Who may use it">
        <button type="button" role="radio" aria-checked={agents === "all"} onClick={() => onChange("all")}>
          Every agent
        </button>
        <button type="button" role="radio" aria-checked={agents !== "all"} onClick={() => onChange(chosen)}>
          Chosen agents
        </button>
      </div>
      {agents !== "all" && (
        <div className="vlt-agents">
          {staff.map((a) => (
            <label key={a.id}>
              <input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => onChange(e.target.checked ? [...chosen, a.id] : chosen.filter((id) => id !== a.id))} />
              {a.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="vlt-field">
      <span className="vlt-label">{label}</span>
      {children}
      {hint && <span className="vlt-hint">{hint}</span>}
    </label>
  );
}

export function KindIcon({ kind }: { kind: VaultKind }) {
  const d =
    kind === "key"
      ? "M10 2.5a3.5 3.5 0 1 1-3.2 4.9L2.5 11.7V13.5h2v-1.5H6V10.5h1.4l.9-.9A3.5 3.5 0 0 1 10 2.5ZM11 5.5h.01"
      : kind === "login"
        ? "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Zm-6 6h12M8 2c1.7 1.7 2.5 3.7 2.5 6S9.7 12.3 8 14C6.3 12.3 5.5 10.3 5.5 8S6.3 3.7 8 2Z"
        : "M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 14c.6-2.6 2.6-4 5-4s4.4 1.4 5 4";
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}
