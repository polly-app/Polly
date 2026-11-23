// Canned scenes in the model's own line format: the F-35B (how its lift fan and swivel nozzle lift
// it), Pi, a 2D chart and an exploded F-35B for the retry. They are the tests' fixtures and the
// `?explain=` browser demo; nothing here runs in the app.

type L = Record<string, unknown>;

const part = (id: string, shape: string, m: string, pos: number[], size: number[], step: number, rot: number[] = [0, 0, 0], more: L = {}): L => ({ k: "part", id, shape, m, pos, size, rot, step, ...more });

export function f35(exploded = false): L[] {
  const lift = exploded ? 1.2 : 0; // pulls the lift fan, nozzle and wings apart
  return [
    { k: "scene", title: exploded ? "F-35B lift, exploded" : "F-35B lift", kind: "3d", bg: "paper" },
    part("body", "capsule", "grey", [0, 0, 0], [1, 5, 1], 1, [90, 0, 0]),
    part("canopy", "sphere", "blue", [0, 0.45 + lift, 1.3], [0.6, 0.4, 1], 1),
    part("wing", "box", "light", [0, 0, -0.4 - lift * 0.4], [4.2, 0.08, 1.4], 1),
    part("finl", "box", "grey", [-0.5, 0.7, -2], [0.08, 1, 0.9], 1, [0, 0, 10]),
    part("finr", "box", "grey", [0.5, 0.7, -2], [0.08, 1, 0.9], 1, [0, 0, -10]),
    part("tail", "box", "light", [0, 0.1, -2.2], [2.2, 0.06, 0.6], 1),
    { k: "label", part: "body", text: "F-35B", step: 1 },
    { k: "step", n: 1, say: "The F-35B is a jet that can take off straight up." },
    part("fan", "cylinder", "yellow", [0, 0.1 + lift, 0.8], [0.9, 0.5, 0.9], 2),
    part("duct", "torus", "dark", [0, 0.1 + lift, 0.8], [0.9, 0.9, 0.9], 2, [90, 0, 0]),
    { k: "label", part: "fan", text: "Lift fan", step: 2 },
    { k: "arrow", from: [0, 2.2, 0.8], to: [0, 0.8, 0.8], text: "air in", step: 2 },
    { k: "anim", type: "spin", part: "fan", axis: "y", speed: 12, step: 2 },
    { k: "anim", type: "flow", path: [[0, 2.2, 0.8], [0, 0, 0.8], [0, -1.8, 0.8]], count: 14, speed: 1, m: "blue", step: 2 },
    { k: "step", n: 2, say: "Behind the cockpit a fan pulls air in and pushes it down." },
    part("nozzle", "cylinder", "dark", [0, -0.1 - lift, -2.3], [0.7, 0.8, 0.7], 3, [90, 0, 0]),
    part("postl", "cylinder", "grey", [-1.6, -0.1 - lift, -0.4], [0.2, 0.3, 0.2], 3),
    part("postr", "cylinder", "grey", [1.6, -0.1 - lift, -0.4], [0.2, 0.3, 0.2], 3),
    { k: "label", part: "nozzle", text: "Swivel nozzle", step: 3 },
    { k: "arrow", from: [0, -0.3, -2.3], to: [0, -1.6, -2.3], text: "thrust down", step: 3 },
    { k: "anim", type: "pulse", part: "nozzle", min: 0.95, max: 1.1, period: 1.4, step: 3 },
    { k: "anim", type: "flow", path: [[0, -0.2, -2.3], [0, -1.9, -2.3]], count: 8, speed: 1.4, m: "lilac", step: 3 },
    { k: "control", id: "angle", type: "slider", label: "Nozzle angle", min: 0, max: 90, value: 90, bind: { part: "nozzle", prop: "rot.x" } },
    { k: "control", id: "fanvis", type: "toggle", label: "Lift fan", bind: { parts: ["fan", "duct"], prop: "visible" } },
    { k: "step", n: 3, say: "At the back the main engine's nozzle turns down. Together they hold the jet up." },
    { k: "chart", type: "bar", title: "Thrust (relative)", data: [["Fan", 80], ["Engine", 120]], step: 4 },
    { k: "step", n: 4, say: "The engine gives more thrust. The fan balances the front." },
  ];
}

