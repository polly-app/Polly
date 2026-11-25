// The title screen over the live flythrough: the name, one line on what Polly is, and Enter.
// After Enter the button gives way to a loading bar that follows the real work: files still
// downloading, the player's character, and compiling the scene's materials. When all of it is
// done the menu fades and the camera flies down to the player.

import { useProgress } from "@react-three/drei";
import { useEffect, useRef, useState } from "react";
import { useAgentStore } from "../agents/agentStore";
import { useAvailability } from "../explore/mode";
import { Onboarding } from "../onboarding/Onboarding";
import { introFade } from "./fade";
import { introStore, useIntro, useIntroSetup, useIntroWarm } from "./introStore";
import "./intro.css";

/** The shortest the bar takes, so a warm start still reads as a deliberate step. */
const MIN_LOAD_MS = 900;
/** How long the menu takes to fade once the camera starts down. */
const FADE_OUT_MS = 750;

function useLoadTarget(): { value: number; step: string } {
  const { active, loaded, total } = useProgress();
  const availability = useAvailability();
  const warm = useIntroWarm();
  const files = total === 0 ? 1 : active ? loaded / total : 1;
  const character = availability !== "loading";
  const value = 0.6 * files + 0.2 * (character ? 1 : 0) + 0.2 * (warm ? 1 : 0);
  const step = files < 1 ? "Loading the world" : !character ? "Getting you ready" : !warm ? "Preparing the office" : "Ready";
  return { value, step };
}

function LoadingBar() {
  const target = useLoadTarget();
  const targetRef = useRef(target.value);
  targetRef.current = target.value;
  const [shown, setShown] = useState(0);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t0 = performance.now();
    let value = 0;
    let raf = 0;
    let doneAt = 0;
    const tick = (now: number) => {
      // The bar never goes back, eases toward the real progress, and is paced by MIN_LOAD_MS.
      const paced = Math.min(targetRef.current, (now - t0) / MIN_LOAD_MS);
      value += (Math.max(value, paced) - value) * 0.14;
      if (paced >= 1 && value > 0.995) value = 1;
      if (bar.current) bar.current.style.transform = `scaleX(${value.toFixed(4)})`;
      setShown((prev) => (Math.round(value * 100) === prev ? prev : Math.round(value * 100)));
      if (value >= 1) {
        // Let one more frame render at full before handing over.
        if (!doneAt) doneAt = now;
        if (now - doneAt > 120) {
          introStore.enter();
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="intro-load" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown} aria-label="Loading the office">
      <div className="intro-load-row">
        <span>{target.step}</span>
        <span className="intro-load-pct">{shown}%</span>
      </div>
      <div className="intro-load-track">
        <div className="intro-load-fill" ref={bar} />
      </div>
    </div>
  );
}

export function IntroOverlay() {
  const phase = useIntro();
  const setupStep = useIntroSetup();
  const { connection, setup } = useAgentStore();
  const [gone, setGone] = useState(phase === "done");

  // A new office (its backend has never been through setup) sets up first; the built-in demo,
  // with no backend, goes straight in.
  const firstRun = connection === "connected" && !!setup && !setup.setupDone;
  useEffect(() => {
    if (phase !== "menu") return;
    if (firstRun && introStore.setup() === "none") introStore.setSetup("needed");
    if (!firstRun && introStore.setup() === "needed") introStore.setSetup("none");
  }, [firstRun, phase]);

  // Entering: fade out while the camera flies in, then step aside.
  useEffect(() => {
    if (phase !== "entering") return;
    introFade.set(0);
    const t = setTimeout(() => {
      introStore.finish();
      setGone(true);
    }, FADE_OUT_MS);
    return () => clearTimeout(t);
  }, [phase]);

  if (gone || phase === "done") return null;
  return (
    <div className="intro" data-phase={phase}>
      <div className="intro-fade" ref={introFade.attach} aria-hidden />
      <div className="intro-scrim" aria-hidden data-setup={setupStep === "open" || undefined} />
      {setupStep === "open" && phase === "menu" && <Onboarding />}
      <div className="intro-panel" hidden={setupStep === "open" && phase === "menu"}>
        <img className="intro-logo" src="./brand/app-icon.png" alt="Polly" draggable={false} />
        <h1 className="intro-title">Your agents. Your office. You're the boss.</h1>
        <p className="intro-lede">
          A 3D office where your AI agents work. Talk to any of them, see what they're building, and coordinate
          every team from the floor.
        </p>
        <div className="intro-actions">
          {phase === "menu" ? (
            <button type="button" className="intro-enter" onClick={() => introStore.start()} autoFocus>
              {setupStep === "needed" ? "Set up your office" : "Enter office"}
              <kbd>↵</kbd>
            </button>
          ) : (
            <LoadingBar />
          )}
        </div>
      </div>
    </div>
  );
}
