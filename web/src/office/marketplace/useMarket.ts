// The marketplace's data for the screens: the catalog (the backend's, or the copy shipped with the
// page for the first paint and the demo), the apps and their link state, and the harnesses.

import { useEffect, useState } from "react";
import type { HarnessStatus } from "../agents/types";
import type { App } from "../apps/types";
import type { Agent } from "../hub/contract";
import { hubStore, useHub } from "../hub/hubStore";
import raw from "./catalog.json";
import type { Catalog, Template } from "./types";

export const LOCAL_CATALOG = raw as unknown as Catalog;

/** Re-runs `load` whenever the tablet's source changes (demo to backend). */
function useFromSource<T>(initial: T, path: string): T {
  const { status } = useHub();
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    if (status.source === "connecting") return;
    let live = true;
    hubStore.request<T>("GET", path).then(
      (v) => live && setValue(v),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [status.source, path]);
  return value;
}

export function useCatalog(): Catalog {
  const catalog = useFromSource<Catalog>(LOCAL_CATALOG, "/marketplace");
  return { ...catalog, apps: catalog.apps ?? LOCAL_CATALOG.apps };
}

/** Every app by slug, with whether it is linked. */
export function useApps(): Record<string, App> {
  const list = useFromSource<App[]>([], "/apps");
  const out: Record<string, App> = {};
  for (const a of LOCAL_CATALOG.apps ?? []) out[a.slug] = { slug: a.slug, name: a.name, state: "not_linked", account: null, error: null, linkUrl: null, opened: false };
  for (const a of list) out[a.slug] = a;
  return out;
}

export function useHarnesses(): HarnessStatus[] {
  return useFromSource<HarnessStatus[]>([], "/harnesses");
}

/** The agents hired from each template. */
export function hiredFrom(agents: readonly Agent[]): Record<string, Agent[]> {
  const out: Record<string, Agent[]> = {};
  for (const a of agents) if (a.templateId) (out[a.templateId] ??= []).push(a);
  return out;
}

export const templateOf = (agent: Agent, catalog: Catalog = LOCAL_CATALOG): Template | undefined =>
  agent.templateId ? catalog.templates.find((t) => t.id === agent.templateId) : undefined;
