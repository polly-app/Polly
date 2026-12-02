// Settings in two columns: on the left every section with what it is set to now (a warning in
// amber when something needs the user), on the right the chosen section with its real controls,
// in place. Sections: the agents (harness, answers, skills, Vault), connections (apps, voice, computers)
// and the office (sharing, companion, shortcuts). Apps show as cards that open to what agents can
// do there and who may use them. A link from elsewhere (`appsUi.openPanel(id)`) picks the section,
// and for an app opens its card. Keys never come back to this page: the backend keeps them.

import { type ReactNode, useEffect, useMemo, useState } from "react";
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
import { usePresence } from "../multiplayer/session";
import { ABILITY_LABEL, APP_INFO, APP_NAMES, type Ability } from "../settings/connections";
import { CompanionGroup } from "../settings/CompanionGroup";
import { LocalGroup } from "../settings/LocalGroup";
import { permsLine, useMacPermissions } from "../settings/macPermissions";
import { SeasonSettings, seasonLine } from "../settings/SeasonSettings";
import { useSeasonSetting } from "../interior/seasons/seasonStore";
import { useCalls, callsStore } from "../calls/callsStore";
import { PhoneSetup, setupStatus } from "../calls/PhoneSetup";
import { RecentCalls } from "../calls/RecentCalls";
import { sayNumber } from "../calls/look";
import { useVoiceSettings, VoiceForm, voiceStatus } from "../settings/VoiceForm";
import { AnswerForm, useAnswerStyle } from "../harness/AnswerForm";
import { HarnessChoices, ModelEffort, SignIn, useOfficeHarness } from "../harness/HarnessForm";
import { useVault, vaultStore } from "../vault/vaultStore";
import { VaultPanel } from "../vault/VaultPanel";
import { ProfileSettings } from "../onboarding/ProfileSettings";
import { SkillsLibrary } from "../skills/SkillsLibrary";
import { useSkills } from "../skills/useSkills";
import { Face } from "./Face";
import { useCharacterState } from "../characters/store";
import { useHub } from "./hubStore";
import "../apps/apps.css";
import "../settings/settings.css";

type Tone = "good" | "warn" | "muted";
type Status = { word: string; tone: Tone; ready: boolean };

