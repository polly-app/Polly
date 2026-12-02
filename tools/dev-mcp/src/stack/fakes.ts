// The backend's stand-ins (`#tech`): all on by default, off only by name (requirements 2.3, 2.4).

import { DevError } from "../run.ts";

export const FAKES = {
  POLLY_PRACTICE_HARNESS: { alias: "practice", real: "real agent harnesses (Claude Code, Kiro, Codex over ACP, on your own accounts)" },
  POLLY_VOICE_FAKE: { alias: "voice", real: "Gemini Live voice (POLLY_GEMINI_API_KEY or the tablet's key)" },
  POLLY_SANDBOX_FAKE: { alias: "sandbox", real: "Daytona sandboxes (DAYTONA_API_KEY)" },
  POLLY_APPS_FAKE: { alias: "apps", real: "Composio apps (COMPOSIO_API_KEY)" },
  POLLY_IMAGES_FAKE: { alias: "images", real: "the Gemini image model (POLLY_IMAGES_MODEL)" },
  POLLY_COMPANION_FAKE: { alias: "companion", real: "the companion's Gemini models (Live, locate, explain, suggest)" },
  POLLY_LOCAL_FAKE: { alias: "local", real: "Private Intelligence's local models on MLX and the user's own Mail, Messages, Notes, Calendar and files" },
} as const;

export type FakeName = keyof typeof FAKES;
export const FAKE_NAMES = Object.keys(FAKES) as FakeName[];

/** `POLLY_VOICE_FAKE`, `voice_fake`, or the alias `voice` all name the same fake. */
export function resolveFakeName(name: string): FakeName {
  const n = name.trim().toUpperCase();
  for (const f of FAKE_NAMES) {
    if (f === n || f === `POLLY_${n}` || FAKES[f].alias.toUpperCase() === n) return f;
  }
  const names = FAKE_NAMES.map((f) => `${f} (${FAKES[f].alias})`).join(", ");
  throw new DevError(`"${name}" is not a fake. Fakes: ${names}.`);
}

export type FakesPlan = {
  on: FakeName[];
  off: FakeName[];
  /** What the backend talks to for real now, one line per fake that is off. */
  realServices: string[];
};

export function planFakes(off: string[] = []): FakesPlan {
  const offSet = new Set(off.map(resolveFakeName));
  const offList = FAKE_NAMES.filter((f) => offSet.has(f));
  return { on: FAKE_NAMES.filter((f) => !offSet.has(f)), off: offList, realServices: offList.map((f) => FAKES[f].real) };
}

/**
 * Why turning these fakes off is refused, or null when it is allowed. A polly-dev started with
 * `POLLY_DEV_FAKES_ONLY=1` (the custom agents in `.kiro/agents/` start it that way) keeps every
 * fake on unless the owner also set `POLLY_DEV_ALLOW_REAL=1`. Every stack start goes through this,
 * stack_up and scenario_run alike. The agent cannot change either value: they come from its config.
 */
export function realRunRefusal(off: FakeName[], env: NodeJS.ProcessEnv): string | null {
  if (!off.length || env.POLLY_DEV_FAKES_ONLY !== "1" || env.POLLY_DEV_ALLOW_REAL === "1") return null;
  return `Turning off ${off.map((f) => FAKES[f].alias).join(", ")} would use real accounts (${off.map((f) => FAKES[f].real).join("; ")}). This polly-dev keeps every fake on. If the owner wants a real run, they start the agent with POLLY_DEV_ALLOW_REAL=1.`;
}

/** `base` with each fake on set to `1` and each fake off removed (so an inherited `=1` cannot keep it on). */
export function fakesEnv(plan: FakesPlan, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...base };
  for (const f of plan.on) env[f] = "1";
  for (const f of plan.off) delete env[f];
  // The practice fake only lists the practice harness; the office, the Chief and the companion's
  // brain would still default to a real one (Claude Code). Point all three at it.
  if (plan.on.includes("POLLY_PRACTICE_HARNESS")) {
    for (const k of ["POLLY_DEFAULT_HARNESS", "POLLY_CHIEF_HARNESS", "POLLY_COMPANION_HARNESS"]) {
      env[k] = "practice";
    }
  }
  return env;
}
