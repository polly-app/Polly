// Sample design files for the demo office (no backend): an iOS onboarding, a desktop SaaS
// dashboard and a mobile checkout, built with the same ops an agent would send. Pure.

import { applyOps, emptyDoc } from "../../shared/design/ops";
import { deviceById } from "../../shared/design/presets";
import type { DesignDoc, NodeInput, Op, Paint } from "../../shared/design/types";

// --- Building blocks ------------------------------------------------------------------------------

export const solid = (color: string, opacity = 1): Paint => ({ type: "solid", color, opacity, visible: true });
export const linear = (angle: number, ...stops: [string, number][]): Paint => ({ type: "linear", angle, stops: stops.map(([color, at]) => ({ color, at })), opacity: 1, visible: true });
export const shadow = (y: number, blur: number, color = "#0f172a14", spread = 0) => ({ type: "drop-shadow" as const, x: 0, y, blur, spread, color, visible: true });

type P = Record<string, unknown>;
export const frame = (name: string, p: P, children: NodeInput[] = []): NodeInput => ({ type: "frame", name, fills: [], clip: false, ...p, children });
export const row = (name: string, p: P, children: NodeInput[]): NodeInput =>
  frame(name, { layout: { mode: "row", gap: 8, padding: [0, 0, 0, 0], align: "center", justify: "start", wrap: false, ...(p.layout as P) }, sizing: { h: "hug", v: "hug" }, ...omit(p, "layout") }, children);
export const col = (name: string, p: P, children: NodeInput[]): NodeInput =>
  frame(name, { layout: { mode: "column", gap: 8, padding: [0, 0, 0, 0], align: "stretch", justify: "start", wrap: false, ...(p.layout as P) }, sizing: { h: "hug", v: "hug" }, ...omit(p, "layout") }, children);
export const text = (t: string, p: P = {}): NodeInput => ({ type: "text", text: t, fills: [solid((p.color as string) ?? "#0f172a")], ...omit(p, "color") });
export const rect = (name: string, p: P): NodeInput => ({ type: "rect", name, ...p });
export const ellipse = (name: string, p: P): NodeInput => ({ type: "ellipse", name, ...p });
export const fill = { h: "fill", v: "hug" };
function omit(p: P, ...keys: string[]): P {
  const out = { ...p };
  for (const k of keys) delete out[k];
  return out;
}

