// A small staged design file: a few interface pieces (a stats card with a bar chart, buttons and a
// switch, a text field, a members list) on one page, with the primary button as the layer shown
// selected. The UI Studio's wall screen shows it while a floor has no design of its own. Built
// with the same ops an agent would send. Pure.

import { applyOps, emptyDoc } from "../../shared/design/ops";
import type { DesignDoc, NodeInput, Op } from "../../shared/design/types";
import { col, ellipse, frame, icon, rect, row, shadow, solid, text } from "./demoDocs";

/** The layer the sample shows selected. */
export const SAMPLE_SELECTED = "sample-primary";

const INK = "#17151f";
const MUTED = "#6b6880";
const ACCENT = "#4f46e5";
const SOFT = "#e7e6fb";
const card = { fills: [solid("#ffffff")], radius: 16, clip: true, effects: [shadow(1, 3, "#0f172a0f")] };

function stats(): NodeInput {
  const bars = [62, 96, 80, 132, 108, 150, 88];
  return frame("Weekly activity", { x: 0, y: 0, w: 340, h: 286, ...card }, [
    text("Weekly activity", { x: 24, y: 22, size: 17, weight: 600, color: INK }),
    text("12.4 hours  ·  up 8% on last week", { x: 24, y: 48, size: 12, weight: 500, color: MUTED }),
    frame("Chart", { x: 24, y: 80, w: 292, h: 152 }, bars.map((h, i) => rect(`Bar ${i + 1}`, { x: 4 + i * 42, y: 152 - h, w: 26, h, radius: 7, fills: [solid(i === 5 ? ACCENT : SOFT)] }))),
    frame("Days", { x: 24, y: 242, w: 292, h: 16 }, [..."MTWTFSS"].map((d, i) => text(d, { x: 12 + i * 42, y: 0, size: 11, weight: 600, color: i === 5 ? ACCENT : "#9a97a6" }))),
  ]);
}

function controls(): NodeInput {
  const button = (name: string, label: string, y: number, p: Record<string, unknown>, color: string, id?: string): NodeInput =>
    row(name, { ...(id ? { id } : {}), x: 24, y, w: 212, h: 44, sizing: { h: "fixed", v: "fixed" }, radius: 10, layout: { gap: 8, justify: "center" }, ...p }, [
      text(label, { size: 15, weight: 600, color }),
    ]);
  return frame("Buttons", { x: 380, y: 0, w: 260, h: 286, ...card }, [
    button("Primary button", "Get started", 24, { fills: [solid(ACCENT)], effects: [shadow(2, 6, "#4f46e533")] }, "#ffffff", SAMPLE_SELECTED),
    button("Secondary button", "Learn more", 96, { fills: [solid("#ffffff")], stroke: { color: "#d7d6e0", width: 1, align: "inside", dashed: false } }, INK),
    button("Soft button", "Invite a friend", 152, { fills: [solid("#eef0ff")] }, ACCENT),
    text("Notifications", { x: 24, y: 220, size: 14, weight: 500, color: INK }),
    frame("Switch", { x: 192, y: 216, w: 44, h: 26, radius: 13, fills: [solid(ACCENT)] }, [ellipse("Knob", { x: 20, y: 3, w: 20, h: 20, fills: [solid("#ffffff")], effects: [shadow(1, 2, "#0f172a26")] })]),
  ]);
}

function field(): NodeInput {
  return frame("Text field", { x: 0, y: 326, w: 340, h: 150, ...card }, [
    text("Email", { x: 24, y: 22, size: 13, weight: 600, color: INK }),
    row("Input", { x: 24, y: 46, w: 292, h: 44, sizing: { h: "fixed", v: "fixed" }, radius: 10, fills: [solid("#f7f7fa")], stroke: { color: ACCENT, width: 1.5, align: "inside", dashed: false }, layout: { gap: 8, padding: [0, 12, 0, 12] } }, [
      icon("user", "#9a97a6", 18),
      text("maya@northwind.co", { size: 14, weight: 500, color: INK }),
    ]),
    text("A sign-in link goes to this address.", { x: 24, y: 104, size: 12, weight: 500, color: MUTED }),
  ]);
}

function members(): NodeInput {
  const people = [
    ["Maya Chen", "Owner", "#f5b971"],
    ["Leo Park", "Editor", "#8ec5ff"],
    ["Ana Ruiz", "Viewer", "#a7e3b8"],
  ] as const;
  return frame("Members", { x: 380, y: 326, w: 260, h: 150, ...card }, [
    col("List", { x: 20, y: 16, w: 220, sizing: { h: "fixed", v: "hug" }, layout: { gap: 4 } }, [
      ...people.map(([name, role, c]) =>
        row(`Member / ${name}`, { h: 38, sizing: { h: "fill", v: "fixed" }, layout: { gap: 10 } }, [
          ellipse("Avatar", { w: 28, h: 28, fills: [solid(c)] }),
          text(name, { size: 13, weight: 600, color: INK, sizing: { h: "fill", v: "hug" } }),
          text(role, { size: 12, weight: 500, color: MUTED }),
        ]),
      ),
    ]),
  ]);
}

/** The staged file (a new copy each call). */
export function sampleCanvas(): DesignDoc {
  let doc = emptyDoc("Components", "page-1");
  doc = { ...doc, pages: [{ ...doc.pages[0], name: "Components", background: "#eceff3" }] };
  let n = 0;
  const gen = () => `s${(++n).toString(36).padStart(3, "0")}`;
  const ops: Op[] = [stats(), controls(), field(), members()].map((node) => ({ op: "create", parent: "page-1", node }));
  return applyOps(doc, ops, gen).doc;
}
