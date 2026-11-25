// Reading what the backend (or the demo) sends about spaces into the shapes the office uses, with
// anything missing or of the wrong type filled in, so a page from an older or newer backend never
// breaks a screen. Pure.

import type { Highlight, ScreenChoices, Space, SpaceChange, SpaceMeta, SpaceState } from "./types";

type Wire = Record<string, unknown>;
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const obj = (v: unknown): Wire | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Wire) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function readSpaceMeta(raw: unknown): SpaceMeta | null {
  const m = obj(raw);
  if (!m || typeof m.id !== "string" || !m.id) return null;
  const highlights: Highlight[] = list(m.highlights).flatMap((h) => {
    const o = obj(h);
    return o && typeof o.label === "string" && typeof o.value === "string" ? [{ label: o.label, value: o.value }] : [];
  });
  const history: SpaceChange[] = list(m.history).flatMap((c) => {
    const o = obj(c);
    return o ? [{ version: num(o.version), at: num(o.at), by: str(o.by), note: str(o.note) }] : [];
  });
  const ownerId = str(m.ownerId, m.id);
  return {
    id: m.id,
    kind: m.kind === "group" ? "group" : "agent",
    ownerId,
    // A backend from before an owner could keep several sends no mark: its one space, whose id is
    // the owner's, is the main one.
    main: typeof m.main === "boolean" ? m.main : m.id === ownerId,
    title: str(m.title),
    summary: str(m.summary),
    highlights,
    version: num(m.version),
    createdAt: num(m.createdAt),
    updatedAt: num(m.updatedAt),
    updatedBy: str(m.updatedBy),
    size: num(m.size),
    history,
  };
}

export function readSpace(raw: unknown): Space | null {
  const meta = readSpaceMeta(raw);
  const m = obj(raw);
  if (!meta || !m) return null;
  return { ...meta, html: str(m.html), state: (obj(m.state) ?? {}) as SpaceState };
}

export function readScreens(raw: unknown): ScreenChoices {
  const m = obj(raw);
  if (!m) return {};
  const out: ScreenChoices = {};
  for (const [k, v] of Object.entries(m)) if (typeof v === "string") out[k] = v;
  return out;
}