/** The same scene without its animations (the draw-call check compares the two). */
export const f35Still = (): L[] => f35().filter((l) => l.k !== "anim");

export function pi(): L[] {
  const circle = Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * Math.PI * 2) * 1.5, 0.15, Math.sin((i / 24) * Math.PI * 2) * 1.5]);
  return [
    { k: "scene", title: "What pi is", kind: "3d", bg: "paper" },
    part("disc", "cylinder", "lilac", [0, 0, 0], [3, 0.1, 3], 1),
    part("diam", "box", "ink", [0, 0.1, 0], [3, 0.06, 0.08], 1),
    { k: "label", part: "diam", text: "Diameter = 1", step: 1 },
    { k: "step", n: 1, say: "Take any circle. The line across it is its diameter." },
    part("dot", "sphere", "yellow", [1.5, 0.2, 0], [0.22, 0.22, 0.22], 2),
    { k: "anim", type: "move-along", part: "dot", path: circle, duration: 6, loop: true, step: 2 },
    { k: "label", part: "disc", text: "Walk the edge", step: 2 },
    { k: "step", n: 2, say: "Now walk once around the edge. That distance is the circumference." },
    part("r1", "box", "blue", [-1.6, 0, 3], [3, 0.08, 0.12], 3),
    part("r2", "box", "blue", [1.55, 0, 3], [3, 0.08, 0.12], 3),
    part("r3", "box", "blue", [4.7, 0, 3], [3, 0.08, 0.12], 3),
    part("rest", "box", "lime", [6.4, 0, 3], [0.42, 0.08, 0.12], 3),
    { k: "label", part: "rest", text: "0.14...", step: 3 },
    { k: "control", id: "size", type: "slider", label: "Circle size", min: 0.5, max: 1.5, value: 1, bind: { part: "disc", prop: "scale" } },
    { k: "step", n: 3, say: "Unroll it. It is three diameters and a little more. That number is pi." },
    { k: "table", title: "Pi, rounded", head: ["Digits", "Value"], rows: [["1", "3.1"], ["2", "3.14"], ["3", "3.142"], ["5", "3.14159"]], step: 4 },
    { k: "timeline", title: "Finding pi", items: [{ at: "250 BC", text: "Archimedes: between 3.140 and 3.143" }, { at: "1706", text: "The name pi is first used" }, { at: "2022", text: "100 trillion digits" }], step: 4 },
    { k: "step", n: 4, say: "It never ends and never repeats. People keep counting more digits." },
  ];
}

export const chart = (): L[] => [
  { k: "scene", title: "Thrust", kind: "2d", bg: "paper" },
  { k: "chart", type: "bar", title: "Thrust (kN)", data: [["Fan", 80], ["Engine", 120], ["Rolls", 20]], step: 1 },
  { k: "step", n: 1, say: "The engine gives the most thrust." },
];

export const flow2d = (): L[] => [
  { k: "scene", title: "How a turn is heard", kind: "2d", bg: "paper" },
  { k: "icon", name: "user", pos: [8, 40], text: "You", step: 1 },
  { k: "flow", title: "From voice to answer", nodes: [{ id: "a", text: "Your voice" }, { id: "b", text: "Live model" }, { id: "c", text: "Brain" }, { id: "d", text: "Answer" }], edges: [["a", "b"], ["b", "c"], ["c", "d"], ["b", "d"]], step: 1 },
  { k: "step", n: 1, say: "Your voice goes to the live model. Hard work goes to the brain." },
];

export const CANNED: Record<string, () => L[]> = { f35: () => f35(), "f35-exploded": () => f35(true), "f35-still": f35Still, pi, chart, flow: flow2d };