const ICONS: Record<string, string[]> = {
  back: ["M15 18l-6-6 6-6"],
  next: ["M9 18l6-6-6-6"],
  arrow: ["M5 12h14", "M13 5l7 7-7 7"],
  check: ["M20 6 9 17l-5-5"],
  home: ["M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  search: ["M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z", "M21 21l-4.3-4.3"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  user: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21a8 8 0 0 1 16 0"],
  users: ["M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M2 21a7 7 0 0 1 14 0", "M16 3.5a4 4 0 0 1 0 7.5", "M18 14a6 6 0 0 1 4 7"],
  chart: ["M4 20V10", "M10 20V4", "M16 20v-7", "M22 20H2"],
  grid: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  card: ["M3 6h18v12H3z", "M3 10h18"],
  lock: ["M6 11h12v10H6z", "M8 11V7a4 4 0 0 1 8 0v4"],
  moon: ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"],
  wind: ["M3 8h11a3 3 0 1 0-3-3", "M3 16h15a3 3 0 1 1-3 3", "M3 12h17"],
  heart: ["M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 12 5.5 5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"],
  bag: ["M6 7h12l1 14H5z", "M9 7a3 3 0 0 1 6 0"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  trend: ["M3 17l6-6 4 4 8-8", "M15 7h6v6"],
  settings: ["M4 6h10", "M18 6h2", "M4 12h4", "M12 12h8", "M4 18h12", "M14 4v4", "M8 10v4", "M16 16v4"],
  tag: ["M3 12V4h8l10 10-8 8z", "M7.5 7.5h0"],
  truck: ["M2 6h12v10H2z", "M14 10h4l3 3v3h-7", "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"],
  sparkle: ["M12 3v4", "M12 17v4", "M3 12h4", "M17 12h4", "M6 6l2.5 2.5", "M15.5 15.5 18 18", "M18 6l-2.5 2.5", "M8.5 15.5 6 18"],
};

export const icon = (name: string, color: string, size = 24, p: P = {}): NodeInput => ({
  type: "vector",
  name: `${name[0].toUpperCase()}${name.slice(1)} icon`,
  w: size,
  h: size,
  viewBox: [0, 0, 24, 24],
  color,
  paths: ICONS[name].map((d) => ({ d, fill: "none", stroke: "current", strokeWidth: 1.8, cap: "round", join: "round" })),
  ...p,
});

function build(name: string, pageName: string, background: string, screens: NodeInput[], refs: Op[] = []): DesignDoc {
  let doc = emptyDoc(name, "page-1");
  doc = { ...doc, pages: [{ ...doc.pages[0], name: pageName, background }] };
  let n = 0;
  const gen = () => `d${(++n).toString(36).padStart(3, "0")}`;
  return applyOps(doc, [...screens.map((node): Op => ({ op: "create", parent: "page-1", node })), ...refs], gen).doc;
}

const PHONE = deviceById("iphone-16")!;
const DESKTOP = deviceById("desktop")!;

export function statusBar(color: string): NodeInput {
  return row("Status bar", { w: PHONE.w, h: 54, sizing: { h: "fixed", v: "fixed" }, layout: { padding: [18, 32, 0, 40], justify: "space-between" } }, [
    text("9:41", { size: 17, weight: 600, color }),
    row("Indicators", { layout: { gap: 6 } }, [rect("Signal", { w: 18, h: 11, radius: 2, fills: [solid(color)] }), rect("Battery", { w: 26, h: 12, radius: 3.5, fills: [], stroke: { color, width: 1, align: "inside", dashed: false } })]),
  ]);
}

// --- 1. iOS onboarding -----------------------------------------------------------------------------

function onboarding(): DesignDoc {
  const ink = "#16213a";
  const muted = "#5b6478";
  const teal = "#2f6f73";
  const pager = (at: number) =>
    row("Pager", { layout: { gap: 6 } }, [0, 1, 2].map((i) => rect(i === at ? "Current page" : "Page", { w: i === at ? 22 : 7, h: 7, radius: 4, fills: [solid(i === at ? teal : "#c9d6d4")] })));
  const button = (label: string, dark = true) =>
    row(`Button / ${label}`, { sizing: { h: "fill", v: "fixed" }, h: 56, radius: 16, fills: [solid(dark ? ink : "#ffffff")], stroke: dark ? null : { color: "#d8dee6", width: 1, align: "inside", dashed: false }, layout: { justify: "center", gap: 10 } }, [
      text(label, { size: 17, weight: 600, color: dark ? "#ffffff" : ink }),
    ]);
  const art = (name: string, colors: [string, string], glyph: string) =>
    frame(name, { x: 56, y: 150, w: 281, h: 281 }, [
      ellipse("Halo", { x: 0, y: 0, w: 281, h: 281, fills: [linear(160, [colors[0], 0], [colors[1], 1])] }),
      ellipse("Ring", { x: 34, y: 34, w: 213, h: 213, fills: [solid("#ffffff", 0.35)] }),
      ellipse("Core", { x: 74, y: 74, w: 133, h: 133, fills: [solid("#ffffff", 0.85)], effects: [shadow(10, 30, "#16213a1f")] }),
      icon(glyph, teal, 56, { x: 112.5, y: 112.5 }),
    ]);
  const copy = (title: string, body: string) =>
    col("Copy", { x: 32, y: 486, w: 329, sizing: { h: "fixed", v: "hug" }, layout: { gap: 12 } }, [
      text(title, { size: 30, weight: 700, color: ink, lineHeight: 36, sizing: fill, letterSpacing: -0.4 }),
      text(body, { size: 17, color: muted, lineHeight: 24, sizing: fill }),
    ]);
  const screen = (i: number, name: string, colors: [string, string], glyph: string, title: string, body: string, cta: string) =>
    frame(name, { x: i * (PHONE.w + 80), y: 0, w: PHONE.w, h: PHONE.h, clip: true, fills: [linear(180, ["#f4f8f7", 0], ["#ffffff", 0.6])] }, [
      statusBar(ink),
      text("Skip", { x: 318, y: 66, size: 16, weight: 500, color: muted, name: "Skip" }),
      art("Illustration", colors, glyph),
      copy(title, body),
      { ...pager(i), x: 32, y: 664 } as NodeInput,
      col("Actions", { x: 24, y: 708, w: 345, sizing: { h: "fixed", v: "hug" }, layout: { gap: 12 } }, [button(cta)]),
    ]);
  const signup = frame("03 Create account", { x: 2 * (PHONE.w + 80), y: 0, w: PHONE.w, h: PHONE.h, clip: true, fills: [solid("#ffffff")] }, [
    statusBar(ink),
    icon("back", ink, 28, { x: 20, y: 64, name: "Back" }),
    col("Header", { x: 32, y: 124, w: 329, sizing: { h: "fixed", v: "hug" }, layout: { gap: 10 } }, [
      text("Make it a habit", { size: 30, weight: 700, color: ink, lineHeight: 36, sizing: fill, letterSpacing: -0.4 }),
      text("Save your streak and pick up where you left off on any device.", { size: 17, color: muted, lineHeight: 24, sizing: fill }),
    ]),
    col("Form", { x: 24, y: 280, w: 345, sizing: { h: "fixed", v: "hug" }, layout: { gap: 14 } }, [
      col("Field / Name", { sizing: fill, layout: { gap: 6 } }, [
        text("Name", { size: 13, weight: 600, color: muted }),
        row("Input", { h: 52, sizing: { h: "fill", v: "fixed" }, radius: 14, fills: [solid("#f3f6f8")], layout: { padding: [0, 16, 0, 16] } }, [text("Ana Ribeiro", { size: 17, color: ink })]),
      ]),
      col("Field / Email", { sizing: fill, layout: { gap: 6 } }, [
        text("Email", { size: 13, weight: 600, color: muted }),
        row("Input", { h: 52, sizing: { h: "fill", v: "fixed" }, radius: 14, fills: [solid("#f3f6f8")], stroke: { color: teal, width: 1.5, align: "inside", dashed: false }, layout: { padding: [0, 16, 0, 16] } }, [
          text("ana@ribeiro.studio", { size: 17, color: ink }),
        ]),
      ]),
      row("Reminder", { sizing: { h: "fill", v: "hug" }, radius: 14, fills: [solid("#eef5f4")], layout: { padding: [14, 16, 14, 16], gap: 12 } }, [
        icon("moon", teal, 22),
        text("Remind me at 9:30 pm", { size: 15, weight: 500, color: ink, sizing: fill }),
        rect("Toggle", { w: 44, h: 26, radius: 13, fills: [solid(teal)] }),
      ]),
    ]),
    col("Actions", { x: 24, y: 640, w: 345, sizing: { h: "fixed", v: "hug" }, layout: { gap: 12 } }, [
      button("Create account"),
      button("Continue with Apple", false),
      text("By continuing you agree to the Terms and Privacy Policy.", { size: 12, color: muted, align: "center", sizing: fill, lineHeight: 16 }),
    ]),
  ]);
  return build(
    "Stillwater onboarding",
    "Onboarding",
    "#eceff3",
    [
      screen(0, "01 Welcome", ["#b9dcd6", "#f2e6cf"], "wind", "Breathe in.\nSlow everything down.", "Ten-minute sessions that fit between meetings, before sleep, or on the train home.", "Get started"),
      screen(1, "02 Pick a goal", ["#cbd8f0", "#e7f1e9"], "moon", "Sleep deeper,\nwake up lighter.", "Tell us what you want from your practice and we will plan your first week.", "Continue"),
      signup,
    ],
    [
      { op: "ref.add", ref: { kind: "link", title: "Apple HIG: Onboarding", url: "https://developer.apple.com/design/human-interface-guidelines/onboarding", note: "Keep it to three screens; let people skip." } },
      { op: "ref.add", ref: { kind: "link", title: "Brand palette", url: "https://stillwater.example/brand", note: "Deep ink, sea glass teal, warm sand." } },
    ],
  );
}

// --- 2. SaaS dashboard -----------------------------------------------------------------------------

function dashboard(): DesignDoc {
  const ink = "#101828";
  const muted = "#667085";
  const line = "#eaecf0";
  const blue = "#3b5bdb";
  const nav = (label: string, glyph: string, on = false) =>
    row(`Nav / ${label}`, { h: 40, sizing: { h: "fill", v: "fixed" }, radius: 8, fills: on ? [solid("#eef2ff")] : [], layout: { padding: [0, 12, 0, 12], gap: 12 } }, [
      icon(glyph, on ? blue : muted, 20),
      text(label, { size: 14, weight: on ? 600 : 500, color: on ? blue : "#344054" }),
    ]);
  const sidebar = col("Sidebar", { x: 0, y: 0, w: 248, h: DESKTOP.h, sizing: { h: "fixed", v: "fixed" }, fills: [solid("#ffffff")], stroke: { color: line, width: 1, align: "inside", dashed: false }, layout: { padding: [24, 16, 24, 16], gap: 4 } }, [
    row("Logo", { layout: { gap: 10, padding: [0, 8, 20, 8] } }, [rect("Mark", { w: 28, h: 28, radius: 8, fills: [linear(135, [blue, 0], ["#7c8cf8", 1])] }), text("Ledgerly", { size: 18, weight: 700, color: ink })]),
    nav("Overview", "grid", true),
    nav("Revenue", "chart"),
    nav("Customers", "users"),
    nav("Invoices", "folder"),
    nav("Settings", "settings"),
  ]);
  const kpi = (label: string, value: string, delta: string, up: boolean) =>
    col(`KPI / ${label}`, { sizing: { h: "fill", v: "hug" }, radius: 12, fills: [solid("#ffffff")], stroke: { color: line, width: 1, align: "inside", dashed: false }, effects: [shadow(1, 2, "#1018280d")], layout: { padding: [20, 20, 20, 20], gap: 8 } }, [
      text(label, { size: 14, weight: 500, color: muted }),
      row("Value", { layout: { gap: 10, align: "end" } }, [
        text(value, { size: 30, weight: 600, color: ink, letterSpacing: -0.5 }),
        row("Delta", { radius: 10, fills: [solid(up ? "#ecfdf3" : "#fef3f2")], layout: { padding: [2, 8, 2, 8], gap: 4 } }, [text(delta, { size: 13, weight: 600, color: up ? "#067647" : "#b42318" })]),
      ]),
    ]);
  const bars = [42, 58, 51, 67, 74, 63, 80, 88, 76, 92, 98, 110];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const chart = frame("Chart", { w: 760, h: 300, sizing: { h: "fill", v: "fixed" } }, [
    ...[0, 1, 2, 3].map((i) => rect("Grid line", { x: 0, y: 20 + i * 70, w: 760, h: 1, fills: [solid(line)] })),
    ...bars.map((v, i) => rect(`Bar ${months[i]}`, { x: 14 + i * 62, y: 230 - v * 1.8, w: 34, h: v * 1.8, radius: [6, 6, 0, 0], fills: [i === 11 ? solid(blue) : solid("#c7d2fe")] })),
    ...months.map((m, i) => text(m, { x: 18 + i * 62, y: 246, size: 12, color: muted })),
  ]);
  const tableRow = (name: string, plan: string, amount: string, state: string, good: boolean) =>
    row(`Row / ${name}`, { h: 56, sizing: { h: "fill", v: "fixed" }, stroke: { color: line, width: 1, align: "inside", dashed: false }, layout: { padding: [0, 20, 0, 20], gap: 12 } }, [
      row("Customer", { sizing: { h: "fill", v: "hug" }, layout: { gap: 12 } }, [ellipse("Avatar", { w: 32, h: 32, fills: [linear(135, ["#c7d2fe", 0], ["#a5b4fc", 1])] }), text(name, { size: 14, weight: 500, color: ink })]),
      text(plan, { size: 14, color: muted, w: 120, sizing: { h: "fixed", v: "hug" } }),
      text(amount, { size: 14, weight: 500, color: ink, w: 100, sizing: { h: "fixed", v: "hug" }, align: "right" }),
      row("State", { w: 96, sizing: { h: "fixed", v: "hug" }, layout: { justify: "end" } }, [
        row("Badge", { radius: 10, fills: [solid(good ? "#ecfdf3" : "#fffaeb")], layout: { padding: [2, 8, 2, 8] } }, [text(state, { size: 12, weight: 600, color: good ? "#067647" : "#b54708" })]),
      ]),
    ]);
  const main = col("Main", { x: 248, y: 0, w: DESKTOP.w - 248, h: DESKTOP.h, sizing: { h: "fixed", v: "fixed" }, layout: { padding: [28, 32, 32, 32], gap: 24 } }, [
    row("Top bar", { sizing: { h: "fill", v: "hug" }, layout: { justify: "space-between" } }, [
      col("Title", { layout: { gap: 4 } }, [text("Good morning, Priya", { size: 24, weight: 600, color: ink }), text("Here is how November is going.", { size: 14, color: muted })]),
      row("Tools", { layout: { gap: 12 } }, [
        row("Search", { w: 280, h: 40, sizing: { h: "fixed", v: "fixed" }, radius: 8, fills: [solid("#ffffff")], stroke: { color: "#d0d5dd", width: 1, align: "inside", dashed: false }, layout: { padding: [0, 12, 0, 12], gap: 8 } }, [
          icon("search", muted, 18),
          text("Search customers", { size: 14, color: "#98a2b3" }),
        ]),
        row("Bell", { w: 40, h: 40, sizing: { h: "fixed", v: "fixed" }, radius: 8, fills: [solid("#ffffff")], stroke: { color: "#d0d5dd", width: 1, align: "inside", dashed: false }, layout: { justify: "center" } }, [icon("bell", "#344054", 20)]),
        row("Button / Export", { h: 40, sizing: { h: "hug", v: "fixed" }, radius: 8, fills: [solid(blue)], layout: { padding: [0, 16, 0, 16], gap: 8 } }, [icon("trend", "#ffffff", 18), text("New report", { size: 14, weight: 600, color: "#ffffff" })]),
      ]),
    ]),
    row("KPIs", { sizing: { h: "fill", v: "hug" }, layout: { gap: 20, align: "stretch" } }, [kpi("Monthly revenue", "$84,210", "+12.4%", true), kpi("Active customers", "1,284", "+3.1%", true), kpi("Churn", "1.8%", "-0.4%", true), kpi("Open invoices", "37", "+5", false)]),
    col("Revenue card", { sizing: { h: "fill", v: "hug" }, radius: 12, fills: [solid("#ffffff")], stroke: { color: line, width: 1, align: "inside", dashed: false }, effects: [shadow(1, 2, "#1018280d")], layout: { padding: [20, 24, 20, 24], gap: 16 } }, [
      row("Header", { sizing: fill, layout: { justify: "space-between" } }, [text("Revenue", { size: 16, weight: 600, color: ink }), text("Last 12 months", { size: 13, color: muted })]),
      chart,
    ]),
    col("Customers card", { sizing: { h: "fill", v: "hug" }, radius: 12, fills: [solid("#ffffff")], stroke: { color: line, width: 1, align: "inside", dashed: false }, effects: [shadow(1, 2, "#1018280d")], clip: true, layout: { gap: 0 } }, [
      row("Header", { h: 56, sizing: { h: "fill", v: "fixed" }, layout: { padding: [0, 20, 0, 20] } }, [text("Recent customers", { size: 16, weight: 600, color: ink })]),
      tableRow("Northwind Labs", "Scale", "$2,400", "Paid", true),
      tableRow("Halcyon Health", "Growth", "$980", "Paid", true),
      tableRow("Orbit Freight", "Scale", "$2,400", "Due Dec 2", false),
    ]),
  ]);
  return build("Ledgerly dashboard", "Desktop", "#e9ebf0", [frame("Overview", { x: 0, y: 0, w: DESKTOP.w, h: DESKTOP.h, clip: true, fills: [solid("#f9fafb")] }, [sidebar, main])], [
    { op: "ref.add", ref: { kind: "link", title: "Untitled UI tables", url: "https://www.untitledui.com/components/tables", note: "Row height 56, hairline dividers." } },
  ]);
}

// --- 3. Mobile checkout ----------------------------------------------------------------------------

function checkout(): DesignDoc {
  const ink = "#1c1917";
  const muted = "#78716c";
  const line = "#e7e5e4";
  const green = "#166534";
  const item = (name: string, detail: string, price: string, colors: [string, string]) =>
    row(`Item / ${name}`, { sizing: { h: "fill", v: "hug" }, layout: { gap: 14 } }, [
      rect("Photo", { w: 72, h: 72, radius: 14, fills: [linear(140, [colors[0], 0], [colors[1], 1])] }),
      col("Text", { sizing: { h: "fill", v: "hug" }, layout: { gap: 4 } }, [
        text(name, { size: 16, weight: 600, color: ink, sizing: fill }),
        text(detail, { size: 14, color: muted, sizing: fill }),
        row("Stepper", { layout: { gap: 10, padding: [6, 0, 0, 0] } }, [
          row("Minus", { w: 28, h: 28, sizing: { h: "fixed", v: "fixed" }, radius: 14, stroke: { color: line, width: 1, align: "inside", dashed: false }, layout: { justify: "center" } }, [icon("minus", ink, 14)]),
          text("1", { size: 15, weight: 600, color: ink }),
          row("Plus", { w: 28, h: 28, sizing: { h: "fixed", v: "fixed" }, radius: 14, stroke: { color: line, width: 1, align: "inside", dashed: false }, layout: { justify: "center" } }, [icon("plus", ink, 14)]),
        ]),
      ]),
      text(price, { size: 16, weight: 600, color: ink }),
    ]);
  const line2 = (label: string, value: string, strong = false) =>
    row(`Line / ${label}`, { sizing: { h: "fill", v: "hug" }, layout: { justify: "space-between" } }, [
      text(label, { size: strong ? 17 : 15, weight: strong ? 700 : 400, color: strong ? ink : muted }),
      text(value, { size: strong ? 17 : 15, weight: strong ? 700 : 500, color: ink }),
    ]);
  const screen = frame("Checkout", { x: 0, y: 0, w: PHONE.w, h: PHONE.h, clip: true, fills: [solid("#fafaf9")] }, [
    statusBar(ink),
    row("Nav bar", { x: 0, y: 54, w: PHONE.w, h: 52, sizing: { h: "fixed", v: "fixed" }, layout: { padding: [0, 16, 0, 16], justify: "space-between" } }, [
      icon("back", ink, 26),
      text("Checkout", { size: 17, weight: 600, color: ink }),
      rect("Spacer", { w: 26, h: 26, fills: [] }),
    ]),
    col("Content", { x: 20, y: 118, w: 353, sizing: { h: "fixed", v: "hug" }, layout: { gap: 20 } }, [
      col("Bag", { sizing: fill, radius: 18, fills: [solid("#ffffff")], effects: [shadow(2, 10, "#1c19170d")], layout: { padding: [16, 16, 16, 16], gap: 16 } }, [
        item("Linen overshirt", "Sand · M", "$128", ["#e7dccb", "#cbb89c"]),
        rect("Divider", { h: 1, sizing: { h: "fill", v: "fixed" }, fills: [solid(line)] }),
        item("Canvas tote", "Olive", "$46", ["#c9d3b8", "#8a9a6c"]),
      ]),
      row("Promo", { h: 52, sizing: { h: "fill", v: "fixed" }, radius: 14, fills: [solid("#ffffff")], stroke: { color: line, width: 1, align: "inside", dashed: true }, layout: { padding: [0, 16, 0, 16], gap: 10 } }, [
        icon("tag", muted, 20),
        text("Add a promo code", { size: 15, color: muted, sizing: fill }),
        text("Apply", { size: 15, weight: 600, color: green }),
      ]),
      col("Delivery", { sizing: fill, radius: 18, fills: [solid("#ffffff")], effects: [shadow(2, 10, "#1c19170d")], layout: { padding: [16, 16, 16, 16], gap: 12 } }, [
        row("Header", { sizing: fill, layout: { gap: 10 } }, [icon("truck", ink, 22), text("Standard delivery", { size: 15, weight: 600, color: ink, sizing: fill }), text("Free", { size: 15, weight: 600, color: green })]),
        text("Arrives Tue, Nov 25 · 14 Rua das Flores, Porto", { size: 14, color: muted, sizing: fill, lineHeight: 20 }),
      ]),
      col("Summary", { sizing: fill, layout: { gap: 10, padding: [4, 4, 0, 4] } }, [line2("Subtotal", "$174.00"), line2("Shipping", "$0.00"), line2("Tax", "$13.92"), rect("Divider", { h: 1, sizing: { h: "fill", v: "fixed" }, fills: [solid(line)] }), line2("Total", "$187.92", true)]),
    ]),
    col("Pay area", { x: 0, y: 724, w: PHONE.w, h: 128, sizing: { h: "fixed", v: "fixed" }, fills: [solid("#ffffff")], effects: [shadow(-4, 16, "#1c19170f")], layout: { padding: [16, 20, 34, 20], gap: 10 } }, [
      row("Button / Pay", { h: 56, sizing: { h: "fill", v: "fixed" }, radius: 16, fills: [solid(ink)], layout: { justify: "center", gap: 10 } }, [icon("lock", "#ffffff", 18), text("Pay $187.92", { size: 17, weight: 600, color: "#ffffff" })]),
    ]),
  ]);
  const card = frame("Payment method", { x: PHONE.w + 80, y: 0, w: PHONE.w, h: PHONE.h, clip: true, fills: [solid("#fafaf9")] }, [
    statusBar(ink),
    text("Payment method", { x: 20, y: 72, size: 28, weight: 700, color: ink }),
    frame("Card", { x: 20, y: 132, w: 353, h: 210, radius: 20, fills: [linear(135, ["#1c1917", 0], ["#44403c", 1])], effects: [shadow(12, 30, "#1c19173d")] }, [
      text("Everyday", { x: 22, y: 22, size: 15, weight: 600, color: "#e7e5e4" }),
      rect("Chip", { x: 22, y: 76, w: 42, h: 32, radius: 6, fills: [linear(135, ["#e9d8a6", 0], ["#c8a65b", 1])] }),
      text("•••• •••• •••• 4821", { x: 22, y: 130, size: 20, weight: 500, color: "#ffffff", letterSpacing: 1.5 }),
      text("ANA RIBEIRO", { x: 22, y: 170, size: 13, weight: 600, color: "#a8a29e", letterSpacing: 1 }),
      text("09/28", { x: 296, y: 170, size: 13, weight: 600, color: "#a8a29e" }),
    ]),
    col("Options", { x: 20, y: 370, w: 353, sizing: { h: "fixed", v: "hug" }, radius: 18, fills: [solid("#ffffff")], effects: [shadow(2, 10, "#1c19170d")], layout: { padding: [6, 16, 6, 16], gap: 0 } }, [
      ...["Apple Pay", "Card ending 4821", "Add a new card"].map((label, i) =>
        row(`Option / ${label}`, { h: 56, sizing: { h: "fill", v: "fixed" }, layout: { gap: 12 } }, [
          icon(i === 2 ? "plus" : "card", ink, 22),
          text(label, { size: 16, weight: 500, color: ink, sizing: fill }),
          i === 1 ? icon("check", green, 22) : rect("Spacer", { w: 22, h: 22, fills: [] }),
        ]),
      ),
    ]),
  ]);
  return build("Thread checkout", "Checkout", "#ecebe8", [screen, card], [{ op: "ref.add", ref: { kind: "link", title: "Baymard: checkout usability", url: "https://baymard.com/checkout-usability", note: "Show the total on the pay button." } }]);
}

/** An empty file with one iPhone 16 frame. */
export function blankDoc(name = "Untitled design"): DesignDoc {
  return build(name, "Page 1", "#eceff3", [frame("iPhone 16", { x: 0, y: 0, w: PHONE.w, h: PHONE.h, clip: true, fills: [solid("#ffffff")] })]);
}

export const SAMPLES: Record<string, () => DesignDoc> = {
  "demo-design-1": onboarding,
  "demo-design-2": dashboard,
  "demo-design-3": checkout,
};

/** The sample file for a demo item id (or a blank one). */
export function sampleDoc(itemId: string): DesignDoc {
  return (SAMPLES[itemId] ?? (() => blankDoc()))();
}
