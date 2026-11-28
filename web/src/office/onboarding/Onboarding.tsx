// The office's first-run setup, over the title film. Three columns in one sheet:
//
//   rail     every step with the answer given under it (a step reached can be opened again),
//            how many are left, and the Chief of Staff saying what this step is for
//   step     the question, its answers, and Continue (Enter)
//   preview  the office as it is being set up: your badge, the people, the harness, the apps
//            and the rules, filling in as you answer
//
// The steps: about you (name, what agents call you, what you do), your character (which also
// changes who steps off the helicopter in the film), what you need help with, the harness (choose,
// sign in, model), first hires (suggested from what you need), apps (the ones those agents use),
// house rules (how agents answer, and rules for everyone), Polly in the notch (the desktop
// companion: what it does, the switch with its consent, and what macOS must allow), and a first ask for the Chief of Staff,
// sent as you walk in. Everything saves as it goes; "Set up later" opens the office at any step.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { agentStore, useAgentStore } from "../agents/agentStore";
import type { Profile } from "../agents/types";
import { INSTALLED_AVATARS, avatarById } from "../characters/catalog";
import { characterStore, useCharacterState } from "../characters/store";
import { useOfficeHarness } from "../harness/HarnessForm";
import { introStore } from "../intro/introStore";
import { LOCAL_CATALOG } from "../marketplace/useMarket";
import type { Hired } from "../marketplace/types";
import { useApps } from "../apps/appsStore";
import { Face } from "../hub/Face";
import { CompanionStep } from "./CompanionStep";
import { Icon } from "./icons";
import { FOCUSES, STEP_NAMES, STEPS, type Step, WORKS, firstName, focusOf, joinNames, localTimeZone, suggestedHires, workOf } from "./plan";
import { Preview } from "./Preview";
import { useOfficeStaff } from "./staff";
import { AppsStep, FocusStep, HarnessStep, type HarnessPart, LookStep, RulesStep, StartStep, TeamStep, YouStep } from "./steps";
import "../hub/hub.css";
import "../apps/apps.css";
import "../ui/puffy.css";
import "./onboarding.css";

export type Draft = {
  name: string;
  callMe: string;
  /** A WORKS id, "other" (then `workOther`), or "". */
  work: string;
  workOther: string;
  /** FOCUSES ids, in the order picked. */
  focus: string[];
  about: string;
  rules: string;
  avatar: string;
  /** Templates ticked to hire. */
  picked: string[];
  ask: string;
};

export type SetDraft = (patch: Partial<Draft>) => void;

const TEMPLATES = LOCAL_CATALOG.templates;

export function fromProfile(p: Profile | null | undefined, avatar: string): Draft {
  const work = p?.work ? (WORKS.find((w) => w.name === p.work)?.id ?? "other") : "";
  return {
    name: p?.name ?? "",
    callMe: p?.callMe ?? "",
    work,
    workOther: work === "other" ? (p?.work ?? "") : "",
    focus: (p?.focus ?? []).map((n) => FOCUSES.find((f) => f.name === n)?.id).filter((x): x is string => !!x),
    about: p?.about ?? "",
    rules: p?.rules ?? "",
    avatar: p?.avatar || avatar,
    picked: [],
    ask: "",
  };
}

export const workName = (d: Draft): string => (d.work === "other" ? d.workOther.trim() : (workOf(d.work)?.name ?? ""));

/** The profile as the draft has it, for saving (what agents are called falls back to the first name). */
export const profilePatch = (d: Draft): Partial<Profile> => ({
  name: d.name.trim(),
  callMe: d.callMe.trim() || firstName(d.name),
  work: workName(d),
  focus: d.focus.map((id) => focusOf(id)?.name ?? id),
  about: d.about.trim(),
  rules: d.rules.trim(),
  avatar: d.avatar,
});

/**
 * `onClose`: the setup was opened again from Settings, over the office. It closes instead of
 * starting the fly-in, and its last button says so.
 */
