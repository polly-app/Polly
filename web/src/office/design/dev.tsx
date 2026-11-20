// A page for working on the design editor alone, with the demo design API (no backend):
// `pnpm dev`, then /design-dev.html (?item=demo-design-2 for the dashboard, -3 for checkout).
// Send back copies the file to a new version and lets the stand-in agent make a few edits.

import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Item } from "../departments/types";
import { createDemoDesignApi } from "./demoDesignApi";
import { DesignEditor } from "./DesignEditor";
import type { Author } from "../../shared/design/types";
import "../../shared/base.css";

const api = createDemoDesignApi();

/** Portraits for the demo's agents (the office passes its own). */
const AVATARS: Record<string, string> = { Mira: "Business_Female_02", Nova: "Business_Female_03", Kai: "Business_Male_03" };
const avatarOf = (by: Author) => AVATARS[by.name.split(" ")[0]];
// For trying things from the console: the demo API.
(window as unknown as { designDemo: typeof api }).designDemo = api;

const BRIEFS: Record<string, string> = {
  "demo-design-1": "Onboarding for a meditation app, iOS, 3 screens",
  "demo-design-2": "Dashboard for a billing SaaS, desktop",
  "demo-design-3": "Mobile checkout for a clothing shop",
};

function item(id: string, version: number, base: string): Item {
  const now = Date.now() / 1000;
  return {
    id,
    jobId: "demo-job",
    departmentId: "demo-ui",
    kind: "design",
    brief: BRIEFS[base] ?? "A new design",
    group: "",
    version,
    versionOf: version > 1 ? base : null,
    file: `items/${id}/design.json`,
    state: "review",
    comment: "",
    reason: "",
    madeBy: "Mira",
    createdAt: now - (10 - version) * 3600,
    updatedAt: now,
  };
}

function Dev() {
  const base = new URLSearchParams(location.search).get("item") ?? "demo-design-1";
  const [versions, setVersions] = useState<Item[]>(() => [item(base, 1, base)]);
  const [openId, setOpenId] = useState(base);
  const [closed, setClosed] = useState(false);
  // ?agents: the stand-in agents start building as soon as the page opens.
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("agents")) return;
    const t = setTimeout(() => api.simulateAgent(base, "Mira"), 1500);
    return () => clearTimeout(t);
  }, [base]);
  const current = versions.find((v) => v.id === openId) ?? versions[0];
  if (closed)
    return (
      <div style={{ display: "grid", placeItems: "center", height: "100%", font: "14px -apple-system, sans-serif" }}>
        <button type="button" onClick={() => setClosed(false)}>
          Open the design again
        </button>
      </div>
    );
  const addVersion = (id: string) => {
    setVersions((list) => [item(id, list[0].version + 1, base), ...list]);
    setOpenId(id);
  };
  return (
    <DesignEditor
      key={current.id}
      deptId="demo-ui"
      item={current}
      versions={versions}
      api={api}
      makerName="Mira"
      avatarOf={avatarOf}
      designs={Object.keys(BRIEFS)
        .filter((id) => id !== base)
        .map((id) => ({ id, name: BRIEFS[id] }))}
      actions={{
        async sendBack() {
          const next = `${base}-v${versions[0].version + 1}`;
          api.copy(versions[0].id, next);
          addVersion(next);
          setTimeout(() => api.simulateAgent(next, "Mira"), 400);
        },
        async approve() {
          setVersions((list) => list.map((v) => (v.id === current.id ? { ...v, state: "approved" } : v)));
        },
        openVersion(id) {
          if (versions.some((v) => v.id === id)) setOpenId(id);
          else addVersion(id);
        },
      }}
      onClose={() => setClosed(true)}
    />
  );
}

// One root, also across hot reloads of this file.
const host = document.getElementById("root") as HTMLElement & { reactRoot?: ReturnType<typeof createRoot> };
host.reactRoot ??= createRoot(host);
host.reactRoot.render(
  <StrictMode>
    <Dev />
  </StrictMode>,
);
