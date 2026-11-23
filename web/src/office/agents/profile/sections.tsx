// The profile page's sections. Overview, Instructions and Computer edit the page's draft (saved by
// the save bar); Apps save at once, like the Access screen they mirror.

import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../../apps/appIcons";
import "../../apps/apps.css";
import { appsUi } from "../../apps/appsUi";
import type { VaultItem } from "../../vault/types";
import { useVault, vaultStore } from "../../vault/vaultStore";
import type { Grant, Level } from "../../apps/types";
import { INSTALLED_AVATARS } from "../../characters/catalog";
import type { Agent, Helper } from "../../hub/contract";
import { Face } from "../../hub/Face";
import { hubStore, useHub } from "../../hub/hubStore";
import { hubUi } from "../../hub/hubUi";
import type { Template } from "../../marketplace/types";
import { useApps, useHarnesses } from "../../marketplace/useMarket";
import { Banner } from "../banner/Banner";
import { COLORS, PATTERN_LABEL, PATTERNS, TONES } from "../banner/pattern";
import { type Draft, differs, type Part, takeTemplate } from "./draft";
import { ListEditor } from "./ListEditor";

type DraftProps = { agent: Agent; draft: Draft; setDraft(d: Draft): void; template?: Template };

/** "Use Polly's version", shown on a part that differs from the template's. */
function TakeBack({ draft, setDraft, template, part }: { draft: Draft; setDraft(d: Draft): void; template?: Template; part: Part }) {
  if (!template || !differs(draft, template, part)) return null;
  return (
    <button type="button" className="pr-takeback" tabIndex={-1} onClick={() => setDraft(takeTemplate(draft, template, part))} title="Put back the text Polly set up">
      Use Polly's version
    </button>
  );
}

function Field({ label, hint, children, aside }: { label: string; hint?: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="pr-field">
      <header>
        <div>
          <h4>{label}</h4>
          {hint && <p>{hint}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

// --- Overview ------------------------------------------------------------------------------------

export function Overview({ agent, draft, setDraft, template, counts }: DraftProps & { counts: { apps: number; schedules: number; memory: number } }) {
  const { data } = useHub();
  const harnesses = useHarnesses();
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState("");
  const harness = harnesses.find((h) => h.id === agent.harness)?.name ?? agent.harness;
  const looks = useMemo(() => {
    const female = draft.appearance.includes("Female");
    return [...INSTALLED_AVATARS.filter((a) => a.id.includes("Female") === female), ...INSTALLED_AVATARS.filter((a) => a.id.includes("Female") !== female)].map((a) => a.id);
  }, [draft.appearance]);
  const update = template && (agent.templateVersion ?? 0) < template.version;
  const chief = agent.role === "chief";
  const teammates = data.agents.filter((a) => a.id !== agent.id && a.role !== "chief").length;

  const letGo = async () => {
    setProblem("");
    try {
      await hubStore.request("DELETE", `/agents/${agent.id}`);
      hubUi.closeProfile();
      hubUi.setTab("people");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : `${agent.name} could not be let go.`);
    }
  };

  return (
    <div className="pr-stack">
      {update && (
        <div className="pr-banner-note">
          <b>Polly updated the {template.title}.</b> Parts you never changed take the new version when you save; your own changes stay. Look through Instructions to compare.
        </div>
      )}
      <div className="pr-facts">
        <Fact label="Works in" value={template?.where.replace("Works in the ", "") ?? (agent.desk.level >= 27 ? "The top floor" : `The HQ, level ${agent.desk.level}`)} />
        <Fact label="Runs on" value={harness || "Not set"} action={() => hubUi.setProfileSection("setup")} />
        <Fact label="Apps" value={`${counts.apps}`} action={() => hubUi.setProfileSection("apps")} />
        <Fact label="Schedules" value={`${counts.schedules}`} action={() => hubUi.setProfileSection("schedules")} />
        <Fact label="Memory" value={`${counts.memory} entries`} action={() => hubUi.setProfileSection("memory")} />
        <Fact label="Colleagues" value={`${teammates}`} />
      </div>

      <Field label="Name and title">
        <div className="pr-two">
          <input className="pr-input" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Name" />
          <input className="pr-input" value={draft.title} maxLength={60} placeholder="What it is, like QA Engineer" onChange={(e) => setDraft({ ...draft, title: e.target.value })} aria-label="Title" />
        </div>
      </Field>
      <Field label="What it does" hint="One or two sentences, shown on its card and at the top of its chat." aside={<TakeBack draft={draft} setDraft={setDraft} template={template} part="summary" />}>
        <textarea className="pr-input" rows={2} value={draft.profile.summary} onChange={(e) => setDraft({ ...draft, profile: { ...draft.profile, summary: e.target.value } })} />
      </Field>

      <Field label="Look" hint="Its character in the office, its colour and the pattern on its banner.">
        <div className="pr-looks" role="radiogroup" aria-label="Character">
          {looks.map((id) => (
            <button key={id} type="button" role="radio" className="pr-look" aria-checked={draft.appearance === id} tabIndex={-1} onClick={() => setDraft({ ...draft, appearance: id })}>
              <Face avatar={id} size="lg" />
            </button>
          ))}
        </div>
        <div className="pr-colors">
          <div className="pr-swatches" role="radiogroup" aria-label="Colour">
            {COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={draft.banner.color === c} aria-label={c} tabIndex={-1} style={{ background: TONES[c][1] }} onClick={() => setDraft({ ...draft, banner: { ...draft.banner, color: c } })} />
            ))}
          </div>
          <div className="pr-patterns" role="radiogroup" aria-label="Pattern">
            {PATTERNS.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={draft.banner.pattern === p} tabIndex={-1} onClick={() => setDraft({ ...draft, banner: { ...draft.banner, pattern: p } })}>
                <Banner banner={{ color: draft.banner.color, pattern: p }} seed={agent.id} cell={3} animate={false} />
                <span>{PATTERN_LABEL[p]}</span>
              </button>
            ))}
          </div>
        </div>
      </Field>

      {template && (
        <Field label="From the Marketplace" hint={`Set up by Polly as the ${template.title}, version ${agent.templateVersion ?? template.version}. Every part is yours to change.`}>
          <span />
        </Field>
      )}

      {!chief && (
        <section className="pr-danger">
          <div>
            <h4>Let {agent.name} go</h4>
            <p>Removes {agent.name} from the office with their chat, memory, schedules and app access. This cannot be undone.</p>
          </div>
          {removing ? (
            <span className="pr-confirm">
              <button type="button" className="pr-btn is-bad" tabIndex={-1} onClick={() => void letGo()}>
                Let {agent.name} go
              </button>
              <button type="button" className="pr-btn" tabIndex={-1} onClick={() => setRemoving(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" className="pr-btn" tabIndex={-1} onClick={() => setRemoving(true)}>
              Let go…
            </button>
          )}
          {problem && <p className="pr-problem">{problem}</p>}
        </section>
      )}
    </div>
  );
}

