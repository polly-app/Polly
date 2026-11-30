// "Ready": the world is mounted (the Explorer marked explore mode ready), the title screen is
// done (finished or skipped with ?skipIntro) and the office canvas is on the page.

import { modeStore } from "../explore/mode";
import { introStore } from "../intro/introStore";
import { officeRoot } from "./canvas";

export const isReady = (): boolean => modeStore.availability() === "ready" && introStore.get() === "done" && officeRoot() !== null;

/** Resolves once ready; rejects after `timeoutMs` with what it was still waiting for. */
export function whenReady(timeoutMs = 60_000): Promise<true> {
  if (isReady()) return Promise.resolve(true);
  return new Promise((resolve, reject) => {
    const check = () => {
      if (!isReady()) return;
      stop();
      resolve(true);
    };
    const offs = [modeStore.subscribe(check), introStore.subscribe(check)];
    // The canvas has no store to subscribe to: look again now and then.
    const poll = setInterval(check, 250);
    const timer = setTimeout(() => {
      stop();
      const waiting = [modeStore.availability() !== "ready" && `the world (${modeStore.availability()})`, introStore.get() !== "done" && `the title screen (${introStore.get()}; add ?skipIntro)`, !officeRoot() && "the canvas"].filter(Boolean);
      reject(new Error(`Not ready after ${timeoutMs} ms: waiting for ${waiting.join(", ")}.`));
    }, timeoutMs);
    const stop = () => {
      offs.forEach((off) => off());
      clearInterval(poll);
      clearTimeout(timer);
    };
  });
}
