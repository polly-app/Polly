// The office setup's steps, one component each. They change the draft (Onboarding saves it on
// Continue), except where a change takes effect at once: the character (the film shows it), the
// harness, how agents answer, and linking an app.

import { useMemo, useState } from "react";
import { AppIcon } from "../apps/appIcons";
import { appsStore, useApps } from "../apps/appsStore";
import type { App } from "../apps/types";
import { Banner } from "../agents/banner/Banner";
import { INSTALLED_AVATARS } from "../characters/catalog";
import { characterStore } from "../characters/store";
import { AnswerForm } from "../harness/AnswerForm";
import { HarnessChoices, ModelEffort, SignIn } from "../harness/HarnessForm";
import { Face } from "../hub/Face";
import { LOCAL_CATALOG } from "../marketplace/useMarket";
import type { Template } from "../marketplace/types";
import { Icon } from "./icons";
import type { Draft, SetDraft } from "./Onboarding";
import { FOCUSES, RULE_IDEAS, WORKS, addRule, firstAsks, firstName, hasRule, suggestedApps } from "./plan";
import type { OfficeStaff } from "./staff";

type StepProps = { draft: Draft; set: SetDraft };

// --- About you --------------------------------------------------------------------------------

export function YouStep({ draft, set, autoFocus = true }: StepProps & { autoFocus?: boolean }) {
  const callHint = firstName(draft.name);
  return (
    <div className="onb-body">
      <label className="onb-field">
        <span>Your name</span>
        <input
          className="onb-big"
          value={draft.name}
          maxLength={60}
          autoFocus={autoFocus}
          autoComplete="name"
          spellCheck={false}
          placeholder="Your name"
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <label className="onb-field">
        <span>
          What agents call you <small>Optional</small>
        </span>
        <input
          value={draft.callMe}
          maxLength={60}
          spellCheck={false}
          placeholder={callHint || "A first name, a nickname, Boss…"}
          onChange={(e) => set({ callMe: e.target.value })}
        />
      </label>
      <div className="onb-field">
        <span>
          What do you do? <small>Optional</small>
        </span>
        <div className="onb-chips" role="radiogroup" aria-label="What do you do?">
          {WORKS.map((w) => (
            <button
              key={w.id}
              type="button"
              role="radio"
              className="onb-chip"
              aria-checked={draft.work === w.id}
              onClick={() => set({ work: draft.work === w.id ? "" : w.id })}
            >
              <Icon name={w.id} size={15} />
              {w.name}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            className="onb-chip"
            aria-checked={draft.work === "other"}
            onClick={() => set({ work: draft.work === "other" ? "" : "other" })}
          >
            <Icon name="plus" size={15} />
            Something else
          </button>
        </div>
        {draft.work === "other" && (
          <input
            className="onb-under"
            value={draft.workOther}
            maxLength={80}
            autoFocus
            placeholder="Say it in a few words: Architect, Teacher, Indie hacker…"
            onChange={(e) => set({ workOther: e.target.value })}
          />
        )}
      </div>
    </div>
  );
}

// --- Your character ---------------------------------------------------------------------------

const LOOK_GROUPS = [
  { id: "all", name: "All" },
  { id: "business", name: "Business" },
  { id: "casual", name: "Casual" },
] as const;

export function LookStep({ draft, set }: StepProps) {
  const [group, setGroup] = useState<(typeof LOOK_GROUPS)[number]["id"]>("all");
  const list = INSTALLED_AVATARS.filter((a) => group === "all" || (group === "business") === a.id.startsWith("Business_"));
  const pick = (id: string) => {
    set({ avatar: id });
    // At once: the film behind the sheet walks as the new character.
    characterStore.updateUser({ avatar: id });
  };
  return (
    <div className="onb-body">
      <div className="onb-look-bar">
        <div className="onb-seg" role="tablist" aria-label="Kind of clothes">
          {LOOK_GROUPS.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={group === g.id} onClick={() => setGroup(g.id)}>
              {g.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="onb-btn is-soft"
          onClick={() => {
            const others = INSTALLED_AVATARS.filter((a) => a.id !== draft.avatar);
            pick(others[Math.floor(Math.random() * others.length)].id);
          }}
        >
          <Icon name="shuffle" size={14} />
          Surprise me
        </button>
      </div>
      <div className="onb-looks" role="radiogroup" aria-label="Your character">
        {list.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={draft.avatar === a.id} className="onb-look" title={a.label} onClick={() => pick(a.id)}>
            <Face avatar={a.id} size="xl" alive={draft.avatar === a.id} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// --- What you need ----------------------------------------------------------------------------

export function FocusStep({ draft, set }: StepProps) {
  const toggle = (id: string) =>
    set({
      focus: draft.focus.includes(id) ? draft.focus.filter((f) => f !== id) : [...draft.focus, id],
    });
  return (
    <div className="onb-body">
      <div className="onb-focus" role="group" aria-label="What you want help with">
        {FOCUSES.map((f) => (
          <button key={f.id} type="button" className="onb-focus-card" aria-pressed={draft.focus.includes(f.id)} onClick={() => toggle(f.id)}>
            <span className="onb-focus-icon">
              <Icon name={f.id} size={18} />
            </span>
            <b>{f.name}</b>
            <small>{f.line}</small>
            <span className="onb-tick" aria-hidden>
              <Icon name="check" size={11} />
            </span>
          </button>
        ))}
      </div>
      <label className="onb-field">
        <span>
          A line about your work <small>Optional · every agent reads it</small>
        </span>
        <textarea
          rows={2}
          maxLength={600}
          value={draft.about}
          placeholder="I run a two-person studio making iPhone apps for runners."
          onChange={(e) => set({ about: e.target.value })}
        />
      </label>
    </div>
  );
}

// --- Harness ----------------------------------------------------------------------------------

export type HarnessPart = "choose" | "signin" | "model";

export function HarnessStep({ part, onCheck }: { part: HarnessPart; onCheck(ok: boolean): void }) {
  return (
    <div className="onb-body onb-harness">
      {part === "choose" ? <HarnessChoices /> : part === "signin" ? <SignIn /> : <ModelEffort autoCheck onCheck={onCheck} />}
    </div>
  );
}

// --- First hires ------------------------------------------------------------------------------

function TemplateCard({ t, on, done, onToggle }: { t: Template; on: boolean; done: boolean; onToggle(): void }) {
  return (
    <button type="button" className="onb-hire" aria-pressed={on || done} disabled={done} onClick={onToggle}>
      <span className="onb-hire-face">
        <Face avatar={t.look} size="xl" banner={{ color: t.accent, pattern: t.pattern }} seed={t.id} alive={on} />
      </span>
      <span className="onb-hire-text">
        <b>
          {t.name} <span>{t.title}</span>
        </b>
        <small>{t.profile.summary}</small>
        <span className="onb-hire-apps">
          {t.apps.slice(0, 4).map((a) => (
            <AppIcon key={a.app} slug={a.app} name={a.app} size="xs" />
          ))}
          {t.schedules.length > 0 && <em>{t.schedules.length === 1 ? "1 schedule" : `${t.schedules.length} schedules`}</em>}
        </span>
      </span>
      <span className="onb-tick" aria-hidden>
        <Icon name="check" size={11} />
      </span>
      {done && <span className="onb-hire-done">Hired</span>}
    </button>
  );
}

export function TeamStep({
  draft,
  set,
  suggested,
  hired,
  staff,
  templates,
}: StepProps & {
  suggested: string[];
  hired: Record<string, string>;
  staff: OfficeStaff;
  templates: Template[];
}) {
  const [more, setMore] = useState(false);
  const toggle = (id: string) =>
    set({
      picked: draft.picked.includes(id) ? draft.picked.filter((x) => x !== id) : [...draft.picked, id],
    });
  const byId = (id: string) => templates.find((t) => t.id === id);
  const top = suggested.map(byId).filter((t): t is Template => !!t);
  const rest = templates.filter((t) => !suggested.includes(t.id) && !t.studio);
  const groups = LOCAL_CATALOG.categories.map((c) => ({ ...c, list: rest.filter((t) => t.category === c.id) })).filter((g) => g.list.length);
  const isDone = (id: string) => !!hired[id] || staff.hiredTemplates.has(id);
  const already = [...(staff.chief ? [staff.chief] : []), ...staff.hq];

  return (
    <div className="onb-body">
      <section className="onb-already" aria-label="Already in your office">
        <span className="onb-label">Already in your office</span>
        <div className="onb-already-row">
          {already.map((p) => (
            <span key={p.id} className="onb-person" title={p.title || p.name}>
              <Face avatar={p.avatar} size="lg" />
              <span>{p.name === "Chief of Staff" ? "Chief" : p.name}</span>
            </span>
          ))}
          {staff.studios.map((s) => (
            <span key={s.id} className="onb-studio" title={s.people.map((p) => p.name).join(", ")}>
              <span className="onb-studio-faces">
                {s.people.slice(0, 3).map((p) => (
                  <Face key={p.id} avatar={p.avatar} size="sm" />
                ))}
              </span>
              <span>
                <b>{s.name}</b>
                <small>{s.people.map((p) => p.name).join(", ")}</small>
              </span>
            </span>
          ))}
        </div>
      </section>

      {top.length > 0 ? (
        <section aria-label="Suggested for you">
          <span className="onb-label">Suggested for what you need</span>
          <div className="onb-hires">
            {top.map((t) => (
              <TemplateCard key={t.id} t={t} on={draft.picked.includes(t.id)} done={isDone(t.id)} onToggle={() => toggle(t.id)} />
            ))}
          </div>
        </section>
      ) : (
        <p className="onb-note">
          {draft.focus.length ? "Your studios and generalists already cover what you picked." : "Pick what you need in the step before to get suggestions,"} or
          choose anyone below.
        </p>
      )}

      <section aria-label="More agents">
        <button type="button" className="onb-more" aria-expanded={more || !top.length} onClick={() => setMore(!more)}>
          <span className="onb-label">More agents</span>
          <span>{more || !top.length ? "Hide" : `Show ${rest.length}`}</span>
        </button>
        {(more || !top.length) &&
          groups.map((g) => (
            <div key={g.id} className="onb-more-group">
              <small>{g.name}</small>
              <div className="onb-hires is-compact">
                {g.list.map((t) => (
                  <TemplateCard key={t.id} t={t} on={draft.picked.includes(t.id)} done={isDone(t.id)} onToggle={() => toggle(t.id)} />
                ))}
              </div>
            </div>
          ))}
      </section>
    </div>
  );
}

// --- Apps -------------------------------------------------------------------------------------

/** Apps most people link, after the ones the picked agents use. */
const COMMON_APPS = ["gmail", "googlecalendar", "slack", "notion", "github", "googledrive", "linear", "figma"];

function AppRow({ app, why, canLink, busy }: { app: App; why: string; canLink: boolean; busy: boolean }) {
  const state = app.state;
  return (
    <li className="onb-app" data-state={state}>
      <AppIcon slug={app.slug} name={app.name} size="md" />
      <span className="onb-app-text">
        <b>{app.name}</b>
        <small>
          {state === "linked"
            ? app.account
              ? `Connected as ${app.account}`
              : "Connected"
            : state === "linking"
              ? "Finish signing in in your browser…"
              : state === "error"
                ? (app.error ?? "That didn't work.")
                : why}
        </small>
      </span>
      {state === "linked" ? (
        <span className="onb-app-ok">
          <Icon name="check" size={13} />
          Connected
        </span>
      ) : state === "linking" ? (
        <button type="button" className="onb-btn is-soft" onClick={() => void appsStore.cancelLink(app.slug)}>
          Cancel
        </button>
      ) : (
        <button type="button" className="onb-btn is-soft" disabled={!canLink || busy} onClick={() => void appsStore.link(app.slug)}>
          <Icon name="link" size={13} />
          {state === "error" ? "Try again" : "Connect"}
        </button>
      )}
    </li>
  );
}

function ComposioKey() {
  const apps = useApps();
  const [key, setKey] = useState("");
  return (
    <form
      className="onb-key"
      onSubmit={(e) => {
        e.preventDefault();
        if (key.trim()) void appsStore.saveKey(key.trim()).then((ok) => ok && setKey(""));
      }}
    >
      <div>
        <b>Polly links apps through Composio</b>
        <small>Make a free account at composio.dev, copy the API key from its dashboard, and paste it here. It stays on this Mac.</small>
      </div>
      <span className="onb-key-row">
        <input type="password" autoComplete="off" spellCheck={false} value={key} placeholder="Composio API key" onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="onb-btn is-go" disabled={!key.trim() || !!apps.busy.key}>
          {apps.busy.key ? "Saving…" : "Save key"}
        </button>
      </span>
    </form>
  );
}

export function AppsStep({ draft, templates }: { draft: Draft; templates: Template[] }) {
  const apps = useApps();
  const names = useMemo(() => new Map((LOCAL_CATALOG.apps ?? []).map((a) => [a.slug, a.name])), []);
  const wanted = suggestedApps(draft.picked, templates);
  const list = [...new Set([...wanted, ...COMMON_APPS])].slice(0, 10);
  const why = (slug: string): string => {
    const users = draft.picked.map((id) => templates.find((t) => t.id === id)).filter((t): t is Template => !!t && t.apps.some((a) => a.app === slug));
    if (!users.length) return "Popular with agents";
    const reason = users[0].apps.find((a) => a.app === slug)?.why ?? "";
    return `${users.map((u) => u.name).join(" and ")}: ${reason}`;
  };
  const appOf = (slug: string): App =>
    apps.apps.find((a) => a.slug === slug) ?? {
      slug,
      name: names.get(slug) ?? slug,
      state: "not_linked",
      account: null,
      error: null,
      linkUrl: null,
      opened: false,
    };
  const offline = apps.status === "offline" || apps.status === "error";
  const canLink = !!apps.settings?.hasKey || !!apps.settings?.fake;

  return (
    <div className="onb-body">
      {offline ? (
        <p className="onb-note">Polly's backend is not answering about apps right now. You can connect them later in Settings › Connections.</p>
      ) : (
        apps.settings && !canLink && <ComposioKey />
      )}
      <ul className="onb-apps" aria-busy={apps.status === "loading" || undefined}>
        {list.map((slug) => (
          <AppRow key={slug} app={appOf(slug)} why={why(slug)} canLink={canLink} busy={!!apps.busy[slug]} />
        ))}
      </ul>
      {apps.notice && <p className="onb-note is-bad">{apps.notice}</p>}
      <p className="onb-fine">
        An agent asks you before it uses an app the first time, and every time before it sends or deletes anything. Skip this and agents will ask when they need
        an app.
      </p>
    </div>
  );
}

// --- House rules ------------------------------------------------------------------------------

export function RulesStep({ draft, set }: StepProps) {
  return (
    <div className="onb-body">
      <section className="onb-section">
        <span className="onb-label">How agents answer you</span>
        <AnswerForm display={false} />
      </section>
      <RulesField draft={draft} set={set} />
    </div>
  );
}

/** The rules every agent follows, with ideas a tap adds. */
export function RulesField({ draft, set }: StepProps) {
  return (
    <div className="onb-section">
      <label className="onb-field">
        <span>
          Rules for every agent <small>One per line</small>
        </span>
        <textarea
          rows={4}
          maxLength={2000}
          value={draft.rules}
          placeholder="Ask before sending anything in my name."
          onChange={(e) => set({ rules: e.target.value })}
        />
      </label>
      <div className="onb-chips is-ideas" aria-label="Ideas">
        {RULE_IDEAS.map((r) => (
          <button
            key={r}
            type="button"
            className="onb-chip"
            aria-pressed={hasRule(draft.rules, r)}
            disabled={hasRule(draft.rules, r)}
            onClick={() => set({ rules: addRule(draft.rules, r) })}
          >
            <Icon name={hasRule(draft.rules, r) ? "check" : "plus"} size={13} />
            {r}
          </button>
        ))}
      </div>
    </div>
  );
}

// --- First ask --------------------------------------------------------------------------------

export function StartStep({ draft, set, templates, again = false }: StepProps & { templates: Template[]; again?: boolean }) {
  const ideas = firstAsks(draft.picked, draft.focus, templates);
  return (
    <div className="onb-body">
      <div className="onb-ideas">
        {ideas.map((idea) => (
          <button key={idea} type="button" className="onb-idea" aria-pressed={draft.ask === idea} onClick={() => set({ ask: draft.ask === idea ? "" : idea })}>
            <Icon name="spark" size={15} />
            <span>{idea}</span>
          </button>
        ))}
      </div>
      <label className="onb-field onb-ask">
        <span>
          Or in your own words <small>Optional</small>
        </span>
        <textarea
          rows={3}
          maxLength={2000}
          value={draft.ask}
          placeholder="Tell the Chief of Staff what to work on first…"
          onChange={(e) => set({ ask: e.target.value })}
        />
      </label>
      {!again && (
        <div className="onb-flyin">
          <Banner banner={{ color: "purple", pattern: "waves" }} seed="fly-in" cell={4} className="onb-flyin-art" />
          <span>
            <b>Next: the fly-in</b>
            <small>The camera flies down to you at the HQ. Walk with WASD, press Tab for the tablet and M for the map.</small>
          </span>
        </div>
      )}
    </div>
  );
}
