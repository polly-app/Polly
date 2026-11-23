import { describe, expect, it } from "vitest";
import table from "../../../../../apps/macos/PollyTests/Fixtures/hotkey_cases.json?raw";
import { initialNotch, reduceNotch } from "../../notch/reducer";
import { defaultConfig, initialHotkey, stepHotkey, type HotkeyConfig, type HotkeyInput, type HotkeyOutput } from "../hotkeyState";

type Case = { name: string; config?: HotkeyConfig; steps: HotkeyInput[]; expect: HotkeyOutput[]; phase: string };
const cases: Case[] = JSON.parse(table).cases;

function run(steps: HotkeyInput[], config: HotkeyConfig = defaultConfig) {
  let state = initialHotkey;
  const out: HotkeyOutput[] = [];
  for (const step of steps) {
    const r = stepHotkey(state, step, config);
    state = r.state;
    out.push(...r.out);
  }
  return out;
}

const ptt = { "ptt.down": "down", "ptt.up": "up", "ptt.cancel": "cancel" } as const;
function notchPhase(out: HotkeyOutput[]) {
  let s = initialNotch;
  for (const o of out) if (o in ptt) s = reduceNotch(s, { type: "companion.ptt", action: ptt[o as keyof typeof ptt] });
  return s.phase;
}

describe("hotkey cases shared with the Swift HotkeyState", () => {
  it("has the table", () => expect(cases.length).toBeGreaterThan(40));
  for (const c of cases) {
    it(c.name, () => {
      const out = run(c.steps, c.config);
      expect(out).toEqual(c.expect);
      expect(notchPhase(out)).toBe(c.phase);
    });
  }

  it("the mic never starts without a listening turn, and every start is stopped or still listening", () => {
    for (const c of cases) {
      const out = run(c.steps, c.config);
      const starts = out.filter((o) => o === "mic.start").length;
      const stops = out.filter((o) => o === "mic.stop").length;
      expect(starts - stops === 0 || starts - stops === 1).toBe(true);
      expect(out.filter((o) => o === "ptt.down").length).toBe(starts);
    }
  });

  it("does not change its input state", () => {
    const before = JSON.stringify(initialHotkey);
    stepHotkey(initialHotkey, { t: 0, flags: ["control", "fn"] });
    expect(JSON.stringify(initialHotkey)).toBe(before);
  });
});

