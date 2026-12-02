// The memory graph's layout: "you" in the middle, each cluster (People, Work, Mail, Notes, …) on a
// ring around it, and each cluster's nodes spread inside it, nudged by their links. Pure and
// seeded by the node ids, so the same memory always draws the same picture.

export type GraphNode = {
  id: string;
  kind: "me" | "entity" | "item";
  group: string;
  label: string;
  title: string;
  snippet: string;
  weight: number;
  type?: string;
  source?: string;
  facts?: number;
  at?: number;
};
export type GraphEdge = { a: string; b: string; kind: string; weight: number };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };

export type Placed = GraphNode & { x: number; y: number; r: number; phase: number };
export type Cluster = { name: string; x: number; y: number; radius: number; color: string };
export type Layout = { nodes: Placed[]; byId: Map<string, Placed>; clusters: Cluster[]; edges: GraphEdge[]; neighbours: Map<string, Set<string>>; extent: number; bounds: { x: number; y: number; w: number; h: number } };

/** One colour per cluster, deep enough to read on paper. "You" is Polly's violet. */
export const GROUP_COLORS: Record<string, string> = {
  You: "#7c3aed",
  People: "#e8890c",
  Work: "#0f9f8f",
  Places: "#2f6fe4",
  Events: "#db2777",
  Mail: "#0a84ff",
  Messages: "#22a447",
  Notes: "#d4a106",
  Calendar: "#e5484d",
  Files: "#8b5cf6",
  Screenshots: "#5b5bd6",
};
export const colorOf = (group: string) => GROUP_COLORS[group] ?? "#8a8799";

/** The order clusters go round the ring: the people side, then where things came from. */
const ORDER = ["People", "Work", "Places", "Events", "Mail", "Messages", "Calendar", "Notes", "Files", "Screenshots"];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function layout(graph: Graph): Layout {
  const groups = new Map<string, GraphNode[]>();
  for (const n of graph.nodes) {
    if (n.kind === "me") continue;
    const list = groups.get(n.group) ?? [];
    list.push(n);
    groups.set(n.group, list);
  }
  const names = [...groups.keys()].sort((a, b) => (ORDER.indexOf(a) + 99 * +(ORDER.indexOf(a) < 0)) - (ORDER.indexOf(b) + 99 * +(ORDER.indexOf(b) < 0)));
  const ringR = 300 + 22 * Math.max(0, names.length - 4);
  const clusters: Cluster[] = names.map((name, i) => {
    const count = groups.get(name)!.length;
    const angle = -Math.PI / 2 + (i / Math.max(1, names.length)) * Math.PI * 2 + (hash(name) - 0.5) * 0.25;
    const dist = ringR * (0.88 + hash(name + "d") * 0.24);
    return { name, x: Math.cos(angle) * dist, y: Math.sin(angle) * dist * 0.72, radius: 30 + Math.sqrt(count) * 13, color: colorOf(name) };
  });
  const placed: Placed[] = [];
  const me = graph.nodes.find((n) => n.kind === "me");
  if (me) placed.push({ ...me, x: 0, y: 0, r: 7, phase: 0 });
  for (const c of clusters) {
    const list = [...groups.get(c.name)!].sort((a, b) => b.weight - a.weight);
    list.forEach((n, i) => {
      // A sunflower spiral, heaviest in the middle, jittered by the id.
      const t = Math.sqrt((i + 0.5) / list.length);
      const a = i * 2.39996 + hash(n.id) * 0.9;
      const rr = c.radius * t * (0.85 + hash(n.id + "r") * 0.3);
      placed.push({ ...n, x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr, r: 2 + n.weight * 2.6, phase: hash(n.id + "p") * Math.PI * 2 });
    });
  }
  const byId = new Map(placed.map((p) => [p.id, p]));
  const edges = graph.edges.filter((e) => byId.has(e.a) && byId.has(e.b));
  const neighbours = new Map<string, Set<string>>();
  for (const e of edges) {
    (neighbours.get(e.a) ?? neighbours.set(e.a, new Set()).get(e.a)!).add(e.b);
    (neighbours.get(e.b) ?? neighbours.set(e.b, new Set()).get(e.b)!).add(e.a);
  }
  // A few rounds of gentle forces: nodes keep apart inside a cluster and lean toward their links.
  const clusterOf = new Map(clusters.map((c) => [c.name, c]));
  for (let round = 0; round < 60; round++) {
    for (const p of placed) {
      if (p.kind === "me") continue;
      const c = clusterOf.get(p.group)!;
      let fx = (c.x - p.x) * 0.02;
      let fy = (c.y - p.y) * 0.02;
      for (const q of placed) {
        if (q === p || q.group !== p.group) continue;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d2 = dx * dx + dy * dy + 0.01;
        if (d2 < 1600) {
          fx += (dx / d2) * 70;
          fy += (dy / d2) * 70;
        }
      }
      for (const id of neighbours.get(p.id) ?? []) {
        const q = byId.get(id)!;
        fx += (q.x - p.x) * 0.0025;
        fy += (q.y - p.y) * 0.0025;
      }
      p.x += Math.max(-4, Math.min(4, fx));
      p.y += Math.max(-4, Math.min(4, fy));
    }
  }
  const extent = Math.max(260, ...placed.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y) / 0.72))) + 40;
  const xs = placed.map((p) => p.x);
  const ys = placed.map((p) => p.y);
  const pad = 46;
  const bounds = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
  return { nodes: placed, byId, clusters, edges, neighbours, extent, bounds };
}