const KEYS: [string[], string][] = [
  [["Tab"], "Open and close the tablet"],
  [["Esc"], "Close"],
  [["1", "to", "8"], "Switch tabs"],
  [["⌥", "1", "to", "8"], "Switch tabs while typing"],
  [["T"], "Talk to the agent nearby or the Chief"],
  [["Hold", "T"], "Ask the meeting's agent out loud, while seated"],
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
  chevron: "M6 3.5L10.5 8 6 12.5",
  apps: "M2.5 2.5h4.25v4.25H2.5zM9.25 2.5h4.25v4.25H9.25zM2.5 9.25h4.25v4.25H2.5zM9.25 9.25h4.25v4.25H9.25z",
  share: "M5.5 7a2.25 2.25 0 100-4.5 2.25 2.25 0 000 4.5zM1.5 13c.4-2.3 2-3.7 4-3.7s3.6 1.4 4 3.7M10.5 3a2 2 0 010 4M11.8 9.6c1.4.4 2.4 1.6 2.7 3.4",
  companion: "M8 1.8l1.4 3.5 3.6 1.4-3.6 1.4L8 11.6 6.6 8.1 3 6.7l3.6-1.4zM12.8 10.5l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z",
  keyboard: "M1.75 4.25h12.5v7.5H1.75zM4.25 6.75h.01M6.75 6.75h.01M9.25 6.75h.01M11.75 6.75h.01M5 9.25h6",
  skills: "M3.5 2.5h6.5L12.5 5v8.5h-9zM10 2.5V5h2.5M5.5 8h5M5.5 10.5h3.5",
  decor: "M8 1.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6L8 9.7l-3.2 1.7.6-3.6L2.8 5.3l3.6-.5zM3 13.5h10",
  phone: "M4 2h2.4l1.2 3.1-1.5 1a8 8 0 003.8 3.8l1-1.5 3.1 1.2V12a1.6 1.6 0 01-1.7 1.6A11.6 11.6 0 012.4 3.7 1.6 1.6 0 014 2z",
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

/** A tile for a section without a brand mark: a line glyph on a soft well. */
function Glyph({ d, size = "md" }: { d: string; size?: "md" | "lg" }) {
  return (
    <span className="set-glyph" data-size={size} aria-hidden>
      <Icon d={d} />
    </span>
  );
}

type SectionId = "you" | "harnesses" | "answers" | "skills" | "vault" | "apps" | "voice" | "phone" | "computers" | "sharing" | "decor" | "companion" | "private" | "shortcuts";
const SECTION_GROUPS: { title: string; ids: SectionId[] }[] = [
  { title: "You", ids: ["you"] },
  { title: "Agents", ids: ["harnesses", "answers", "skills", "vault"] },
  { title: "Connections", ids: ["apps", "voice", "phone", "computers"] },
  { title: "Office", ids: ["sharing", "decor", "companion", "private", "shortcuts"] },
];
const SECTION_NAME: Record<SectionId, string> = {
  you: "Profile",
  harnesses: "Agent harness",
  answers: "How agents answer",
  skills: "Skills",
  vault: "Vault",
  apps: "Apps",
  voice: "Voice",
  phone: "Phone calls",
  computers: "Computers",
  sharing: "Sharing",
  decor: "Seasonal decor",
  companion: "Companion",
  private: "Private Intelligence",
  shortcuts: "Keyboard shortcuts",
};
const SECTION_ABOUT: Record<SectionId, string> = {
  you: "Who your agents work for: your name, what they call you, what you do, and the rules every agent follows.",
  harnesses: "The coding agent every agent in the office runs on, how it signs in, its model and effort, and where new agents work.",
  answers: "How every agent talks to you: simple or technical words, short or detailed replies, and what the chat shows while they work.",
  skills: "Step-by-step how-tos agents read before a task they have done before. Agents offer new ones after work worth repeating; you decide what to keep and who has it.",
  vault: "Keys, website logins and details agents can use on their computers without ever seeing the values.",
  apps: "The apps agents work in. You sign in on each app's own page; Polly never sees a password or token.",
  voice: "Talk with your agents out loud, in real time, from anywhere in the office.",
  phone: "Agents phone businesses for you to book, reschedule or ask. You approve every call.",
  computers: "A private cloud computer for each agent, with a browser you can watch and take over.",
  sharing: "Invite people to walk around this office with you, with voice and cameras.",
  decor: "Dress your CEO office for Halloween or Christmas: lights, candles and decorations on the top floor.",
  companion: "Polly in your Mac's notch: what macOS must allow, hotkeys, what it may read, and your data.",
  private: "A mode of the notch that runs only on this Mac: local models, a memory of what you allow, Fill in any text field, and Ask at the notch.",
  shortcuts: "Keys that work in the office and on the tablet.",
};
const SECTION_KEY = "polly.settings.section";
const isSection = (id: string): id is SectionId => id in SECTION_NAME;
/** A link's id to the section it lands on: an app's slug and the sign-in key land on Apps. */
const sectionFor = (id: string): SectionId => (isSection(id) ? id : "apps");
function savedSection(): SectionId {
  try {
    const v = localStorage.getItem(SECTION_KEY);
    return v && isSection(v) ? v : "harnesses";
  } catch {
    return "harnesses";
  }
}

export function SettingsTab() {
  const { status, data } = useHub();
  const apps = useApps();
  const { link, online } = useComputers();
  const accessOpen = useAccessOpen();
  const asked = useOpenPanel();
  const presence = usePresence();
  const seasonSetting = useSeasonSetting();
  const macPerms = useMacPermissions();
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [section, setSection] = useState<SectionId>(() => sectionFor(appsUi.panel() ?? savedSection()));
  const [openApp, setOpenApp] = useState<string | null>(() => {
    const p = appsUi.panel();
    return p && !isSection(p) && p !== "signins" ? p : null;
  });
  const demo = status.source === "fake";
  const voice = useVoiceSettings();
  const agentsLive = useAgentStore();
  const office = useOfficeHarness();
  const answers = useAnswerStyle();
  const { profile } = useAgentStore();
  const { user: me } = useCharacterState();
  const vault = useVault();
  useEffect(() => vaultStore.start(), []);
  const phone = useCalls();
  useEffect(() => callsStore.start(), []);
  const skillList = useSkills();

  // A link from elsewhere picks the section (and an app's card), then the request is spent.
  useEffect(() => {
    if (!asked) return;
    setSection(sectionFor(asked));
    if (!isSection(asked) && asked !== "signins") setOpenApp(asked);
    appsUi.closePanel();
  }, [asked]);
  const pick = (id: SectionId) => {
    setSection(id);
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      // Remembering the section is a convenience only.
    }
  };

  // The computers key, for its section and its line in the list.
  const computersDemo = demo || link === "demo";
  const [daytona, setDaytona] = useState<DaytonaKeyStatus | null>(null);
  useEffect(() => computerStore.start(), []);
  useEffect(() => {
    if (computersDemo || link !== "backend") return;
    computerStore.api()?.keyStatus().then(setDaytona, () => setDaytona(null));
  }, [computersDemo, link, online, section]);

  // --- Apps --------------------------------------------------------------------------------
  const appsOffline = demo || apps.status === "offline";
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
  const linkedCount = list.filter((a) => a.state === "linked").length;
  const keyMissing = !appsOffline && !!apps.settings && !apps.settings.hasKey && !apps.settings.fake;
  const signins: Status = appsOffline
    ? { word: demo ? "Demo" : "Offline", tone: "muted", ready: false }
    : !apps.settings
      ? { word: "Checking", tone: "muted", ready: false }
      : apps.settings.fake
        ? { word: "Stand-in", tone: "good", ready: true }
        : apps.settings.hasKey
          ? { word: "Ready", tone: "good", ready: true }
          : { word: "Needs a key", tone: "warn", ready: false };

  // --- Each section's state ----------------------------------------------------------------
  const harness: Status =
    agentsLive.connection !== "connected"
      ? { word: demo ? "Demo" : "Offline", tone: "muted", ready: false }
      : !office.setup
        ? { word: "Checking", tone: "muted", ready: false }
        : office.setup.ready
          ? { word: "Ready", tone: "good", ready: true }
          : { word: office.setup.installed ? "Needs a key" : "Not installed", tone: "warn", ready: false };
  const vaultSt: Status =
    demo || vault.link === "demo"
      ? { word: "Demo", tone: "muted", ready: false }
      : { word: vault.items.length === 0 ? "Empty" : vault.items.length === 1 ? "1 item" : `${vault.items.length} items`, tone: "muted", ready: vault.items.length > 0 };
  const voiceSt: Status = (() => {
    if (demo) return { word: "Demo", tone: "muted", ready: false };
    const v = voiceStatus(voice.voice);
    return { word: voice.failed ? "Unavailable" : v.word, tone: v.ready ? "good" : voice.voice ? "warn" : "muted", ready: v.ready };
  })();
  const computersSt: Status = computersDemo
    ? { word: "Demo", tone: "muted", ready: false }
    : !daytona
      ? { word: "Checking", tone: "muted", ready: false }
      : daytona.source === "fake"
        ? { word: "Stand-in", tone: "good", ready: true }
        : daytona.hasKey
          ? { word: "Ready", tone: "good", ready: true }
          : { word: "Needs a key", tone: "warn", ready: false };
  const voiceProvider = voice.voice?.provider === "vertex" ? "Google Cloud" : "Gemini Live";
  const phoneSt: Status = demo || phone.link === "demo" ? { word: "Demo", tone: "muted", ready: false } : setupStatus(phone.setup);

  /** What each section is set to now, for the list: a value, or a warning when it needs the user. */
  const line = (id: SectionId): { text: string; warn?: boolean } => {
    const quiet = (st: Status, value: string) => (st.tone === "warn" ? { text: st.word, warn: true } : { text: st.word === "Demo" ? "Demo" : value });
    switch (id) {
      case "you":
        return { text: profile?.name ? profile.callMe || profile.name : "Not set" };
      case "harnesses":
        return quiet(harness, office.harness?.name ?? "Not chosen");
      case "answers":
        return { text: `${answers.words === "simple" ? "Simple" : "Technical"} · ${answers.length[0].toUpperCase()}${answers.length.slice(1)}` };
      case "skills":
        return { text: demo ? "Demo" : skillList.skills ? (skillList.skills.length === 0 ? "None yet" : skillList.skills.length === 1 ? "1 skill" : `${skillList.skills.length} skills`) : "Checking" };
      case "vault":
        return { text: vaultSt.word };
      case "apps":
        return keyMissing ? { text: "Needs a key", warn: true } : appsOffline ? { text: demo ? "Demo" : "Offline" } : { text: `${linkedCount} of ${list.length} connected` };
      case "voice":
        return quiet(voiceSt, voiceSt.ready ? voiceProvider : voiceSt.word);
      case "phone":
        return phone.setup && !phone.setup.hasKey && phoneSt.word !== "Demo" ? { text: "Not set up" } : quiet(phoneSt, phoneSt.ready && phone.setup ? sayNumber(phone.setup.fromNumber) : phoneSt.word);
      case "computers":
        return quiet(computersSt, computersSt.ready ? "Daytona" : computersSt.word);
      case "sharing":
        return { text: presence.status === "live" ? (presence.people.length ? `${presence.people.length} here with you` : "Shared") : presence.status === "reconnecting" ? "Reconnecting…" : "Only you" };
      case "decor":
        return { text: seasonLine(seasonSetting) };
      case "companion":
        return { text: permsLine(macPerms.perms) };
      case "private":
        return { text: "On this Mac" };
      case "shortcuts":
        return { text: `${KEYS.length} keys` };
    }
  };
  const statusOf: Partial<Record<SectionId, Status>> = { harnesses: harness, vault: vaultSt, voice: voiceSt, phone: phoneSt, computers: computersSt, apps: signins };

  const iconFor = (id: SectionId, size: "md" | "lg" = "md"): ReactNode => {
    const px = size === "lg" ? 40 : 28;
    switch (id) {
      case "you":
        return <Face avatar={me.avatar} size={size === "lg" ? "lg" : "sm"} />;
      case "harnesses":
        return office.harness ? <HarnessLogo id={office.harness.id} name={office.harness.name} size={px} /> : <ServiceLogo id="harnesses" provider="Agent harness" size={size} />;
      case "answers":
        return <ServiceLogo id="answers" provider="Every agent" size={size} />;
      case "skills":
        return <Glyph d={ICON.skills} size={size} />;
      case "vault":
        return <ServiceLogo id="vault" provider="Vault" size={size} />;
      case "apps":
        return <Glyph d={ICON.apps} size={size} />;
      case "voice":
        return <ServiceLogo id={voice.voice?.provider === "vertex" ? "googlecloud" : "gemini"} provider={voiceProvider} size={size} />;
      case "phone":
        return <Glyph d={ICON.phone} size={size} />;
      case "computers":
        return <ServiceLogo id="daytona" provider="Daytona" size={size} />;
      case "sharing":
        return <Glyph d={ICON.share} size={size} />;
      case "decor":
        return <Glyph d={ICON.decor} size={size} />;
      case "companion":
        return <Glyph d={ICON.companion} size={size} />;
      case "private":
        return <Glyph d={ICON.lock} size={size} />;
      case "shortcuts":
        return <Glyph d={ICON.keyboard} size={size} />;
    }
  };

  const noBackend = (what: string) =>
    demo ? `This is the built-in demo: there is no backend here to ${what}. Open Polly's app to do it.` : "Polly's backend is not answering. This fills in by itself when it is back.";

  const body = (() => {
    switch (section) {
      case "you":
        return <ProfileSettings />;
      case "harnesses":
        return (
          <>
            <HarnessPanels status={statusOf.harnesses ?? null} />
            <Panel title="Where new agents work">
              <NewAgentFolder />
            </Panel>
          </>
        );
      case "answers":
        return (
          <Panel title="Answer style">
            <AnswerForm />
          </Panel>
        );
      case "skills":
        return <SkillsLibrary />;
      case "vault":
        return (
          <Panel title="In the Vault" trailing={<Pill status={vaultSt} />}>
            <VaultPanel demo={demo} />
          </Panel>
        );
      case "apps":
        return (
          <>
            {apps.status === "error" && !appsOffline && (
              <div className="apps-note is-bad" role="alert">
                <span>{apps.error}</span>
                <button type="button" className="apps-btn" onClick={() => appsStore.retry()}>
                  Try again
                </button>
              </div>
            )}
            <Panel title="Sign-in service" trailing={<Pill status={signins} />}>
              <div className="set-service">
                <ServiceLogo id="composio" provider="Composio" />
                <p className="set-help">
                  {appsOffline
                    ? noBackend("keep a key")
                    : "Composio runs each app's sign-in and keeps its tokens. Polly asks it to act for an agent once you allow it."}
                </p>
              </div>
              {!appsOffline && (
                <>
                  <KeyField apps={apps} />
                  {apps.settings?.hasKey && <p className="set-state">{keyLine(apps.settings)}</p>}
                </>
              )}
            </Panel>
            <div className="set-sub">
              <h4>Apps</h4>
              <span>{appsOffline ? `${list.length} apps` : `${linkedCount} of ${list.length} connected`}</span>
              {!appsOffline && (
                <button type="button" className="set-link" onClick={() => appsUi.openAccess()}>
                  Who can use what
                </button>
              )}
            </div>
            <ul className="set-apps">
              {list.map((app) => (
                <AppCard
                  key={app.slug}
                  app={app}
                  status={appStatus(app)}
                  open={openApp === app.slug}
                  onToggle={() => setOpenApp((o) => (o === app.slug ? null : app.slug))}
                  appsOffline={appsOffline}
                  demo={demo}
                  canLink={canLink}
                  busy={!!apps.busy[app.slug]}
                  people={peopleWithAccess(data.agents, apps.grants, app.slug)}
                />
              ))}
            </ul>
            <p className="set-foot">
              <Icon d={ICON.lock} />
              Sign-ins happen on each app's own page, so Polly never sees your passwords or tokens. Disconnect an app at any time.
            </p>
          </>
        );
      case "voice":
        return (
          <Panel title="Setup" trailing={<Pill status={voiceSt} />}>
            <p className="set-help">Talking with your agents uses Google's Gemini Live. Run it with a Gemini API key, or on your own Google Cloud project.</p>
            <VoiceForm state={voice} demo={demo} />
          </Panel>
        );
      case "phone":
        return (
          <>
            <PhoneSetup demo={demo} />
            <RecentCalls />
          </>
        );
      case "computers":
        return (
          <Panel title="Setup" trailing={<Pill status={computersSt} />}>
            <p className="set-help">Each agent can have its own computer: a private Daytona sandbox with a browser you can watch and take over.</p>
            <DaytonaKeyField bare />
          </Panel>
        );
      case "sharing":
        return (
          <div className="set-panel set-embed">
            <TogetherSection />
          </div>
        );
      case "decor":
        return <SeasonSettings />;
      case "companion":
        return (
          <div className="set-embed">
            <CompanionGroup />
          </div>
        );
      case "private":
        return (
          <div className="set-embed">
            <LocalGroup />
          </div>
        );
      case "shortcuts":
        return (
          <Panel title="Keys">
            <ul className="set-keys">
              {KEYS.map(([keys, what]) => (
                <li key={what}>
                  <span>{what}</span>
                  <span className="set-keys-caps">
                    {keys.map((k, i) =>
                      k === "to" || k === "Hold" ? (
                        <span key={i} className="set-keys-to">
                          {k === "to" ? "to" : "hold"}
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
          </Panel>
        );
    }
  })();

  const head = statusOf[section];
  return (
    <div className="hub-settings set-page" ref={setRoot} data-apps-keys="settings">
      {accessOpen && <AccessLayer anchor={root} />}

      <nav className="set-nav" aria-label="Settings sections">
        {SECTION_GROUPS.map((g) => (
          <div key={g.title} className="set-nav-group">
            <span className="set-nav-label">{g.title}</span>
            {g.ids.map((id) => {
              const l = line(id);
              return (
                <button key={id} type="button" className="set-nav-item" aria-current={section === id ? "page" : undefined} tabIndex={-1} onClick={() => pick(id)}>
                  {iconFor(id)}
                  <span className="set-nav-text">
                    <b>{SECTION_NAME[id]}</b>
                    <small data-warn={l.warn || undefined}>{l.text}</small>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <section className="set-main" aria-label={SECTION_NAME[section]}>
        {demo && (
          <p className="set-demo">
            <Icon d={ICON.lock} />
            This is the demo office. Open the Polly app to connect apps and add keys.
          </p>
        )}
        <header className="set-main-head">
          {iconFor(section, "lg")}
          <span className="set-main-title">
            <h2>{section === "harnesses" && office.harness ? office.harness.name : section === "you" && profile?.name ? profile.name : SECTION_NAME[section]}</h2>
            <p>{SECTION_ABOUT[section]}</p>
          </span>
          {head && head.word !== "Demo" && head.word !== "Checking" && section !== "apps" && <Pill status={head} />}
        </header>
                {body}
      </section>
    </div>
  );
}

/** One app: a line with its mark, account and the one thing to click; open, what agents can do
 *  there, its connection's controls, and who may use it. */
function AppCard({
  app,
  status,
  open,
  onToggle,
  appsOffline,
  demo,
  canLink,
  busy,
  people,
}: {
  app: App;
  status: Status;
  open: boolean;
  onToggle(): void;
  appsOffline: boolean;
  demo: boolean;
  canLink: boolean;
  busy: boolean;
  people: number;
}) {
  const info = APP_INFO[app.slug];
  const sub = app.state === "linked" ? (app.account ?? "Connected") : app.state === "linking" ? "Waiting for sign-in" : (info?.blurb ?? "An app your agents can work in");
  return (
    <li className="set-app" data-open={open || undefined}>
      <div className="set-app-row">
        <button type="button" className="set-app-hit" tabIndex={-1} onClick={onToggle} aria-expanded={open} aria-label={`${app.name}: ${status.word}`} />
        <AppIcon slug={app.slug} name={app.name} />
        <span className="set-app-text">
          <b>{app.name}</b>
          <small>{sub}</small>
        </span>
        {!appsOffline && (app.state === "linked" || app.state === "error") && <Pill status={status} />}
        {!appsOffline && canLink && app.state === "not_linked" && (
          <button type="button" className="set-connect" tabIndex={-1} disabled={busy} onClick={() => void appsStore.link(app.slug)}>
            Connect
          </button>
        )}
        <span className="set-app-go" aria-hidden>
          <Icon d={ICON.chevron} />
        </span>
      </div>
      {open && (
        <div className="set-app-body">
          {info && (
            <div className="set-app-col">
              <h5>What agents can do</h5>
              <Abilities can={info.can} />
              <p className="set-state">An agent asks you the first time it wants to use {app.name}: once, for a project, or always.</p>
            </div>
          )}
          <div className="set-app-col">
            <h5>Connection</h5>
            <p className="set-help">
              {appsOffline
                ? demo
                  ? "This is the built-in demo: there is no backend here to link an app. Open Polly's app to connect it."
                  : "Polly's backend is not answering. This fills in by itself when it is back."
                : app.state === "not_linked"
                  ? `You sign in with ${info?.provider ?? app.name} on its own page in your browser.`
                  : appLine(app)}
            </p>
            {!appsOffline && !canLink && app.state !== "linked" && <p className="set-help is-warn">Add a Composio key above first.</p>}
            {!appsOffline && <AppActions app={app} people={people} canLink={canLink} busy={busy} />}
            {!appsOffline && <p className="set-state">{people === 0 ? "Nobody has access yet." : people === 1 ? "One person has access." : `${people} people have access.`}</p>}
          </div>
        </div>
      )}
    </li>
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

/** The office's harness: which one, how it signs in, and its model and effort. */
function HarnessPanels({ status }: { status: Status | null }) {
  const { connection } = useAgentStore();
  const { setup, harness } = useOfficeHarness();
  useEffect(() => {
    if (connection === "connected") {
      agentStore.refreshHarnesses();
      void agentStore.loadSetup();
    }
  }, [connection]);
  if (connection !== "connected") {
    return (
      <Panel title="Harness">
        <p className="set-help">Connect Polly's backend to choose the harness your agents run on. This is the built-in demo.</p>
      </Panel>
    );
  }
  return (
    <>
      <Panel title="Harness" trailing={status && <Pill status={status} />}>
        <p className="set-help">Every agent runs on this one, a coding agent Polly drives over the Agent Client Protocol. Polly finds a harness by its command on this Mac.</p>
        <HarnessChoices confirm />
      </Panel>
      {setup && harness && (
        <>
          <Panel title="Sign in">
            <SignIn />
          </Panel>
          <Panel title="Model and effort">
            <ModelEffort />
          </Panel>
        </>
      )}
    </>
  );
}
