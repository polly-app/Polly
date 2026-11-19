// Settings, laid out as a connections page: search and filters, a card per connection grouped by
// what it is for (the apps agents work in, the services Polly runs on), and a side panel for one
// of them with its state, what agents can do there, and its setup. Sharing the office and the
// keys follow. Keys never come back to this page: the backend keeps them.

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { peopleWithAccess } from "../apps/accessRows";
import { AppIcon } from "../apps/appIcons";
import { appsStore, useApps } from "../apps/appsStore";
import { agentStore, useAgentStore, useFolders } from "../agents/agentStore";
import { FolderField } from "../agents/FolderField";
import { HarnessLogo } from "../agents/HarnessLogo";
import { appsUi, useAccessOpen, useOpenPanel } from "../apps/appsUi";
import { appLine, keyLine, STATE_LABEL } from "../apps/askText";
import { AccessLayer, AppActions, KeyField } from "../apps/ConnectedApps";
import type { App } from "../apps/types";
import { computerStore, useComputers } from "../computers/computerStore";
import { DaytonaKeyField } from "../computers/DaytonaKeyField";
import type { DaytonaKeyStatus } from "../computers/types";
import { TogetherSection } from "../multiplayer/InvitePane";
import { ABILITY_LABEL, APP_INFO, APP_NAMES, type Ability, type ServiceId, SERVICES } from "../settings/connections";
import { useVoiceSettings, VoiceForm, voiceStatus } from "../settings/VoiceForm";
import { useHub } from "./hubStore";
import "../apps/apps.css";
import "../settings/settings.css";

type Filter = "all" | "connected" | "apps" | "services";
type Tone = "good" | "warn" | "muted";
type Status = { word: string; tone: Tone; ready: boolean };

const KEYS: [string[], string][] = [
  [["Tab"], "Open and close the tablet"],
  [["Esc"], "Close"],
  [["1", "to", "6"], "Switch tabs"],
  [["⌥", "1", "to", "6"], "Switch tabs while typing"],
  [["T"], "Talk"],
  [["G"], "Go to who needs you next"],
  [["M"], "Map"],
];

function Icon({ d, fill = false }: { d: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden className={fill ? "set-ico-fill" : "set-ico"}>
      <path d={d} />
    </svg>
  );
}
const ICON = {
  read: "M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 100-4 2 2 0 000 4z",
  write: "M10.5 2.5l3 3L6 13H3v-3z",
  ask: "M5.5 8V3.8a1 1 0 012 0V7.5M7.5 7V2.8a1 1 0 012 0V7M9.5 7.3V3.8a1 1 0 012 0v5.4c0 2.7-1.8 4.8-4.4 4.8-1.6 0-2.7-.7-3.6-2L2 9.2a1 1 0 011.6-1.2l1.9 1.8",
  check: "M3.5 8.5l3 3 6-7",
  arrow: "M5 11l6-6M6 5h5v5",
  lock: "M4.5 7V5.5a3.5 3.5 0 017 0V7M3.5 7h9v6.5h-9z",
  search: "M7 12A5 5 0 107 2a5 5 0 000 10zM10.6 10.6L14 14",
};

/** A letter tile for a service whose mark is not in `public/logos/` yet; the real mark when it is. */
function ServiceLogo({ id, provider, size = "md" }: { id: string; provider: string; size?: "md" | "lg" }) {
  return <AppIcon slug={id} name={provider} size={size} />;
}

function Pill({ status }: { status: Status }) {
  return (
    <span className="set-pill" data-tone={status.tone}>
      {status.ready && <Icon d={ICON.check} />}
      {status.word}
    </span>
  );
}

