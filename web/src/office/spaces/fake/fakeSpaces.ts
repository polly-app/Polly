// The space routes the demo needs (no backend connected), answered from memory with the same
// shapes and rules as backend/src/polly_backend/spaces/: one space per owner, versions and history,
// title, summary and highlights read from the page, saved state, the screens' choices. The demo's
// agents write through `write` when asked for a space.

import type { HubEvent } from "../../hub/contract";
import type { Highlight, ScreenChoices, Space, SpaceKind, SpaceMeta, SpaceState } from "../types";
import { CHIEF_WEEK, DESIGN_TRACKER, STUDIO_BOARD, VIDEO_CALCULATOR } from "./demoPages";

const clip = (text: string, limit: number) => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length <= limit ? one : `${one.slice(0, limit - 1).trimEnd()}…`;
};

/** Title, summary and highlights, as the backend reads them (extract.py). */
function facts(html: string): { title: string; summary: string; highlights: Highlight[] } {
  if (typeof DOMParser === "undefined") return { title: "", summary: "", highlights: [] };
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, template, noscript").forEach((n) => n.remove());
  const highlights: Highlight[] = [];
  for (const el of doc.querySelectorAll("[data-stat]")) {
    const label = clip(el.getAttribute("data-stat") ?? "", 40);
    const value = clip(el.textContent ?? "", 40);
    if (label && value && highlights.length < 4) highlights.push({ label, value });
  }
  return { title: clip(doc.querySelector("h1")?.textContent ?? "", 80), summary: clip(doc.querySelector("p")?.textContent ?? "", 160), highlights };
}

export class FakeSpaceError extends Error {}

export function createFakeSpaces(emit: (e: HubEvent) => void) {
  const spaces = new Map<string, Space>();
  let screens: ScreenChoices = {};
  const now = () => Date.now() / 1000;
  const metaOf = (s: Space): SpaceMeta => {
    const { html: _html, state: _state, ...meta } = s;
    void _html;
    void _state;
    return meta;
  };

  const write = (id: string, kind: SpaceKind, html: string, by: string, opts: { title?: string; note?: string; at?: number } = {}): SpaceMeta => {
    if (!html.trim()) throw new FakeSpaceError("The page is empty. Write the HTML of its body.");
    const old = spaces.get(id);
    const f = facts(html);
    const at = opts.at ?? now();
    const version = (old?.version ?? 0) + 1;
    const space: Space = {
      id,
      kind: old?.kind ?? kind,
      ownerId: id,
      title: clip(opts.title ?? "", 80) || f.title || old?.title || "Space",
      summary: f.summary,
      highlights: f.highlights,
      version,
      createdAt: old?.createdAt ?? at,
      updatedAt: at,
      updatedBy: by,
      size: html.length,
      history: [{ version, at, by, note: clip(opts.note ?? "", 200) }, ...(old?.history ?? [])].slice(0, 30),
      html,
      state: old?.state ?? {},
    };
    spaces.set(id, space);
    const meta = metaOf(space);
    emit({ type: "space.updated", space: meta });
    return meta;
  };

  // The demo's own spaces, made a while ago.
  const ago = (minutes: number) => now() - minutes * 60;
  write("chief", "agent", CHIEF_WEEK, "chief", { note: "Started the weekly report.", at: ago(60 * 26) });
  write("chief", "agent", CHIEF_WEEK, "chief", { note: "Added Friday's numbers.", at: ago(95) });
  write("dept-demo", "group", STUDIO_BOARD, "agent-theo", { note: "Made the studio board.", at: ago(60 * 5) });
  write("dept-demo-ui", "group", DESIGN_TRACKER, "agent-nova", { note: "Made the tracker.", at: ago(60 * 3) });
  write("agent-mira", "agent", VIDEO_CALCULATOR, "agent-mira", { note: "Made the budget calculator.", at: ago(40) });

  /** Answers `/spaces...` and `/space-screens...`, or returns undefined for any other route. */
  function request(method: string, parts: string[], body: unknown): unknown {
    if (parts[0] === "spaces") {
      if (method === "GET" && parts.length === 1) return [...spaces.values()].map(metaOf).sort((a, b) => b.updatedAt - a.updatedAt);
      const space = spaces.get(parts[1] ?? "");
      if (!space) throw new FakeSpaceError("There is no such space.");
      if (method === "GET" && parts.length === 2) return structuredClone(space);
      if (method === "PUT" && parts[2] === "state") {
        const state = (body as { state?: SpaceState } | null)?.state;
        if (!state || typeof state !== "object") throw new FakeSpaceError("The saved state must be an object.");
        space.state = structuredClone(state);
        emit({ type: "space.state", id: space.id });
        return { ok: true };
      }
      if (method === "DELETE" && parts.length === 2) {
        spaces.delete(space.id);
        emit({ type: "space.removed", id: space.id });
        return { ok: true };
      }
    }
    if (parts[0] === "space-screens") {
      if (method === "GET" && parts.length === 1) return { screens };
      if (method === "PUT" && parts[1]) {
        const spaceId = (body as { spaceId?: string | null } | null)?.spaceId ?? null;
        if (spaceId && !spaces.has(spaceId)) throw new FakeSpaceError("There is no such space.");
        const next = { ...screens };
        if (spaceId === null) delete next[parts[1]];
        else next[parts[1]] = spaceId;
        screens = next;
        emit({ type: "space.screens", screens });
        return { screens };
      }
    }
    return undefined;
  }

  return { request, write, get: (id: string) => spaces.get(id) };
}

export type FakeSpaces = ReturnType<typeof createFakeSpaces>;