export function Onboarding({ onClose }: { onClose?: () => void } = {}) {
  const again = !!onClose;
  const { profile, agents } = useAgentStore();
  const { user } = useCharacterState();
  const { setup, harness } = useOfficeHarness();
  const staff = useOfficeStaff();
  const apps = useApps();
  const [draft, setDraftState] = useState<Draft>(() => fromProfile(profile, user.avatar));
  const [step, setStep] = useState<Step>("you");
  // Opened again, every step can be opened from the rail at once.
  const [reached, setReached] = useState(again ? STEPS.length - 1 : 0);
  const [part, setPart] = useState<HarnessPart>("choose");
  const [checked, setChecked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [hired, setHired] = useState<Record<string, string>>({});
  const [leaving, setLeaving] = useState(false);
  const [companionOn, setCompanionOn] = useState<boolean | null>(null);
  const onCompanion = useCallback((on: boolean | null) => setCompanionOn(on), []);
  const main = useRef<HTMLDivElement>(null);
  const seeded = useRef(!!profile);
  const suggested = useRef(false);

  const set: SetDraft = (patch) => setDraftState((d) => ({ ...d, ...patch }));

  // The profile can arrive after the sheet opens: take its answers once.
  useEffect(() => {
    if (seeded.current || !profile) return;
    seeded.current = true;
    setDraftState(fromProfile(profile, user.avatar));
    if (profile.avatar && INSTALLED_AVATARS.some((a) => a.id === profile.avatar)) characterStore.updateUser({ avatar: profile.avatar });
  }, [profile, user.avatar]);

  const at = STEPS.indexOf(step);
  const call = draft.callMe.trim() || firstName(draft.name);
  const alreadyHired = staff.hiredTemplates;
  const hires = useMemo(() => suggestedHires(draft.focus, TEMPLATES, alreadyHired), [draft.focus, alreadyHired]);

  // The first time the team step opens, the suggestions come ticked (up to four).
  useEffect(() => {
    if (step !== "team" || suggested.current) return;
    suggested.current = true;
    if (!draft.picked.length) set({ picked: hires.slice(0, 4) });
  }, [step, hires, draft.picked.length]);

  const go = (next: Step) => {
    setProblem("");
    setStep(next);
    setReached((r) => Math.max(r, STEPS.indexOf(next)));
    if (next === "harness") setPart("choose");
    requestAnimationFrame(() => main.current?.querySelector<HTMLElement>(".onb-step")?.scrollTo({ top: 0 }));
  };
  const back = () => {
    if (step === "harness" && part !== "choose") return setPart(part === "model" ? "signin" : "choose");
    if (at > 0) go(STEPS[at - 1]);
  };

  const save = async (patch: Partial<Profile>): Promise<boolean> => {
    try {
      await agentStore.saveProfile(patch);
      return true;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That was not saved. Is Polly's backend running?");
      return false;
    }
  };

  const hireAll = async (): Promise<boolean> => {
    const todo = draft.picked.filter((id) => !hired[id] && !alreadyHired.has(id));
    for (const id of todo) {
      const t = TEMPLATES.find((x) => x.id === id);
      setBusy(`Hiring ${t?.name ?? "an agent"}…`);
      try {
        const out = await agentStore.request<Hired>("POST", `/marketplace/${encodeURIComponent(id)}/hire`, {});
        setHired((h) => ({ ...h, [id]: out.agent.name }));
      } catch (e) {
        setBusy("");
        setProblem(`${t?.name ?? "That agent"} could not be hired: ${e instanceof Error ? e.message : "the backend said no"}.`);
        return false;
      }
    }
    setBusy("");
    return true;
  };

  const finish = async (ask: string) => {
    setLeaving(true);
    try {
      await agentStore.saveSetup({ setupDone: true });
    } catch {
      // Not saved: the office still opens, and asks again next time.
    }
    const chief = agents.find((a) => a.role === "chief");
    if (ask.trim() && chief) agentStore.send(chief.id, ask.trim()).catch(() => undefined);
    if (onClose) onClose();
    else introStore.setupDone();
  };

  const next = async () => {
    if (busy || leaving) return;
    setProblem("");
    switch (step) {
      case "you": {
        const callMe = draft.callMe.trim() || firstName(draft.name);
        // A kind of work picked before any focus: start with its usual areas.
        if (!draft.focus.length && draft.work && draft.work !== "other") set({ focus: workOf(draft.work)?.focus ?? [] });
        if (await save({ name: draft.name.trim(), callMe, work: workName(draft), timezone: localTimeZone() })) go("look");
        return;
      }
      case "look":
        if (await save({ avatar: draft.avatar })) go("focus");
        return;
      case "focus":
        if (await save({ focus: draft.focus.map((id) => focusOf(id)?.name ?? id), about: draft.about.trim() })) go("harness");
        return;
      case "harness":
        if (part === "choose") return setPart("signin");
        if (part === "signin") return setPart("model");
        return go("team");
      case "team":
        if (await hireAll()) go("apps");
        return;
      case "apps":
        return go("rules");
      case "rules":
        if (await save({ rules: draft.rules.trim() })) go("companion");
        return;
      case "companion":
        return go("start");
      case "start":
        return void finish(draft.ask);
    }
  };

  const canGo = (() => {
    if (!setup) return false;
    if (step === "you") return !!draft.name.trim() && (draft.work !== "other" || !!draft.workOther.trim());
    if (step === "harness" && part === "signin") return setup.auth !== "key" || setup.ready;
    return true;
  })();

  const goLabel = (() => {
    if (step === "harness" && part === "model" && checked === false) return "Continue anyway";
    if (step === "team") {
      const n = draft.picked.filter((id) => !hired[id] && !alreadyHired.has(id)).length;
      return n ? `Hire ${n === 1 ? "1 agent" : `${n} agents`}` : "Continue";
    }
    if (step === "start") return again ? (draft.ask.trim() ? "Send and finish" : "Finish") : draft.ask.trim() ? "Send and enter office" : "Enter office";
    return "Continue";
  })();

  // Enter presses the step's main button, except in a box of text that takes new lines, a button or
  // a link; Esc closes a setup opened again. The intro's key guard hands these over (it keeps every
  // key from the world while the sheet is open), so they are read from the window, not React.
  const latest = useRef({ next, canGo, onClose });
  latest.current = { next, canGo, onClose };
  useEffect(() => {
    introStore.setSheetKeys((e) => {
      if (e.code === "Escape" && latest.current.onClose) return latest.current.onClose();
      if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.defaultPrevented) return;
      const el = e.target as HTMLElement;
      if (!main.current?.contains(el) && el !== document.body) return;
      // A picked choice (a radio tile) takes no Enter of its own: Enter goes on, as in a form.
      if (!el.closest("[role='radio']") && el.closest("textarea, button, a, select")) return;
      e.preventDefault();
      if (latest.current.canGo) void latest.current.next();
    });
    return () => introStore.setSheetKeys(null);
  }, []);

  const hiredNames = [...Object.values(hired), ...staff.hq.filter((p) => p.templateId).map((p) => p.name)];
  const linked = apps.apps.filter((a) => a.state === "linked");
  const ruleCount = draft.rules.split("\n").filter((l) => l.trim()).length;
  const values: Record<Step, string> = {
    you: call ? `${call}${workName(draft) ? ` · ${workName(draft)}` : ""}` : "",
    look: draft.avatar ? avatarById(draft.avatar).label : "",
    focus: draft.focus.length ? joinNames(draft.focus.slice(0, 2).map((id) => focusOf(id)?.name ?? id)) + (draft.focus.length > 2 ? ` +${draft.focus.length - 2}` : "") : "",
    harness: harness?.name ?? "",
    team: hiredNames.length ? joinNames([...new Set(hiredNames)]) : reached > STEPS.indexOf("team") ? "Later" : "",
    apps: linked.length ? `${linked.length} connected` : reached > STEPS.indexOf("apps") ? "Later" : "",
    rules: ruleCount ? `${ruleCount} ${ruleCount === 1 ? "rule" : "rules"}` : reached > STEPS.indexOf("rules") ? "None yet" : "",
    companion: companionOn ? "On" : reached > STEPS.indexOf("companion") ? "Later" : "",
    start: "",
  };

  const says: Record<Step, string> = {
    you: "Hi, I'm your Chief of Staff. I run this office for you. First things first: what should everyone call you?",
    look: `Nice to meet you${call ? `, ${call}` : ""}. Pick how you look around here: that's you on the badge, and in the 3D office when you walk in.`,
    focus: "What should the office take off your plate? I'll find the right people for it.",
    harness: "Every agent here thinks with one harness. Pick the one you already use; you can switch any time.",
    team: `You already have me, ${joinNames(staff.hq.filter((p) => !p.templateId).map((p) => p.name)) || "a few generalists"} and the studios. Want a few specialists too?`,
    apps: "Agents only work in your apps with your say-so, and they ask before sending or deleting anything.",
    rules: "Anything everyone should always do, or never do? I'll make sure they all know.",
    companion: "One more thing: Polly also lives in your Mac's notch, outside the office. Hold Control + Fn in any app and ask it anything.",
    start: again ? `All saved${call ? `, ${call}` : ""}. Anything you want me to start on?` : `That's the office${call ? `, ${call}` : ""}. Give me something to start on while you walk in.`,
  };

  const heads: Record<Step, [string, string]> = {
    you: ["Welcome to your office", "Tell your agents who they work for. They'll use it in every chat."],
    look: ["Choose your character", "How you look in the 3D office. Your agents get the other characters."],
    focus: ["What do you want help with?", "Pick as many as you like. We'll suggest the right agents for them."],
    harness:
      part === "choose"
        ? ["Choose a harness", "The coding agent every agent in your office runs on. One for all of them."]
        : part === "signin"
          ? [`Sign in to ${harness?.name ?? "the harness"}`, harness?.account && harness.providers?.length ? "With your plan, or an API key from a provider it can think with." : "Once, on this Mac. Polly never sees the sign-in."]
          : ["Model and effort", `Auto lets ${harness?.name ?? "the harness"} choose. Polly starts it once to check the sign-in and read its models.`],
    team: ["Your first hires", "Ready-made agents with their apps and schedules set up. You can hire more from the Marketplace later."],
    apps: ["Connect your apps", "You sign in on each app's own page, so Polly never sees your password."],
    rules: ["House rules", "How agents talk to you, and what every one of them should always keep in mind."],
    companion: ["Polly in the notch", "A voice companion in your Mac's notch. It sees the app you're in, shows you where things are, and can do it for you."],
    start: again ? ["Something to start on", "The Chief of Staff starts on it and hands it to the right people."] : ["Your first ask", "The Chief of Staff starts on it while you walk in, and hands it to the right people."],
  };
  const [title, lede] = heads[step];
  const left = STEPS.length - Math.max(reached, at);

  return (
    <div className="onb pf" role="dialog" aria-label="Set up your office">
      <div className="onb-sheet">
        <aside className="onb-rail">
          <div className="onb-brand">
            <img src="./brand/app-icon.png" alt="" draggable={false} />
            <span>Set up your office</span>
          </div>
          <div className="onb-progress">
            <span>
              <b>{again ? "Change any step" : left === 0 ? "Last step" : `${left} ${left === 1 ? "step" : "steps"} left`}</b>
              <span>
                {at + 1}/{STEPS.length}
              </span>
            </span>
            <span className="onb-progress-track">
              <span style={{ width: `${((at + 1) / STEPS.length) * 100}%` }} />
            </span>
          </div>
          <ol className="onb-steps">
            {STEPS.map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  className="onb-steps-row"
                  data-state={s === step ? "on" : i < reached ? "done" : undefined}
                  disabled={i > reached || !!busy || leaving}
                  onClick={() => go(s)}
                  aria-current={s === step ? "step" : undefined}
                >
                  <span className="onb-steps-mark">{i < reached && s !== step ? <Icon name="check" size={12} /> : i + 1}</span>
                  <span className="onb-steps-text">
                    <span>{STEP_NAMES[s]}</span>
                    {i <= reached && values[s] && <small>{values[s]}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="onb-guide">
            <p key={step + (step === "harness" ? part : "")}>{says[step]}</p>
            <span className="onb-guide-who">
              {staff.chief ? <Face avatar={staff.chief.avatar} size="lg" alive /> : <img src="./brand/app-icon.png" alt="" />}
              <span>
                <b>Chief of Staff</b>
                <small>Runs the office</small>
              </span>
            </span>
          </div>
        </aside>

        <main className="onb-main" ref={main}>
          <div className="onb-step" key={step + (step === "harness" ? part : "")}>
            <header className="onb-head">
              <p className="onb-eyebrow">
                Step {at + 1} of {STEPS.length}
                {step === "harness" && <span> · {part === "choose" ? "Choose" : part === "signin" ? "Sign in" : "Model"}</span>}
              </p>
              <h1>{title}</h1>
              <p>{lede}</p>
            </header>
            {!setup ? (
              <p className="onb-wait">
                <span className="onb-spin" aria-hidden /> Asking Polly's backend…
              </p>
            ) : step === "you" ? (
              <YouStep draft={draft} set={set} />
            ) : step === "look" ? (
              <LookStep draft={draft} set={set} />
            ) : step === "focus" ? (
              <FocusStep draft={draft} set={set} />
            ) : step === "harness" ? (
              <HarnessStep part={part} onCheck={setChecked} />
            ) : step === "team" ? (
              <TeamStep draft={draft} set={set} suggested={hires} hired={hired} staff={staff} templates={TEMPLATES} />
            ) : step === "apps" ? (
              <AppsStep draft={draft} templates={TEMPLATES} />
            ) : step === "rules" ? (
              <RulesStep draft={draft} set={set} />
            ) : step === "companion" ? (
              <CompanionStep onState={onCompanion} />
            ) : (
              <StartStep draft={draft} set={set} templates={TEMPLATES} again={again} />
            )}
          </div>
          <footer className="onb-foot">
            <button type="button" className="onb-btn is-quiet" disabled={leaving} onClick={() => void finish("")}>
              {again ? "Close" : "Set up later"}
            </button>
            <span className="onb-foot-say" role="status">
              {problem ? <span className="is-bad">{problem}</span> : busy}
            </span>
            {(at > 0 || part !== "choose") && (
              <button type="button" className="onb-btn" disabled={!!busy || leaving} onClick={back}>
                Back
              </button>
            )}
            <button type="button" className="onb-btn is-go" data-enter disabled={!canGo || !!busy || leaving} onClick={() => void next()}>
              {busy ? <span className="onb-spin" aria-hidden /> : null}
              {goLabel}
              <kbd>↵</kbd>
            </button>
          </footer>
        </main>

        <Preview draft={draft} call={call} work={workName(draft)} staff={staff} hired={hired} templates={TEMPLATES} step={step} harness={harness} setup={setup} linked={linked} companionOn={companionOn} />
      </div>
    </div>
  );
}