/** One card: the mark, the name and who it signs in with, the one thing to click, a line on what it is for, and how careful it is. */
function Card({
  logo,
  name,
  sub,
  blurb,
  foot,
  action,
  onOpen,
}: {
  logo: ReactNode;
  name: string;
  sub: string;
  blurb: string;
  foot: ReactNode;
  action: ReactNode;
  onOpen(): void;
}) {
  return (
    <li className="set-card">
      <button type="button" className="set-card-hit" tabIndex={-1} onClick={onOpen} aria-label={`${name}: details`} />
      <div className="set-card-top">
        {logo}
        <span className="set-card-name">
          <b>{name}</b>
          <span>{sub}</span>
        </span>
        <span className="set-card-action">{action}</span>
      </div>
      <p className="set-card-blurb">{blurb}</p>
      <div className="set-card-foot">
        {foot}
        <span className="set-card-more" aria-hidden>
          <Icon d={ICON.arrow} />
        </span>
      </div>
    </li>
  );
}

function Abilities({ can }: { can: readonly Ability[] }) {
  return (
    <ul className="set-can">
      {can.map((a) => (
        <li key={a.text} data-kind={a.kind}>
          <span className="set-can-ico">
            <Icon d={ICON[a.kind]} />
          </span>
          <span className="set-can-text">{a.text}</span>
          <span className="set-can-tag">{ABILITY_LABEL[a.kind]}</span>
        </li>
      ))}
    </ul>
  );
}

function Panel({ title, trailing, children }: { title: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-panel">
      <header>
        <h4>{title}</h4>
        {trailing}
      </header>
      {children}
    </section>
  );
}

