// The space routes the demo needs (no backend connected), answered from memory with the same
// shapes and rules as backend/src/polly_backend/spaces/: several spaces per owner with one main,
// versions and history, title, summary and highlights read from the page, saved state, renaming
// and making main, the screens' choices. The demo's agents write through `write` when asked for a
// space.

import type { HubEvent } from "../../hub/contract";
import { SPACES_PER_OWNER } from "../byOwner";
import type { Highlight, ScreenChoices, Space, SpaceKind, SpaceMeta, SpaceState } from "../types";
import { CHIEF_HIRING, CHIEF_WEEK, VIDEO_CALCULATOR } from "./demoPages";
import { LAUNCH_CREW_BOARD } from "./teamBoard";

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

  const ownedBy = (ownerId: string) => [...spaces.values()].filter((s) => s.ownerId === ownerId);
  const hex = () => Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, "0");
  const newId = (ownerId: string) => {
    for (;;) {
      const id = `${ownerId.slice(0, 73)}-${hex()}`;
      if (!spaces.has(id)) return id;
    }
  };
  /** Marks `mainId` as its owner's main space and the rest not, telling the page of each change. */
  const settle = (ownerId: string, mainId: string) => {
    for (const s of ownedBy(ownerId)) {
      if (s.main === (s.id === mainId)) continue;
      s.main = s.id === mainId;
      emit({ type: "space.updated", space: metaOf(s) });
    }
  };

  /** Replaces the page of `opts.spaceId`, or makes a new space for the owner (with no id, or one
   *  not taken yet). */
  const write = (ownerId: string, kind: SpaceKind, html: string, by: string, opts: { spaceId?: string; title?: string; note?: string; at?: number } = {}): SpaceMeta => {
    if (!html.trim()) throw new FakeSpaceError("The page is empty. Write the HTML of its body.");
    const old = opts.spaceId ? spaces.get(opts.spaceId) : undefined;
    if (old && old.ownerId !== ownerId) throw new FakeSpaceError("That space is kept by someone else.");
    const owned = ownedBy(ownerId);
    if (!old && owned.length >= SPACES_PER_OWNER) throw new FakeSpaceError(`There are already ${owned.length} spaces, the most one keeper may have. Change one of them instead, or ask the user to remove one.`);
    const f = facts(html);
    const at = opts.at ?? now();
    const version = (old?.version ?? 0) + 1;
    const space: Space = {
      id: old?.id ?? opts.spaceId ?? newId(ownerId),
      kind: old?.kind ?? kind,
      ownerId,
      main: old?.main ?? owned.length === 0,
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
    spaces.set(space.id, space);
    const meta = metaOf(space);
    emit({ type: "space.updated", space: meta });
    return meta;
  };

  const remove = (id: string) => {
    const space = spaces.get(id);
    if (!space) return false;
    spaces.delete(id);
    const kept = Object.fromEntries(Object.entries(screens).filter(([, v]) => v !== id));
    if (Object.keys(kept).length !== Object.keys(screens).length) {
      screens = kept;
      emit({ type: "space.screens", screens });
    }
    emit({ type: "space.removed", id });
    if (space.main) {
      const next = ownedBy(space.ownerId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (next) settle(space.ownerId, next.id);
    }
    return true;
  };

  // The demo's own spaces, made a while ago. The Chief keeps two (its week is the older, main
  // one, under the id spaces had before an owner could keep several); the demo team keeps its board.
  const ago = (minutes: number) => now() - minutes * 60;
  write("chief", "agent", CHIEF_WEEK, "chief", { spaceId: "chief", note: "Started the weekly report.", at: ago(60 * 26) });
  write("chief", "agent", CHIEF_WEEK, "chief", { spaceId: "chief", note: "Added Friday's numbers.", at: ago(95) });
  write("chief", "agent", CHIEF_HIRING, "chief", { note: "Made the hiring plan you asked for.", at: ago(60 * 2) });
  write("agent-mira", "agent", VIDEO_CALCULATOR, "agent-mira", { note: "Made the budget calculator.", at: ago(40) });
  // The demo team's board, the space every team starts with.
  write("fake-team-launch", "group", LAUNCH_CREW_BOARD(), "fake-mira", { title: "Team board", note: "Made the team's board.", at: ago(60 * 3) });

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
      if (method === "PATCH" && parts.length === 2) {
        const patch = (body ?? {}) as { title?: unknown; main?: unknown };
        if (typeof patch.title === "string") {
          const title = clip(patch.title, 80);
          if (!title) throw new FakeSpaceError("A space needs a title.");
          if (title !== space.title) {
            space.title = title;
            emit({ type: "space.updated", space: metaOf(space) });
          }
        }
        if (patch.main === true) settle(space.ownerId, space.id);
        return metaOf(space);
      }
      if (method === "DELETE" && parts.length === 2) {
        remove(space.id);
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

  return {
    request,
    write,
    get: (id: string) => spaces.get(id),
    /** An owner's main space, page included, or undefined when it keeps none. */
    mainOf: (ownerId: string) => ownedBy(ownerId).find((s) => s.main),
    /** Removes every space of an owner that is gone, as the backend does. */
    removeOwner: (ownerId: string) => ownedBy(ownerId).forEach((s) => remove(s.id)),
  };
}

export type FakeSpaces = ReturnType<typeof createFakeSpaces>;
