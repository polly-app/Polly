// The office's first-run setup, on the title screen: which harness runs every agent, how it
// signs in, its model and effort (Auto by default), and how agents answer. Each step saves as
// it goes; the last marks the setup done and goes on into the office. "Set up later" does the
// same and leaves the rest to Settings.

import { useState } from "react";
import { agentStore } from "../agents/agentStore";
import { HarnessLogo } from "../agents/HarnessLogo";
import { introStore } from "../intro/introStore";
import { AnswerForm } from "./AnswerForm";
import { HarnessChoices, ModelEffort, SignIn, useOfficeHarness } from "./HarnessForm";
import "../ui/puffy.css";
import "./onboarding.css";

type Step = "harness" | "signin" | "model" | "answers";
const STEPS: Step[] = ["harness", "signin", "model", "answers"];

export function Onboarding() {
  const { setup, harness } = useOfficeHarness();
  const [step, setStep] = useState<Step>("harness");
  const [checked, setChecked] = useState<boolean | null>(null);
  const [leaving, setLeaving] = useState(false);
  const at = STEPS.indexOf(step);
  const name = harness?.name ?? "the harness";

  const finish = async () => {
    setLeaving(true);
    try {
      await agentStore.saveSetup({ setupDone: true });
    } catch {
      // Not saved: the office still opens, and asks again next time.
    }
    introStore.setupDone();
  };

  const heads: Record<Step, [string, string]> = {
    harness: ["Choose a harness", "The coding agent every agent in your office runs on. One for all of them; you can switch later in Settings."],
    signin: [`Sign in to ${name}`, harness?.account && harness.providers?.length ? "With your plan, or an API key from a provider it can think with." : "Once, on this Mac. Polly never sees the sign-in."],
    model: ["Model and effort", `Auto lets ${name} choose, the way it does on its own. Polly starts it once to check the sign-in and read its models.`],
    answers: ["How agents answer you", "For every agent. You can change it any time in Settings."],
  };
  const [title, lede] = heads[step];
  const canGo = step !== "signin" || !setup || setup.auth !== "key" || setup.ready;

  return (
    <div className="ob pf" role="dialog" aria-label="Set up your office">
      <header className="ob-head">
        <div className="ob-brand">
          {harness && step !== "harness" ? <HarnessLogo id={harness.id} name={harness.name} size={22} /> : <img src="./brand/app-icon.png" alt="" draggable={false} />}
          <span>Set up your office</span>
          <span className="ob-count">
            Step {at + 1} of {STEPS.length}
          </span>
        </div>
        <div className="ob-progress" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s} data-on={i <= at || undefined} />
          ))}
        </div>
        <h2>{title}</h2>
        <p>{lede}</p>
      </header>

      <div className="ob-body">
        {!setup ? (
          <p className="hs-note">
            <span className="hs-spin" aria-hidden /> Asking Polly's backend…
          </p>
        ) : step === "harness" ? (
          <HarnessChoices />
        ) : step === "signin" ? (
          <SignIn />
        ) : step === "model" ? (
          <ModelEffort autoCheck onCheck={setChecked} />
        ) : (
          <AnswerForm display={false} />
        )}
      </div>

      <footer className="ob-foot">
        <button type="button" className="hs-btn is-quiet" disabled={leaving} onClick={() => void finish()}>
          Set up later
        </button>
        <span className="ob-foot-end">
          {at > 0 && (
            <button type="button" className="hs-btn" disabled={leaving} onClick={() => setStep(STEPS[at - 1])}>
              Back
            </button>
          )}
          {step === "answers" ? (
            <button type="button" className="hs-btn is-go ob-go" disabled={leaving} onClick={() => void finish()}>
              Enter office
            </button>
          ) : (
            <button
              type="button"
              className="hs-btn is-go ob-go"
              disabled={!setup || !canGo}
              title={canGo ? undefined : "Save a key first"}
              onClick={() => setStep(STEPS[at + 1])}
            >
              {step === "model" && checked === false ? "Continue anyway" : "Continue"}
            </button>
          )}
        </span>
      </footer>
    </div>
  );
}
