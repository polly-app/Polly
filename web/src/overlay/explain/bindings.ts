// Controls bind to a property of named parts (a slider, a toggle, a choice). The value is data: it
// is coerced to the property's type and clamped, then laid over the part's own transform. No script.

import { MATERIALS, type ControlLine, type ControlValue, type MaterialKey, type PartLine, type Prop, type Vec3 } from "./guards";

export type PartOverride = Partial<Record<Prop, number | boolean | MaterialKey>>;
export type Overrides = Map<string, PartOverride>;

/** The value in the property's own type, or null when it does not fit (the control then does nothing). */
export function coerce(prop: Prop, value: ControlValue): number | boolean | MaterialKey | null {
  if (prop === "visible") return typeof value === "number" ? value !== 0 : typeof value === "string" ? value !== "false" && value !== "" : value;
  if (prop === "color") return typeof value === "string" && (MATERIALS as readonly string[]).includes(value) ? (value as MaterialKey) : null;
  const n = typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : Number.NaN;
  if (!Number.isFinite(n)) return null;
  if (prop === "scale") return Math.min(5, Math.max(0.05, n));
  return prop.startsWith("rot.") ? Math.min(360, Math.max(-360, n)) : Math.min(50, Math.max(-50, n));
}

/** A new override map with the control's value set on each of its parts. */
export function setControl(current: Overrides, control: ControlLine, value: ControlValue): Overrides {
  const next: Overrides = new Map(current);
  const v = coerce(control.bind.prop, value);
  if (v === null) return current;
  for (const id of control.bind.parts) next.set(id, { ...next.get(id), [control.bind.prop]: v });
  return next;
}

export type Resolved = { pos: Vec3; rot: Vec3; scale: number; visible: boolean; color: MaterialKey };

/** The part's transform and look with the controls laid over it. Rotation is in degrees. */
export function resolve(part: PartLine, ov?: PartOverride): Resolved {
  const n = (p: Prop, d: number) => (typeof ov?.[p] === "number" ? (ov[p] as number) : d);
  return {
    pos: [n("pos.x", part.pos[0]), n("pos.y", part.pos[1]), n("pos.z", part.pos[2])],
    rot: [n("rot.x", part.rot[0]), n("rot.y", part.rot[1]), n("rot.z", part.rot[2])],
    scale: n("scale", 1),
    visible: typeof ov?.visible === "boolean" ? ov.visible : true,
    color: typeof ov?.color === "string" ? (ov.color as MaterialKey) : part.m,
  };
}

/** The start value of every control, as overrides (so a slider's first position shows at once). */
export function initialOverrides(controls: ControlLine[], known: (id: string) => boolean = () => true): Overrides {
  let ov: Overrides = new Map();
  for (const c of controls) {
    const live = { ...c, bind: { ...c.bind, parts: c.bind.parts.filter(known) } };
    if (live.bind.parts.length) ov = setControl(ov, live, c.value);
  }
  return ov;
}