export function SettingsTab() {
  const { status, data } = useHub();
  const apps = useApps();
  const { link, online } = useComputers();
  const accessOpen = useAccessOpen();
  const open = useOpenPanel();
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const demo = status.source === "fake";
  const voice = useVoiceSettings();
  const agentsLive = useAgentStore();
  const harnesses = agentsLive.harnesses;
  const installed = harnesses.filter((h) => h.installed).length;

  // The panel belongs to this page: it goes when the page does.
  useEffect(() => () => appsUi.closePanel(), []);

  // The computers key: read here too, for its card.
  const computersDemo = demo || link === "demo";
  const [daytona, setDaytona] = useState<DaytonaKeyStatus | null>(null);
  useEffect(() => computerStore.start(), []);
  useEffect(() => {
    if (computersDemo || link !== "backend") return;
    computerStore.api()?.keyStatus().then(setDaytona, () => setDaytona(null));
  }, [computersDemo, link, online, open]);

  // --- Apps --------------------------------------------------------------------------------
  const appsOffline = demo || apps.status === "offline";
  const appsLoading = !appsOffline && (apps.status === "idle" || apps.status === "loading");
  const canLink = !appsOffline && !!apps.settings?.hasKey;
  const list: App[] = useMemo(
    () =>
      apps.apps.length > 0
        ? apps.apps
        : APP_NAMES.map(([slug, name]) => ({ slug, name, state: "not_linked" as const, account: null, error: null, linkUrl: null, opened: false })),
    [apps.apps],
  );
  const appStatus = (app: App): Status => {
    if (appsOffline) return { word: demo ? "Demo" : "Offline", tone: "muted", ready: false };
    if (app.state === "linked") return { word: "Connected", tone: "good", ready: true };
    if (app.state === "linking") return { word: "Waiting", tone: "muted", ready: false };
    if (app.state === "error") return { word: "Needs attention", tone: "warn", ready: false };
    return { word: STATE_LABEL.not_linked, tone: "muted", ready: false };
  };

  // --- Services ----------------------------------------------------------------------------
  const serviceStatus = (id: ServiceId): Status => {
    if (id === "harnesses") {
      if (agentsLive.connection !== "connected") return { word: demo ? "Demo" : "Offline", tone: "muted", ready: false };
      return installed ? { word: `${installed} installed`, tone: "good", ready: true } : { word: "None installed", tone: "warn", ready: false };
    }
    if (id === "voice") {
      if (demo) return { word: "Demo", tone: "muted", ready: false };
      const v = voiceStatus(voice.voice);
      return { word: voice.failed ? "Unavailable" : v.word, tone: v.ready ? "good" : voice.voice ? "warn" : "muted", ready: v.ready };
    }
    if (id === "computers") {
      if (computersDemo) return { word: "Demo", tone: "muted", ready: false };
      if (!daytona) return { word: "Checking", tone: "muted", ready: false };
      if (daytona.source === "fake") return { word: "Stand-in", tone: "good", ready: true };
      return daytona.hasKey ? { word: "Ready", tone: "good", ready: true } : { word: "Needs a key", tone: "warn", ready: false };
    }
    if (appsOffline) return { word: demo ? "Demo" : "Offline", tone: "muted", ready: false };
    if (!apps.settings) return { word: "Checking", tone: "muted", ready: false };
    if (apps.settings.fake) return { word: "Stand-in", tone: "good", ready: true };
    return apps.settings.hasKey ? { word: "Ready", tone: "good", ready: true } : { word: "Needs a key", tone: "warn", ready: false };
  };
  const provider = (id: ServiceId) =>
    id === "harnesses" ? "Agent Client Protocol" : id === "voice" ? (voice.voice?.provider === "vertex" ? "Google Cloud" : "Gemini Live") : id === "computers" ? "Daytona" : "Composio";
  const markOf = (id: ServiceId) =>
    id === "harnesses" ? "harnesses" : id === "voice" ? (voice.voice?.provider === "vertex" ? "googlecloud" : "gemini") : id === "computers" ? "daytona" : "composio";

  // --- What shows --------------------------------------------------------------------------
  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);
  const shownApps = list.filter(
    (a) => (filter === "all" || filter === "apps" || (filter === "connected" && a.state === "linked")) && match(`${a.name} ${a.slug} ${APP_INFO[a.slug]?.blurb ?? ""} ${APP_INFO[a.slug]?.provider ?? ""}`),
  );
  const shownServices = SERVICES.filter(
    (s) => (filter === "all" || filter === "services" || (filter === "connected" && serviceStatus(s.id).ready)) && match(`${s.name} ${s.blurb} ${provider(s.id)}`),
  );
  const connected = list.filter((a) => a.state === "linked").length + SERVICES.filter((s) => serviceStatus(s.id).ready).length;
  const plain = filter === "all" && !q;
  const FILTERS: [Filter, string, number | null][] = [
    ["all", "All", list.length + SERVICES.length],
    ["connected", "Connected", connected],
    ["apps", "Apps", list.length],
    ["services", "Services", SERVICES.length],
  ];

  const openApp = (slug: string) => appsUi.openPanel(slug);
  const appAction = (app: App) => {
    if (appsOffline) return null;
    if (app.state === "linked") return <Pill status={appStatus(app)} />;
    if (app.state === "linking") return <Pill status={appStatus(app)} />;
    return (
      <button
        type="button"
        className="set-connect"
        tabIndex={-1}
        onClick={() => (canLink && app.state === "not_linked" ? void appsStore.link(app.slug) : openApp(app.slug))}
        title={canLink ? undefined : "Add a Composio key first"}
      >
        {app.state === "error" ? "Try again" : "Connect"}
      </button>
    );
  };

  return (
    <div className="hub-settings set-page" ref={setRoot} data-apps-keys="settings">
      {accessOpen && <AccessLayer anchor={root} />}

      <div className="set-toolbar">
        <div className="set-filters" role="radiogroup" aria-label="Show">
          {FILTERS.map(([id, label, n]) => (
            <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}>
              {label}
              {n !== null && <span>{n}</span>}
            </button>
          ))}
        </div>
        <label className="set-search">
          <Icon d={ICON.search} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search connections" aria-label="Search connections" />
        </label>
      </div>

      {!appsOffline && !appsLoading && apps.settings && !apps.settings.hasKey && !apps.settings.fake && (
        <div className="set-banner">
          <span className="set-banner-ico">
            <Icon d={ICON.lock} />
          </span>
          <span className="set-banner-text">
            <b>Add a Composio key to connect apps</b>
            <span>Composio runs the sign-ins and keeps the tokens, so nothing sensitive is stored in Polly. Everything else works without it.</span>
          </span>
          <button type="button" className="apps-btn is-go" onClick={() => appsUi.openPanel("signins")}>
            Add key
          </button>
        </div>
      )}
      {apps.status === "error" && !appsOffline && (
        <div className="apps-note is-bad" role="alert">
          <span>{apps.error}</span>
          <button type="button" className="apps-btn" onClick={() => appsStore.retry()}>
            Try again
          </button>
        </div>
      )}

      {shownApps.length > 0 && (
        <section className="set-group" aria-label="Apps your agents use">
          <h3>
            Apps your agents use <span>{shownApps.length}</span>
          </h3>
          <ul className="set-grid" aria-busy={appsLoading || undefined}>
            {shownApps.map((app) => {
              const info = APP_INFO[app.slug];
              const asks = info?.can.some((c) => c.kind === "ask") ?? true;
              return (
                <Card
                  key={app.slug}
                  logo={<AppIcon slug={app.slug} name={app.name} />}
                  name={app.name}
                  sub={app.state === "linked" && app.account ? app.account : `${info?.provider ?? app.name} sign-in`}
                  blurb={info?.blurb ?? "An app your agents can work in"}
                  foot={
                    <span className="set-card-care">
                      <Icon d={asks ? ICON.ask : ICON.read} />
                      {asks ? "Asks before it sends or deletes" : "Only reads"}
                    </span>
                  }
                  action={appAction(app)}
                  onOpen={() => openApp(app.slug)}
                />
              );
            })}
          </ul>
        </section>
      )}

      {shownServices.length > 0 && (
        <section className="set-group" aria-label="Services Polly runs on">
          <h3>
            Services Polly runs on <span>{shownServices.length}</span>
          </h3>
          <ul className="set-grid">
            {shownServices.map((s) => {
              const st = serviceStatus(s.id);
              return (
                <Card
                  key={s.id}
                  logo={<ServiceLogo id={markOf(s.id)} provider={provider(s.id)} />}
                  name={s.name}
                  sub={provider(s.id)}
                  blurb={s.blurb}
                  foot={
                    <span className="set-card-care">
                      <Icon d={ICON.lock} />
                      {s.id === "harnesses"
                        ? "Model, reasoning and folder are set per agent, in its chat"
                        : s.id === "voice" && voice.voice?.provider === "vertex"
                          ? "Signs in with gcloud, no key stored"
                          : "Key kept on this Mac, never shown again"}
                    </span>
                  }
                  action={
                    st.ready || st.tone === "muted" ? (
                      <Pill status={st} />
                    ) : (
                      <button type="button" className="set-connect" tabIndex={-1} onClick={() => appsUi.openPanel(s.id)}>
                        Set up
                      </button>
                    )
                  }
                  onOpen={() => appsUi.openPanel(s.id)}
                />
              );
            })}
          </ul>
        </section>
      )}

      {shownApps.length === 0 && shownServices.length === 0 && (
        <p className="set-none">{filter === "connected" && !q ? "Nothing connected yet. Pick an app to get started." : "Nothing matches that."}</p>
      )}

      {plain && (
        <section className="set-group" aria-label="Office">
          <h3>Office</h3>
          <div className="set-two-cards">
            <TogetherSection />
            <section className="set-keys">
              <h3>Keys</h3>
              <ul>
                {KEYS.map(([keys, what]) => (
                  <li key={what}>
                    <span>{what}</span>
                    <span className="set-keys-caps">
                      {keys.map((k, i) =>
                        k === "to" ? (
                          <span key={i} className="set-keys-to">
                            to
                          </span>
                        ) : (
                          <kbd key={i} className="hub-kbd">
                            {k}
                          </kbd>
                        ),
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </section>
      )}

      <p className="set-foot">
        <Icon d={ICON.lock} />
        Sign-ins happen on each app's own page and run through Composio, so Polly never sees your passwords or tokens. You can disconnect an app at any time.
      </p>

      {open && root && (
        <ConnectionPanel
          id={open}
          anchor={root}
          app={list.find((a) => a.slug === open) ?? null}
          appsOffline={appsOffline}
          canLink={canLink}
          busy={!!apps.busy[open]}
          people={peopleWithAccess(data.agents, apps.grants, open)}
          demo={demo}
          voice={voice}
          provider={SERVICES.some((s) => s.id === open) ? provider(open as ServiceId) : ""}
          mark={SERVICES.some((s) => s.id === open) ? markOf(open as ServiceId) : open}
          status={SERVICES.some((s) => s.id === open) ? serviceStatus(open as ServiceId) : null}
          appState={(a) => appStatus(a)}
        />
      )}
    </div>
  );
}

type PanelProps = {
  id: string;
  anchor: HTMLElement;
  app: App | null;
  appsOffline: boolean;
  canLink: boolean;
  busy: boolean;
  people: number;
  demo: boolean;
  voice: ReturnType<typeof useVoiceSettings>;
  provider: string;
  mark: string;
  status: Status | null;
  appState(app: App): Status;
};

/** The side panel for one connection, over the tablet's main column. */
function ConnectionPanel({ id, anchor, app, appsOffline, canLink, busy, people, demo, voice, provider, mark, status, appState }: PanelProps) {
  const apps = useApps();
  const host = anchor.closest(".hub-main");
  const service = SERVICES.find((s) => s.id === id);
  const info = app ? APP_INFO[app.slug] : undefined;
  if (!host || (!service && !app)) return null;
  const name = service ? service.name : app!.name;

  const body = service ? (
    <>
      <p className="set-detail-blurb">{service.blurb}.</p>
      <Panel title="Setup" trailing={status && <Pill status={status} />}>
        {service.id === "harnesses" && <HarnessList />}
        {service.id === "voice" && (
          <>
            <p className="set-help">Talking with your agents uses Google's Gemini Live. Run it with a Gemini API key, or on your own Google Cloud project.</p>
            <VoiceForm state={voice} demo={demo} />
          </>
        )}
        {service.id === "computers" && (
          <>
            <p className="set-help">Each agent can have its own computer: a private Daytona sandbox with a browser you can watch and take over.</p>
            <DaytonaKeyField bare />
          </>
        )}
        {service.id === "signins" &&
          (appsOffline ? (
            <p className="set-help">{demo ? "This is the built-in demo: there is no backend here to keep a key. Open Polly's app to connect your apps." : "Polly's backend is not answering. This fills in by itself when it is back."}</p>
          ) : (
            <>
              <p className="set-help">Composio runs each app's sign-in and keeps its tokens. Polly asks Composio to act for an agent once you allow it.</p>
              <KeyField apps={apps} />
              {apps.settings?.hasKey && <p className="set-state">{keyLine(apps.settings)}</p>}
            </>
          ))}
      </Panel>
      {service.id === "harnesses" && (
        <Panel title="Where new agents work">
          <NewAgentFolder />
        </Panel>
      )}
    </>
  ) : (
    <>
      <p className="set-detail-blurb">{info?.blurb ?? "An app your agents can work in"}.</p>
      <Panel title="Connection" trailing={<Pill status={appState(app!)} />}>
        <p className="set-help">
          {appsOffline
            ? demo
              ? "This is the built-in demo: there is no backend here to link an app. Open Polly's app to connect it."
              : "Polly's backend is not answering. This fills in by itself when it is back."
            : app!.state === "not_linked"
              ? `You sign in with ${info?.provider ?? app!.name} on its own page in your browser. Polly never sees your password, and you can disconnect at any time.`
              : appLine(app!)}
        </p>
        {!appsOffline && !canLink && app!.state !== "linked" && (
          <p className="set-help is-warn">
            Add a Composio key first.{" "}
            <button type="button" className="set-link" onClick={() => appsUi.openPanel("signins")}>
              Add the key
            </button>
          </p>
        )}
        {!appsOffline && <AppActions app={app!} people={people} canLink={canLink} busy={busy} />}
      </Panel>
      {info && (
        <Panel title="What agents can do">
          <Abilities can={info.can} />
          <p className="set-state">An agent asks you the first time it wants to use {app!.name}. You choose once, for a project, or always.</p>
        </Panel>
      )}
      {!appsOffline && (
        <Panel title="Who can use it">
          <div className="set-row">
            <p className="set-help">{people === 0 ? "Nobody has access yet." : people === 1 ? "One person has access." : `${people} people have access.`}</p>
            <button
              type="button"
              className="apps-btn"
              onClick={() => {
                appsUi.closePanel();
                appsUi.openAccess();
              }}
            >
              Who can use what
            </button>
          </div>
        </Panel>
      )}
    </>
  );

  return createPortal(
    <div className="set-layer">
      <button type="button" className="set-scrim" tabIndex={-1} aria-label="Close" onClick={() => appsUi.closePanel()} />
      <aside className="set-detail" role="dialog" aria-label={name} data-apps-keys="panel">
        <button type="button" className="set-close" onClick={() => appsUi.closePanel()} aria-label="Close">
          <kbd className="hub-kbd">Esc</kbd>
        </button>
        <header className="set-detail-head">
          {service ? <ServiceLogo id={mark} provider={provider} size="lg" /> : <AppIcon slug={app!.slug} name={app!.name} size="lg" />}
          <span>
            <h3>{name}</h3>
            <span>{service ? `${provider} · Service Polly runs on` : `${info?.provider ?? app!.name} sign-in · App your agents use`}</span>
          </span>
        </header>
        {body}
      </aside>
    </div>,
    host,
  );
}

/** Every harness Polly knows, whether it is installed, and where to get it. */
/** The folder new agents work in unless told otherwise: a folder of their own, or one chosen here. */
function NewAgentFolder() {
  const { connection } = useAgentStore();
  const folders = useFolders();
  useEffect(() => {
    if (connection === "connected") void agentStore.loadFolders();
  }, [connection]);
  if (connection !== "connected") {
    return <p className="set-help">Connect Polly's backend to choose where new agents work. This is the built-in demo.</p>;
  }
  return (
    <>
      <p className="set-help">
        Each agent works in one folder. By default that is a folder Polly keeps for it; choose a project folder here to start new agents there instead. You can still
        change any agent's folder from Setup, next to its name in the chat, and the Chief of Staff can hire straight into a folder you name.
      </p>
      <FolderField
        value={folders?.defaultFolder ?? ""}
        ownLabel="A folder of their own"
        ownHint="Polly keeps one for each agent"
        recent={folders?.recentFolders}
        prompt="Choose where new agents work."
        onChange={(next) => agentStore.setDefaultFolder(next)}
      />
    </>
  );
}

function HarnessList() {
  const { connection, harnesses } = useAgentStore();
  useEffect(() => {
    if (connection === "connected") agentStore.refreshHarnesses();
  }, [connection]);
  if (connection !== "connected") {
    return <p className="set-help">Connect Polly's backend to see which harnesses are installed. This is the built-in demo.</p>;
  }
  return (
    <>
      <p className="set-help">
        Each agent runs on one harness, a coding agent Polly drives over the Agent Client Protocol. Pick an agent's harness, folder, model and reasoning from Setup,
        next to its name in the chat. Polly finds a harness by its command on this Mac.
      </p>
      <ul className="set-harnesses">
        {[...harnesses]
          .sort((a, b) => Number(b.installed) - Number(a.installed))
          .map((h) => (
            <li key={h.id} data-installed={h.installed || undefined}>
              <HarnessLogo id={h.id} name={h.name} size={26} />
              <span className="set-harness-text">
                <b>{h.name}</b>
                <span>{h.installed ? (h.path ?? "Installed") : "Not installed on this Mac"}</span>
              </span>
              {h.installed ? (
                <span className="set-pill" data-tone="good">
                  Installed
                </span>
              ) : (
                h.docs && (
                  <a className="apps-btn" href={h.docs} target="_blank" rel="noreferrer">
                    How to install
                  </a>
                )
              )}
            </li>
          ))}
      </ul>
    </>
  );
}
