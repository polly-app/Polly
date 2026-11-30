// Sample lessons for the browser (`overlay.html?lesson=lift|zeta|net`, plus `&full`, `&step=3`,
// `&speak`): the window and the kit with no backend. They are also what a good lesson looks like.

import type { ExplainStore } from "./store";

const LIFT = `
const wing = new THREE.Shape();
const pts = [];
for (let i = 0; i <= 40; i++) {
  const x = i / 40, t = 0.12;
  const y = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  pts.push([x * 4 - 2, y * 4 + 0.18 * Math.sin(Math.PI * x)]);
}
for (let i = 40; i >= 0; i--) {
  const x = i / 40, t = 0.12;
  const y = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  pts.push([x * 4 - 2, -y * 4 * 0.55 + 0.18 * Math.sin(Math.PI * x)]);
}
wing.moveTo(...pts[0]);
pts.slice(1).forEach(p => wing.lineTo(...p));
const geo = new THREE.ExtrudeGeometry(wing, { depth: 3, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 });
geo.translate(0, 0, -1.5);
const airfoil = kit.add(new THREE.Mesh(geo, kit.mat("white", { roughness: 0.35 })));
airfoil.rotation.z = -0.12;
kit.label(airfoil, "Airfoil");
for (let k = 0; k < 5; k++) {
  const y = 0.55 + k * 0.32;
  kit.flow([[-4.5, y, 1.2 - k * 0.5], [-2, y + 0.05, 1.2 - k * 0.5], [0, y + 0.12 + 0.08 / (k + 1), 1.2 - k * 0.5], [2, y - 0.05, 1.2 - k * 0.5], [4.5, y - 0.25, 1.2 - k * 0.5]], { color: "sky", speed: 1.5, step: 2 });
  const yl = -0.45 - k * 0.3;
  kit.flow([[-4.5, yl, 1.2 - k * 0.5], [0, yl - 0.02, 1.2 - k * 0.5], [4.5, yl - 0.35, 1.2 - k * 0.5]], { color: "blue", speed: 1, step: 2 });
}
kit.label([0, 1.75, 0], "Fast air, low pressure", { step: 2, color: "sky" });
kit.label([0, -1.4, 0], "Slower air, higher pressure", { step: 2, color: "blue" });
kit.arrow([0.1, 0.3, 0], [0.1, 2.6, 0], { color: "purple", label: "Lift", step: 3, width: 0.07 });
kit.arrow([2.6, -0.6, 0], [3.4, -2.0, 0], { color: "orange", label: "Downwash", step: 4 });
kit.highlight(airfoil, { step: 3, color: "purple" });

const p = kit.plot({ x: [0, 20], y: [0, 1.8], xLabel: "angle of attack (°)", yLabel: "C_L", title: "Lift coefficient" });
p.fn(a => a < 15 ? 0.11 * a : 1.65 - 0.09 * (a - 15) ** 1.5, { color: "purple", label: "lift rises, then stalls", step: 3 });
p.vline(15, { color: "red", step: 5 });
p.label([15, 1.65], "Stall", { color: "red", step: 5 });
const d = p.dot([0, 0], { color: "orange", step: 3 });
kit.onFrame(t => { const a = 7.5 + 7 * Math.sin(t * 0.6); airfoil.rotation.z = -a * Math.PI / 180; d.set([a, 0.11 * a]); });
`;

const ZETA = `
const p = kit.plot({ x: [-3, 3], y: [-2, 40], xLabel: "Re(s)", yLabel: "Im(s)", title: "The complex plane of s" });
p.polygon([[0, -2], [1, -2], [1, 40], [0, 40]], { color: "purple", step: 1, opacity: 0.12 });
p.label([0.15, 34], "Critical strip, 0 < Re(s) < 1", { color: "purple", step: 1 });
p.vline(0.5, { color: "orange", step: 2, width: 2.4 });
p.label([0.5, 4], "Critical line, Re(s) = ½", { color: "orange", step: 2 });
const zeros = [14.1347, 21.022, 25.0109, 30.4249, 32.9351, 37.5862];
p.points(zeros.map(y => [0.5, y]), { color: "red", size: 5.5, step: 3, labels: ["14.13", "21.02", "25.01", "", "", ""] });
p.points([[-2, 0]], { color: "grey", size: 5, step: 4, labels: ["Trivial zero, -2"] });
p.text([2.1, 20], "Every known zero sits on the line", { color: "ink", step: 5 });
`;

