// What the demo's stand-in agents build: a new screen made section by section (a header, a hero,
// cards, a call to action), each section one batch, phone or desktop to match the file. Pure:
// the demo API sends the steps with pauses and presence lines.

import type { NodeInput, Op } from "../../shared/design/types";
import { col, ellipse, fill, frame, icon, linear, rect, row, shadow, solid, statusBar, text } from "./demoDocs";

export type BuildStep = { say: string; ops: Op[] };
export type Kind = "pricing" | "profile";

const INK = "#16213a";
const MUTED = "#5b6478";
const ACCENT = "#2f6f73";

/** A section placed in the screen (absolute), then filled. */
const place = (n: NodeInput, x: number, y: number, w: number): NodeInput => ({ ...n, x, y, w, sizing: { h: "fixed", v: "hug" } });

function phonePricing(screen: string): BuildStep[] {
  const plan = (name: string, price: string, perks: string[], best: boolean) =>
    col(`Plan / ${name}`, { sizing: fill, radius: 18, fills: [solid(best ? INK : "#ffffff")], stroke: best ? null : { color: "#dde3ea", width: 1, align: "inside", dashed: false }, effects: best ? [shadow(10, 24, "#16213a33")] : [], layout: { padding: [16, 16, 16, 16], gap: 8 } }, [
      row("Top", { sizing: fill, layout: { justify: "space-between" } }, [
        text(name, { size: 16, weight: 700, color: best ? "#ffffff" : INK }),
        ...(best ? [row("Badge", { radius: 999, fills: [solid("#e3f1ef")], layout: { padding: [3, 8, 3, 8] } }, [text("Most loved", { size: 11, weight: 700, color: ACCENT })])] : []),
      ]),
      row("Price", { layout: { gap: 4, align: "end" } }, [text(price, { size: 26, weight: 800, color: best ? "#ffffff" : INK, letterSpacing: -0.5 }), text("/ month", { size: 13, color: best ? "#c9d3e3" : MUTED })]),
      ...perks.map((p) => row(`Perk / ${p}`, { layout: { gap: 8 } }, [icon("check", best ? "#9fd6cf" : ACCENT, 16), text(p, { size: 13, color: best ? "#e3e9f2" : MUTED })])),
    ]);
  return [
    { say: "Laying out the header", ops: [{ op: "create", parent: screen, node: statusBar(INK) }, { op: "create", parent: screen, node: place(col("Header", { layout: { gap: 6 } }, [text("Choose your calm", { size: 30, weight: 800, color: INK, letterSpacing: -0.5, sizing: fill }), text("Start free for 14 days. Cancel any time, right in the app.", { size: 15, color: MUTED, lineHeight: 21, sizing: fill })]), 24, 74, 345) }] },
    {
      say: "Building the hero card",
      ops: [
        {
          op: "create",
          parent: screen,
          node: place(
            row("Hero", { radius: 22, fills: [linear(135, ["#cfe7e2", 0], ["#f3e7d1", 1])], layout: { padding: [18, 18, 18, 18], gap: 14 } }, [
              frame("Art", { w: 64, h: 64, sizing: { h: "fixed", v: "fixed" } }, [ellipse("Halo", { x: 0, y: 0, w: 64, h: 64, fills: [solid("#ffffff", 0.55)] }), icon("moon", ACCENT, 30, { x: 17, y: 17 })]),
              col("Words", { sizing: fill, layout: { gap: 4 } }, [text("Your first week is on us", { size: 16, weight: 700, color: INK, sizing: fill }), text("Sleep stories, breathing and 10-minute sessions.", { size: 13, color: MUTED, lineHeight: 18, sizing: fill })]),
            ]),
            24,
            176,
            345,
          ),
        },
      ],
    },
    {
      say: "Laying out the pricing cards",
      ops: [
        {
          op: "create",
          parent: screen,
          node: place(col("Plans", { layout: { gap: 12 } }, [plan("Monthly", "$9", ["All sessions", "Sleep stories"], false), plan("Yearly", "$5", ["Everything in Monthly", "Offline downloads", "Family sharing"], true)]), 24, 290, 345),
        },
      ],
    },
    {
      say: "Adding the call to action",
      ops: [
        {
          op: "create",
          parent: screen,
          node: place(
            col("Actions", { layout: { gap: 10 } }, [
              row("Button / Start free trial", { h: 56, sizing: { h: "fill", v: "fixed" }, radius: 16, fills: [solid(ACCENT)], layout: { justify: "center" } }, [text("Start free trial", { size: 17, weight: 700, color: "#ffffff" })]),
              text("Restore purchase", { size: 13, weight: 600, color: MUTED, align: "center", sizing: fill }),
            ]),
            24,
            716,
            345,
          ),
        },
      ],
    },
  ];
}

