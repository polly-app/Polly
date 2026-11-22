// The office's harness setup in words: one line for cards and headers, choice names, the
// account's name. Pure, so it runs in tests.

import type { ConfigChoice, HarnessSetup, HarnessStatus } from "../agents/types";

export const AUTO = "auto";

/** The account's name without its plans: "Claude plan" from "Claude plan: Pro, Max...". */
export function accountName(h: HarnessStatus | null): string {
  return (h?.account ?? "").split(":")[0] || "Its own account";
}
export function accountPlans(h: HarnessStatus | null): string {
  return (h?.account ?? "").split(":")[1]?.trim() ?? "";
}

export function choiceName(choices: readonly ConfigChoice[] | null | undefined, value: string): string {
  if (value === AUTO) return "Auto";
  return choices?.find((c) => c.value === value)?.name ?? value;
}

/** One line on the setup: "Claude plan · Auto model · Auto effort". */
export function setupLine(setup: HarnessSetup, h: HarnessStatus | null): string {
  const signIn = setup.auth === "key" ? `${h?.providers?.find((p) => p.id === setup.provider)?.name ?? "API"} key` : accountName(h);
  const model = setup.model === AUTO ? "Auto model" : choiceName(setup.models, setup.model);
  const effort = setup.efforts.length === 0 && setup.effort === AUTO ? "" : setup.effort === AUTO ? "Auto effort" : `${choiceName(setup.efforts, setup.effort)} effort`;
  return [signIn, model, effort].filter(Boolean).join(" · ");
}