const NET = `
const layers = [4, 7, 7, 3];
const gap = 2.2, nodes = [];
const ball = new THREE.SphereGeometry(0.22, 32, 20);
layers.forEach((n, li) => {
  const col = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(ball, kit.mat(li === 0 ? "sky" : li === layers.length - 1 ? "orange" : "purple"));
    m.position.set((li - (layers.length - 1) / 2) * gap, (i - (n - 1) / 2) * 0.72, 0);
    kit.add(m, { step: li === 0 ? 1 : li === layers.length - 1 ? 3 : 2 });
    col.push(m);
  }
  nodes.push(col);
});
for (let li = 0; li < layers.length - 1; li++)
  for (const a of nodes[li]) for (const b of nodes[li + 1])
    kit.line([a.position.toArray(), b.position.toArray()], { color: "grey", width: 1, step: li === 0 ? 2 : 3 });
kit.label(nodes[0][0], "Inputs x", { color: "sky" });
kit.label(nodes[1][0], "Hidden layer: h = σ(Wx + b)", { step: 2 });
kit.label(nodes[3][0], "Outputs", { step: 3, color: "orange" });
kit.flow([nodes[0][1].position.toArray(), nodes[1][3].position.toArray(), nodes[2][2].position.toArray(), nodes[3][1].position.toArray()], { color: "yellow", count: 10, step: 4, size: 0.08 });
kit.label(nodes[2][2], "Signal flows forward", { step: 4, color: "yellow" });
kit.focus(nodes[1], { step: 2 });
kit.focus("all", { step: 3 });
`;

const SAMPLES = {
  lift: {
    title: "How a wing makes lift",
    mode: "3d+2d",
    code: LIFT,
    steps: [
      { title: "The airfoil", say: "This is a wing's cross-section, an airfoil, tilted a little into the oncoming air." },
      { title: "Air speeds up on top", say: "Air over the curved top speeds up and its pressure drops, while air underneath moves slower at higher pressure.", math: ["p + \\tfrac{1}{2}\\rho v^2 = \\text{const}"] },
      { title: "The pressure difference is lift", say: "That pressure difference pushes the wing up. The lift grows with the angle of attack.", math: ["L = \\tfrac{1}{2}\\,\\rho\\, v^2 S\\, C_L"] },
      { title: "Turning the air down", say: "The wing also turns the air downward, and by Newton's third law the air pushes the wing up." },
      { title: "Stall", say: "Past about fifteen degrees the flow separates from the top, lift collapses, and the wing stalls.", code: { lang: "python", text: "import numpy as np\nalpha = np.radians(8)\ncl = 2 * np.pi * alpha   # thin airfoil theory\nprint(round(cl, 2))", output: "0.88" } },
    ],
  },
  zeta: {
    title: "Where the zeta function's zeros live",
    mode: "2d",
    code: ZETA,
    steps: [
      { title: "The critical strip", say: "Every interesting zero of the zeta function lies in this strip, between real part zero and one.", math: ["\\zeta(s) = \\sum_{n=1}^{\\infty} \\frac{1}{n^s}"] },
      { title: "The critical line", say: "Down the middle runs the critical line, where the real part is exactly one half." },
      { title: "The zeros", say: "The first zeros sit at heights fourteen point one, twenty-one, twenty-five, and so on, all on that line." },
      { title: "Trivial zeros", say: "There are also trivial zeros at minus two, minus four and beyond, which are well understood." },
      { title: "The hypothesis", say: "Riemann guessed that every non-trivial zero lies on the line. Trillions have been checked, and nobody has proved it.", math: ["\\zeta(s) = 0,\\ 0<\\operatorname{Re}(s)<1 \\implies \\operatorname{Re}(s) = \\tfrac12"] },
    ],
  },
  net: {
    title: "A tiny neural network",
    mode: "3d",
    code: NET,
    steps: [
      { title: "Inputs", say: "Four numbers come in, one per input neuron." },
      { title: "A hidden layer", say: "Each hidden neuron takes a weighted sum of all inputs, adds a bias and squashes it.", math: ["h = \\sigma(Wx + b)"], code: { lang: "python", text: "import torch\nx = torch.randn(4)\nlayer = torch.nn.Linear(4, 7)\nh = torch.sigmoid(layer(x))\nprint(h.shape)", output: "torch.Size([7])" } },
      { title: "Outputs", say: "Another layer turns those into three outputs, one score per class." },
      { title: "The forward pass", say: "A forward pass is the signal flowing left to right through every layer." },
    ],
  },
} as const;

export function playSample(store: ExplainStore, name: string, opts: { full?: boolean; step?: number; speak?: boolean } = {}): void {
  const lesson = SAMPLES[name as keyof typeof SAMPLES] ?? SAMPLES.lift;
  store.handle({ type: "companion.explain.start", title: lesson.title });
  setTimeout(() => {
    store.handle({ type: "companion.explain.show", id: "sample", lesson });
    if (opts.full) store.setFull(true);
    if (opts.step) setTimeout(() => store.goStep(opts.step!), 1500);
    if (opts.speak) setTimeout(() => store.handle({ type: "companion.explain.speak", id: "sample", lead: "" }), 1500);
  }, 900);
}