function Fact({ label, value, action }: { label: string; value: string; action?: () => void }) {
  const body = (
    <>
      <span>{label}</span>
      <b>{value}</b>
    </>
  );
  return action ? (
    <button type="button" className="pr-fact" tabIndex={-1} onClick={action}>
      {body}
    </button>
  ) : (
    <div className="pr-fact">{body}</div>
  );
}

// --- Instructions --------------------------------------------------------------------------------

export function Instructions({ agent, draft, setDraft, template }: DraftProps) {
  const { data } = useHub();
  const p = draft.profile;
  const setProfile = (patch: Partial<Draft["profile"]>) => setDraft({ ...draft, profile: { ...p, ...patch } });
  // Who it can ask: colleagues' titles and names, then the usual roles.
  const people = useMemo(() => {
    const out = new Set<string>();
    for (const a of data.agents) if (a.id !== agent.id) out.add(a.title || a.name);
    out.add("Chief of Staff");
    return [...out];
  }, [data.agents, agent.id]);
  const setHelper = (i: number, h: Helper) => setProfile({ helpers: p.helpers.map((x, k) => (k === i ? h : x)) });
  const take = (part: Part) => <TakeBack draft={draft} setDraft={setDraft} template={template} part={part} />;

  return (
    <div className="pr-stack">
      <p className="pr-lede">This is what {agent.name} reads at the start of every session. Changes apply from {agent.name}'s next session.</p>
      <Field label="How it works" hint="The steps it follows, in order." aside={take("howItWorks")}>
        <ListEditor items={p.howItWorks} onChange={(howItWorks) => setProfile({ howItWorks })} numbered placeholder="A step" addLabel="Add a step" />
      </Field>
      <div className="pr-two is-top">
        <Field label="Always" aside={take("always")}>
          <ListEditor items={p.always} onChange={(always) => setProfile({ always })} placeholder="Something it always does" addLabel="Add" tone="good" />
        </Field>
        <Field label="Never" aside={take("never")}>
          <ListEditor items={p.never} onChange={(never) => setProfile({ never })} placeholder="Something it never does" addLabel="Add" tone="bad" />
        </Field>
      </div>
      <Field label="Who it asks for help" hint="Colleagues in the office, by title or name, and what for." aside={take("helpers")}>
        <datalist id={`pr-people-${agent.id}`}>
          {people.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <ul className="pr-helpers">
          {p.helpers.map((h, i) => (
            <li key={i}>
              <input className="pr-input" list={`pr-people-${agent.id}`} value={h.who} placeholder="Who" onChange={(e) => setHelper(i, { ...h, who: e.target.value })} />
              <input className="pr-input" value={h.when} placeholder="For what" onChange={(e) => setHelper(i, { ...h, when: e.target.value })} />
              <button type="button" className="pr-icon-btn" tabIndex={-1} onClick={() => setProfile({ helpers: p.helpers.filter((_, k) => k !== i) })} aria-label="Remove">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="pr-add" tabIndex={-1} onClick={() => setProfile({ helpers: [...p.helpers, { who: "", when: "" }] })}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
          Add someone
        </button>
      </Field>
      <Field label="When it asks you" aside={take("askUser")}>
        <textarea className="pr-input" rows={2} value={p.askUser} placeholder="Before anything that ships, sends or spends." onChange={(e) => setProfile({ askUser: e.target.value })} />
      </Field>
      <Field label="Chat starters" hint="Shown on the cards of a new chat." aside={take("starters")}>
        <ListEditor items={draft.starters} onChange={(starters) => setDraft({ ...draft, starters: starters.slice(0, 6) })} placeholder="Something to ask it" addLabel="Add a starter" />
      </Field>
      <Field label="Anything else" hint="Free-form instructions, added after the parts above.">
        <textarea className="pr-input is-mono" rows={6} value={draft.instructions} onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} />
      </Field>
    </div>
  );
}

// --- Apps ------------------------------------------------------------------------------------------

const LEVELS: { id: Level | "off"; label: string }[] = [
  { id: "off", label: "Off" },
  { id: "read", label: "Read" },
  { id: "write", label: "Read and write" },
];

export function AppsSection({ agent, template, onCount }: { agent: Agent; template?: Template; onCount(n: number): void }) {
  const { status } = useHub();
  const apps = useApps();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [adding, setAdding] = useState("");
  const [problem, setProblem] = useState("");
  const load = () =>
    hubStore.request<{ grants: Grant[] }>("GET", "/grants").then(
      (g) => {
        const mine = g.grants.filter((x) => x.subject.kind === "agent" && x.subject.id === agent.id);
        setGrants(mine);
        onCount(mine.length);
      },
      () => undefined,
    );
  useEffect(() => {
    if (status.source !== "connecting") void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id, status.source]);

  const why = (slug: string) => template?.apps.find((a) => a.app === slug)?.why;
  const rows = [...new Set([...grants.map((g) => g.app), ...(template?.apps.map((a) => a.app) ?? [])])];
  const others = Object.values(apps)
    .filter((a) => !rows.includes(a.slug))
    .sort((a, b) => a.name.localeCompare(b.name));

  const setLevel = async (slug: string, level: Level | "off") => {
    setProblem("");
    try {
      const grant = grants.find((g) => g.app === slug);
      if (level === "off") {
        if (grant) await hubStore.request("DELETE", `/grants/${grant.id}`);
      } else {
        await hubStore.request("POST", "/grants", { subject: { kind: "agent", id: agent.id }, app: slug, level, scope: "always" });
      }
      await load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That did not change.");
    }
  };
  const connect = async (slug: string) => {
    setProblem("");
    try {
      await hubStore.request("POST", `/apps/${slug}/link`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not start the sign-in.");
    }
  };

  return (
    <div className="pr-stack">
      <p className="pr-lede">
        What {agent.name} may do in your apps. Sending, posting, deleting, paying and booking always ask you first, whatever the level. Changes apply at once.
      </p>
      <ul className="pr-apps">
        {rows.map((slug) => {
          const app = apps[slug];
          const grant = grants.find((g) => g.app === slug);
          const linked = app?.state === "linked";
          return (
            <li key={slug} data-off={!grant || undefined}>
              <AppIcon slug={slug} name={app?.name ?? slug} size="sm" />
              <span className="pr-app-text">
                <b>{app?.name ?? slug}</b>
                <small>{why(slug) ? `To ${why(slug)}` : grant ? "Added by you" : ""}</small>
              </span>
              {linked ? (
                <span className="pr-pill is-good">Connected{app?.account ? ` · ${app.account}` : ""}</span>
              ) : status.source === "backend" ? (
                <button type="button" className="pr-btn is-small" tabIndex={-1} onClick={() => void connect(slug)}>
                  Connect
                </button>
              ) : (
                <span className="pr-pill">Not connected</span>
              )}
              <div className="pr-levels" role="radiogroup" aria-label={`${app?.name ?? slug} access`}>
                {LEVELS.map((l) => (
                  <button key={l.id} type="button" role="radio" tabIndex={-1} aria-checked={(grant?.level ?? "off") === l.id} onClick={() => void setLevel(slug, l.id)}>
                    {l.label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="pr-add-app">
        <select className="pr-input" value={adding} onChange={(e) => setAdding(e.target.value)}>
          <option value="">Add another app…</option>
          {others.map((a) => (
            <option key={a.slug} value={a.slug}>
              {a.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="pr-btn"
          tabIndex={-1}
          disabled={!adding}
          onClick={() => {
            void setLevel(adding, "read");
            setAdding("");
          }}
        >
          Add with read access
        </button>
      </div>
      {problem && <p className="pr-problem">{problem}</p>}
    </div>
  );
}

// --- Computer --------------------------------------------------------------------------------------

export function ComputerSection({ agent, draft, setDraft }: DraftProps) {
  const a = draft.access;
  return (
    <div className="pr-stack">
      <section className="pr-option">
        <div>
          <h4>Its own computer</h4>
          <p>A private computer in the cloud with a browser, where {agent.name} works and you can watch, take over and hand back.</p>
        </div>
        <label className="pr-switch">
          <input type="checkbox" checked={a.cloud} onChange={(e) => setDraft({ ...draft, access: { ...a, cloud: e.target.checked } })} />
          <span aria-hidden />
        </label>
      </section>
      {a.cloud && <VaultAccess agent={agent} />}
    </div>
  );
}

/** Which Vault items this agent may use. Changes save at once (they are the Vault's, not the
 * profile draft's). */
function VaultAccess({ agent }: { agent: Agent }) {
  const vault = useVault();
  const [problem, setProblem] = useState("");
  useEffect(() => vaultStore.start(), []);
  if (vault.link !== "backend") return null;
  const may = (item: VaultItem) => item.agents === "all" || item.agents.includes(agent.id);
  const toggle = async (item: VaultItem, on: boolean) => {
    const others = item.agents === "all" ? hubStore.get().data.agents.map((x) => x.id) : item.agents;
    const next = on ? [...new Set([...others, agent.id])] : others.filter((id) => id !== agent.id);
    setProblem(await vaultStore.update(item.id, { agents: next }));
  };
  return (
    <section className="pr-option pr-vault">
      <div>
        <h4>From the Vault</h4>
        <p>
          Keys, logins and details {agent.name} may use on its computer without seeing them.{" "}
          <button
            type="button"
            className="pr-link"
            onClick={() => {
              hubUi.setTab("settings");
              appsUi.openPanel("vault");
            }}
          >
            Open the Vault
          </button>
        </p>
        {vault.items.length === 0 ? (
          <p className="pr-quiet">The Vault is empty. When {agent.name} needs a key, it asks you for one.</p>
        ) : (
          <ul className="pr-vault-list">
            {vault.items.map((item) => (
              <li key={item.id}>
                <span className={item.kind === "key" ? "is-mono" : undefined}>{item.name}</span>
                <em>{item.kind === "key" ? "Key" : item.kind === "login" ? item.site : "Details"}</em>
                <label className="pr-switch is-small">
                  <input type="checkbox" checked={may(item)} onChange={(e) => void toggle(item, e.target.checked)} aria-label={`${agent.name} may use ${item.name}`} />
                  <span aria-hidden />
                </label>
              </li>
            ))}
          </ul>
        )}
        {problem && <p className="pr-problem">{problem}</p>}
      </div>
    </section>
  );
}

// --- Setup -----------------------------------------------------------------------------------------

export function SetupSection({ agent }: { agent: Agent }) {
  const harnesses = useHarnesses();
  const harness = harnesses.find((h) => h.id === agent.harness);
  const folder = agent.folder || agent.workFolder || "";
  return (
    <div className="pr-stack">
      <div className="pr-facts">
        <Fact label="Harness" value={harness?.name ?? (agent.harness || "Not set")} />
        <Fact label="Folder" value={agent.folder ? (folder.split("/").pop() ?? folder) : "Its own folder"} />
        <Fact label="Installed" value={harness ? (harness.installed ? "Yes" : "No") : "—"} />
      </div>
      <p className="pr-lede">Every agent runs on the office's harness, model and effort, changed in Settings, Agent harness. {agent.name}'s folder and mode are changed from Setup in the chat.</p>
      <div>
        <button type="button" className="pr-btn" tabIndex={-1} onClick={() => hubUi.closeProfile()}>
          Back to the chat
        </button>
      </div>
    </div>
  );
}
