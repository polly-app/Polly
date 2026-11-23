// The streaming builder: takes the lines as they arrive (objects or text), guards each, and adds it
// to the scene at once. Pure data: no GL here, so it is tested in plain Node. The 3D card draws
// whatever the scene holds; a step reveals what carries its number (see `visible`).

import { cleanLine, MAX_ANIMS, MAX_PARTS, type AnimLine, type ArrowLine, type ControlLine, type LabelLine, type Line, type PartLine } from "./guards";

// Labels and arrows are DOM and meshes; a card with more than this is not readable anyway.
const MAX_MARKS = 40;

export type Cut = "parts" | "animations" | "time" | null;

export type Scene = {
  title: string;
  kind: "2d" | "3d";
  parts: PartLine[];
  labels: LabelLine[];
  arrows: ArrowLine[];
  anims: AnimLine[];
  controls: ControlLine[];
  /** Step lines, by number. */
  says: Map<number, string>;
  /** 2D items in the order they came: box, text, icon, chart, table, timeline, flow. */
  cards: Line[];
  cut: Cut;
  dropped: number;
  maxStep: number;
};

export const emptyScene = (): Scene => ({
  title: "Explainer", kind: "3d", parts: [], labels: [], arrows: [], anims: [], controls: [],
  says: new Map(), cards: [], cut: null, dropped: 0, maxStep: 0,
});

/** A thing with step 0 always shows; otherwise it shows once its step is reached. */
export const visible = (item: { step: number }, shown: number) => item.step === 0 || item.step <= shown;

export type Fed = "ok" | "dropped" | "cut";

export type ExplainBuilder = {
  scene: Scene;
  /** Bumps on every change, for stores and demand rendering. */
  version: number;
  feed(raw: unknown): Fed;
  /** The build was cut by the clock or the backend. */
  cutAs(reason: Cut): void;
};

export function createBuilder(): ExplainBuilder {
  const ids = new Set<string>();
  const b: ExplainBuilder = {
    scene: emptyScene(),
    version: 0,
    feed(raw) {
      let line: Line | null;
      try {
        line = cleanLine(typeof raw === "string" ? JSON.parse(raw) : raw);
      } catch {
        line = null;
      }
      const s = b.scene;
      if (!line) {
        s.dropped++;
        b.version++;
        return "dropped";
      }
      const stepOf = (n: number) => (s.maxStep = Math.max(s.maxStep, n));
      let result: Fed = "ok";
      switch (line.k) {
        case "scene":
          s.title = line.title;
          s.kind = line.kind;
          break;
        case "part":
          if (ids.has(line.id)) return (s.dropped++, b.version++, "dropped");
          if (s.parts.length >= MAX_PARTS) {
            s.cut = "parts";
            result = "cut";
            break;
          }
          ids.add(line.id);
          s.parts.push(line);
          stepOf(line.step);
          break;
        case "label":
          if (s.labels.length >= MAX_MARKS) return (s.dropped++, b.version++, "dropped");
          s.labels.push(line);
          stepOf(line.step);
          break;
        case "arrow":
          if (s.arrows.length >= MAX_MARKS) return (s.dropped++, b.version++, "dropped");
          s.arrows.push(line);
          stepOf(line.step);
          break;
        case "anim":
          if (s.anims.length >= MAX_ANIMS) {
            s.cut ??= "animations";
            result = "cut";
            break;
          }
          s.anims.push(line);
          stepOf(line.step);
          break;
        case "step":
          s.says.set(line.n, line.say);
          stepOf(line.n);
          break;
        case "control":
          if (s.controls.length < 8 && !s.controls.some((c) => c.id === line.id)) s.controls.push(line);
          break;
        default:
          s.cards.push(line);
          stepOf(line.step);
      }
      b.version++;
      return result;
    },
    cutAs(reason) {
      b.scene.cut ??= reason;
      b.version++;
    },
  };
  return b;
}