function phoneProfile(screen: string): BuildStep[] {
  const stat = (n: string, label: string) => col(`Stat / ${label}`, { sizing: fill, radius: 14, fills: [solid("#f3f6f8")], layout: { padding: [12, 8, 12, 8], gap: 2, align: "center" } }, [text(n, { size: 20, weight: 800, color: INK }), text(label, { size: 11, color: MUTED })]);
  const setting = (label: string, glyph: string) => row(`Row / ${label}`, { h: 52, sizing: { h: "fill", v: "fixed" }, layout: { padding: [0, 4, 0, 4], gap: 12 } }, [icon(glyph, INK, 20), text(label, { size: 15, color: INK, sizing: fill }), icon("next", "#9aa3b2", 18)]);
  return [
    { say: "Laying out the profile header", ops: [{ op: "create", parent: screen, node: statusBar(INK) }, { op: "create", parent: screen, node: place(col("Profile", { layout: { gap: 8, align: "center" } }, [ellipse("Avatar", { w: 84, h: 84, fills: [linear(140, ["#b9dcd6", 0], ["#f2e6cf", 1])] }), text("Ana Ribeiro", { size: 22, weight: 800, color: INK }), text("Member since March", { size: 13, color: MUTED })]), 24, 80, 345) }] },
    { say: "Adding the streak numbers", ops: [{ op: "create", parent: screen, node: place(row("Stats", { layout: { gap: 10 } }, [stat("12", "Day streak"), stat("48", "Sessions"), stat("6h", "Mindful")]), 24, 262, 345) }] },
    {
      say: "Building the settings list",
      ops: [{ op: "create", parent: screen, node: place(col("Settings", { radius: 18, fills: [solid("#ffffff")], stroke: { color: "#e3e8ee", width: 1, align: "inside", dashed: false }, layout: { padding: [6, 12, 6, 12], gap: 0 } }, [setting("Reminders", "bell"), setting("Sleep sounds", "moon"), setting("Account", "user"), setting("Privacy", "lock")]), 24, 358, 345) }],
    },
    { say: "Adding the sign out button", ops: [{ op: "create", parent: screen, node: place(row("Button / Sign out", { h: 52, radius: 16, stroke: { color: "#d8dee6", width: 1, align: "inside", dashed: false }, layout: { justify: "center" } }, [text("Sign out", { size: 16, weight: 600, color: "#b42318" })]), 24, 600, 345) }] },
  ];
}

function desktopPricing(screen: string): BuildStep[] {
  const ink = "#101828";
  const muted = "#667085";
  const blue = "#3b5bdb";
  const card = (name: string, price: string, best: boolean) =>
    col(`Plan / ${name}`, { sizing: fill, radius: 16, fills: [solid(best ? ink : "#ffffff")], stroke: best ? null : { color: "#eaecf0", width: 1, align: "inside", dashed: false }, effects: [shadow(4, 16, "#1018280f")], layout: { padding: [28, 28, 28, 28], gap: 12 } }, [
      text(name, { size: 18, weight: 700, color: best ? "#ffffff" : ink }),
      text(price, { size: 40, weight: 800, color: best ? "#ffffff" : ink, letterSpacing: -1 }),
      ...["Unlimited invoices", "Revenue reports", "Priority support"].map((p) => row(`Perk / ${p}`, { layout: { gap: 10 } }, [icon("check", best ? "#9db4ff" : blue, 18), text(p, { size: 15, color: best ? "#d0d5dd" : muted })])),
      row("Button", { h: 44, sizing: { h: "fill", v: "fixed" }, radius: 10, fills: [solid(best ? blue : "#f2f4f7")], layout: { justify: "center" } }, [text(best ? "Start free trial" : "Choose plan", { size: 15, weight: 600, color: best ? "#ffffff" : ink })]),
    ]);
  return [
    { say: "Laying out the navigation", ops: [{ op: "create", parent: screen, node: place(row("Nav", { h: 72, sizing: { h: "fixed", v: "fixed" }, layout: { padding: [0, 64, 0, 64], justify: "space-between" } }, [row("Logo", { layout: { gap: 10 } }, [rect("Mark", { w: 28, h: 28, radius: 8, fills: [linear(135, [blue, 0], ["#7c8cf8", 1])] }), text("Ledgerly", { size: 18, weight: 700, color: ink })]), row("Links", { layout: { gap: 32 } }, ["Product", "Pricing", "Customers", "Sign in"].map((l) => text(l, { size: 15, weight: 500, color: muted })))]), 0, 0, 1440) }] },
    { say: "Building the hero", ops: [{ op: "create", parent: screen, node: place(col("Hero", { layout: { gap: 16, align: "center", padding: [72, 0, 40, 0] } }, [text("Pricing that grows with you", { size: 56, weight: 800, color: ink, letterSpacing: -1.5 }), text("Every plan includes unlimited invoices. Pay yearly and save 20%.", { size: 19, color: muted })]), 0, 72, 1440) }] },
    { say: "Laying out the plan cards", ops: [{ op: "create", parent: screen, node: place(row("Plans", { layout: { gap: 24, align: "stretch" } }, [card("Starter", "$19", false), card("Growth", "$49", true), card("Scale", "$99", false)]), 220, 330, 1000) }] },
    { say: "Adding the call to action", ops: [{ op: "create", parent: screen, node: place(row("CTA", { h: 120, sizing: { h: "fixed", v: "fixed" }, radius: 20, fills: [linear(120, ["#eef2ff", 0], ["#f5f3ff", 1])], layout: { padding: [0, 40, 0, 40], justify: "space-between" } }, [text("Questions about plans? Talk to us.", { size: 22, weight: 700, color: ink }), row("Button / Contact sales", { h: 48, radius: 10, fills: [solid(ink)], layout: { padding: [0, 20, 0, 20] } }, [text("Contact sales", { size: 15, weight: 600, color: "#ffffff" })])]), 220, 820, 1000) }] },
  ];
}

