// How agents answer, for the whole office: in simple or technical words, short or detailed (both
// told to every agent), and whether the chat shows the steps and the thinking under a reply once
// it is done (the chat's alone). A sample reply shows what the choice reads like.

import { useEffect, useState } from "react";
import { agentStore, useAgentStore } from "../agents/agentStore";
import type { AnswerStyle } from "../agents/types";
import "./harness.css";

const DEFAULT: AnswerStyle = { words: "simple", length: "balanced", steps: true, thinking: true };

/** The office's answer style, or the defaults before the backend has said (and in the demo). */
export function useAnswerStyle(): AnswerStyle {
  return useAgentStore().answers ?? DEFAULT;
}

const SAMPLE: Record<AnswerStyle["words"], Record<AnswerStyle["length"], string>> = {
  simple: {
    short: "The sign-up page works again. Try it now; nothing else for you to do.",
    balanced: "The sign-up page works again. A setting had been switched off by mistake, so new people could not finish signing up. I switched it back on and tried it myself.",
    detailed:
      "The sign-up page works again. A setting had been switched off by mistake, so new people could not finish signing up. I switched it back on, signed up with a test account to be sure, and checked that the welcome email arrives. You might want to tell the two people who wrote in yesterday that it is fixed.",
  },
  technical: {
    short: "Fixed: `SIGNUP_ENABLED` was false in `config/prod.env`. Set it to true and redeployed.",
    balanced: "Fixed: `SIGNUP_ENABLED` was false in `config/prod.env` after Tuesday's deploy, so `POST /signup` returned 403. Set it to true, redeployed, and the e2e sign-up test passes.",
    detailed:
      "Fixed: `SIGNUP_ENABLED` was false in `config/prod.env` after Tuesday's deploy (commit `a41c9e2`), so `POST /signup` returned 403. Set it to true and redeployed; `pnpm test:e2e signup` passes and the welcome mail is queued. Worth adding a check in CI so the flag can't ship off again.",
  },
};

/** `code` in backticks as code. */
function ticks(text: string) {
  return text.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
}

function Seg<T extends string>({ value, options, label, onChange }: { value: T; options: [T, string][]; label: string; onChange(v: T): void }) {
  return (
    <span className="hs-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} tabIndex={-1} onClick={() => v !== value && onChange(v)}>
          {text}
        </button>
      ))}
    </span>
  );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange(v: boolean): void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} tabIndex={-1} className="hs-switch" onClick={() => onChange(!on)} />;
}

export function AnswerForm({ display = true }: { display?: boolean }) {
  const { connection } = useAgentStore();
  const style = useAnswerStyle();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (connection === "connected") void agentStore.loadAnswers();
  }, [connection]);
  const live = connection === "connected";
  const change = (patch: Partial<AnswerStyle>) => {
    setProblem("");
    agentStore.saveAnswers(patch).catch((e: unknown) => setProblem(e instanceof Error ? e.message : "That was not saved."));
  };

  return (
    <div className="hs-block" aria-disabled={!live || undefined}>
      <div className="hs-fields">
        <div className="hs-field">
          <span>
            <b>Words</b>
            <small>Simple: what happened and what to do. Technical: with paths, commands and details.</small>
          </span>
          <Seg
            label="Words"
            value={style.words}
            options={[
              ["simple", "Simple"],
              ["technical", "Technical"],
            ]}
            onChange={(words) => change({ words })}
          />
        </div>
        <div className="hs-field">
          <span>
            <b>Length</b>
            <small>How much agents say. The answer always comes first.</small>
          </span>
          <Seg
            label="Length"
            value={style.length}
            options={[
              ["short", "Short"],
              ["balanced", "Balanced"],
              ["detailed", "Detailed"],
            ]}
            onChange={(length) => change({ length })}
          />
        </div>
        {display && (
          <>
            <div className="hs-field">
              <span>
                <b>Steps under each reply</b>
                <small>The tools an agent used, once it is done. While it works you always see what it is doing.</small>
              </span>
              <Switch on={style.steps} label="Steps under each reply" onChange={(steps) => change({ steps })} />
            </div>
            <div className="hs-field">
              <span>
                <b>Thinking</b>
                <small>What an agent thought through before answering, when its harness shares it.</small>
              </span>
              <Switch on={style.thinking} label="Thinking" onChange={(thinking) => change({ thinking })} />
            </div>
          </>
        )}
      </div>
      <p className="hs-sample">
        <span>A reply might read</span>
        {ticks(SAMPLE[style.words][style.length])}
      </p>
      {!live && <p className="hs-help">Connect Polly's backend to change how agents answer. This is the built-in demo.</p>}
      {problem && <p className="hs-note is-bad">{problem}</p>}
    </div>
  );
}
