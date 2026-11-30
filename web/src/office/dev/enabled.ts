// Whether the dev page hook (`install.ts`) loads: `?dev` in the URL, and a dev server build or a
// build made with VITE_POLLY_DEV_HOOK=1. Kept tiny: main.tsx imports it in every build.

export type HookEnv = { DEV?: boolean; VITE_POLLY_DEV_HOOK?: string };

/** Pure: the rule, for tests. */
export function devHookAllowed(search: string, env: HookEnv): boolean {
  if (!new URLSearchParams(search).has("dev")) return false;
  return env.DEV === true || env.VITE_POLLY_DEV_HOOK === "1";
}

export const devHookEnabled = (): boolean =>
  typeof window !== "undefined" && devHookAllowed(window.location.search, { DEV: import.meta.env.DEV, VITE_POLLY_DEV_HOOK: import.meta.env.VITE_POLLY_DEV_HOOK as string | undefined });