function desktopSettings(screen: string): BuildStep[] {
  const ink = "#101828";
  const muted = "#667085";
  const field = (label: string, value: string) => col(`Field / ${label}`, { sizing: fill, layout: { gap: 6 } }, [text(label, { size: 14, weight: 600, color: "#344054" }), row("Input", { h: 44, sizing: { h: "fill", v: "fixed" }, radius: 8, stroke: { color: "#d0d5dd", width: 1, align: "inside", dashed: false }, layout: { padding: [0, 14, 0, 14] } }, [text(value, { size: 15, color: ink })])]);
  return [
    { say: "Laying out the settings header", ops: [{ op: "create", parent: screen, node: place(col("Header", { layout: { gap: 6, padding: [48, 64, 24, 64] } }, [text("Settings", { size: 32, weight: 800, color: ink }), text("Your workspace, team and billing.", { size: 16, color: muted })]), 0, 0, 1440) }] },
    { say: "Building the side menu", ops: [{ op: "create", parent: screen, node: place(col("Menu", { layout: { gap: 4 } }, ["Workspace", "Team", "Billing", "Notifications", "Security"].map((l, i) => row(`Item / ${l}`, { h: 40, sizing: { h: "fill", v: "fixed" }, radius: 8, fills: i === 0 ? [solid("#eef2ff")] : [], layout: { padding: [0, 12, 0, 12] } }, [text(l, { size: 15, weight: i === 0 ? 600 : 500, color: i === 0 ? "#3b5bdb" : "#344054" })]))), 64, 170, 240) }] },
    { say: "Laying out the workspace form", ops: [{ op: "create", parent: screen, node: place(col("Form", { radius: 16, fills: [solid("#ffffff")], stroke: { color: "#eaecf0", width: 1, align: "inside", dashed: false }, layout: { padding: [28, 28, 28, 28], gap: 18 } }, [field("Workspace name", "Ledgerly"), field("Billing email", "finance@ledgerly.io"), row("Two", { sizing: fill, layout: { gap: 16 } }, [field("Country", "Portugal"), field("Currency", "EUR")])]), 344, 170, 720) }] },
    { say: "Adding the save button", ops: [{ op: "create", parent: screen, node: place(row("Button / Save", { h: 44, radius: 10, fills: [solid("#3b5bdb")], layout: { padding: [0, 20, 0, 20] } }, [text("Save changes", { size: 15, weight: 600, color: "#ffffff" })]), 344, 560, 160) }] },
  ];
}

/** The sections of a new screen of `kind`, for a phone (393 wide) or a desktop (1440 wide) file. */
export function buildSteps(kind: Kind, desktop: boolean, screen: string): BuildStep[] {
  if (desktop) return kind === "pricing" ? desktopPricing(screen) : desktopSettings(screen);
  return kind === "pricing" ? phonePricing(screen) : phoneProfile(screen);
}

/** The new screen itself (empty, to be filled), at x on the page. */
export function newScreen(id: string, name: string, x: number, desktop: boolean): NodeInput {
  return { id, type: "frame", name, x, y: 0, w: desktop ? 1440 : 393, h: desktop ? 1024 : 852, clip: true, fills: [solid(desktop ? "#f9fafb" : "#fbfcfc")] };
}
