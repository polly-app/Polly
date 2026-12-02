// The memory as a living map, on paper: "you" in the middle, clusters of people, work and where
// things came from around it, links between them. "You" is Polly's diamond. The colour wash is drawn
// small and ordered-dithered (a 4×4 Bayer pattern) like printed dots, and the points, lines and
// serif titles are drawn sharp on top. Hover a star for its card; click it to open it; drag to move; scroll to zoom.
// The frame loop runs only while the stage is on screen, and not at all with reduced motion.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { colorOf, type Graph, type Layout, layout, type Placed } from "./layout";
import "./memoryGraph.css";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const LEVELS = 3;
const SERIF = 'ui-serif, "New York", Georgia, serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

type Camera = { x: number; y: number; zoom: number };

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function MemoryGraph({
  graph,
  height = 380,
  query = "",
  selected = null,
  onSelect,
  quiet = false,
}: {
  graph: Graph | null;
  height?: number | string;
  query?: string;
  selected?: string | null;
  onSelect?(node: Placed): void;
  /** A smaller, calmer stage (the everyday panel): slower drift, fewer titles. */
  quiet?: boolean;
}) {
  const stage = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const lay = useMemo<Layout | null>(() => (graph && graph.nodes.length ? layout(graph) : null), [graph]);
  const cam = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const hover = useRef<string | null>(null);
  const [tip, setTip] = useState<{ node: Placed; x: number; y: number } | null>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const dirty = useRef(true);
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!lay || !q) return null;
    return new Set(lay.nodes.filter((n) => `${n.title} ${n.snippet}`.toLowerCase().includes(q)).map((n) => n.id));
  }, [lay, q]);

  useEffect(() => {
    cam.current = { x: 0, y: 0, zoom: 1 };
    dirty.current = true;
  }, [lay]);
  useEffect(() => {
    dirty.current = true;
  }, [matches, selected]);

  // Screen position of a world point.
  const toScreen = useCallback(
    (x: number, y: number) => {
      const { w, h } = size.current;
      if (!lay) return { sx: w / 2, sy: h / 2, s: 1 };
      // Fit the stars' own box to the stage, then the user's pan and zoom.
      const b = lay.bounds;
      const base = Math.min(w / b.w, h / b.h);
      const s = base * cam.current.zoom;
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      return { sx: w / 2 + (x - cx + cam.current.x) * s, sy: h / 2 + (y - cy + cam.current.y) * s, s };
    },
    [lay],
  );

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    if (!el || !box) return;
    const ctx = el.getContext("2d")!;
    const glow = document.createElement("canvas");
    const g = glow.getContext("2d", { willReadFrequently: true })!;
    let raf = 0;
    let visible = true;
    let last = 0;

    const resize = () => {
      const r = box.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height, dpr };
      el.width = Math.round(r.width * dpr);
      el.height = Math.round(r.height * dpr);
      glow.width = Math.max(1, Math.round(r.width / 2));
      glow.height = Math.max(1, Math.round(r.height / 2));
      dirty.current = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    const io = new IntersectionObserver((e) => {
      visible = e.some((x) => x.isIntersecting);
      if (visible) loop(performance.now());
    });
    io.observe(box);

    const INK = "23,21,31";
    const draw = (now: number) => {
      const { w, h, dpr } = size.current;
      const t = reduced ? 0 : now / 1000;
      const drift = quiet ? 0.6 : 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!lay) return;
      const focus = selected ?? hover.current;
      const near = focus ? lay.neighbours.get(focus) ?? new Set<string>() : null;
      const pos = new Map<string, { x: number; y: number; s: number }>();
      for (const n of lay.nodes) {
        const fx = n.kind === "me" ? 0 : Math.sin(t * 0.35 * drift + n.phase) * 1.6;
        const fy = n.kind === "me" ? 0 : Math.cos(t * 0.28 * drift + n.phase * 1.3) * 1.6;
        const p = toScreen(n.x + fx, n.y + fy);
        pos.set(n.id, { x: p.sx, y: p.sy, s: p.s });
      }
      const s = pos.values().next().value?.s ?? 1;

      // 1. The colour wash, small, then dithered: coloured ink on paper, its edge a Bayer dissolve.
      const gw = glow.width;
      const gh = glow.height;
      g.clearRect(0, 0, gw, gh);
      g.globalCompositeOperation = "source-over";
      for (const c of lay.clusters) {
        const p = toScreen(c.x, c.y);
        const rad = (c.radius * 1.7 * p.s) / 2;
        const grad = g.createRadialGradient(p.sx / 2, p.sy / 2, 0, p.sx / 2, p.sy / 2, rad);
        const [r, gg, b] = rgb(c.color);
        grad.addColorStop(0, `rgba(${r},${gg},${b},0.16)`);
        grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        g.fillStyle = grad;
        g.fillRect(p.sx / 2 - rad, p.sy / 2 - rad, rad * 2, rad * 2);
      }
      for (const n of lay.nodes) {
        const p = pos.get(n.id)!;
        const lit = n.id === focus || (near?.has(n.id) ?? false) || (matches?.has(n.id) ?? false);
        const dim = (matches && !matches.has(n.id)) || (focus && !lit && n.kind !== "me");
        const twinkle = 0.8 + 0.2 * Math.sin(t * 1.7 + n.phase * 3);
        const a = n.kind === "me" ? 0.75 : (0.3 + 0.35 * n.weight) * twinkle * (lit ? 1.7 : dim ? 0.3 : 1);
        const rad = ((n.kind === "me" ? 44 : 7 + n.r * 2.8) * Math.max(0.7, s) * (lit ? 1.6 : 1)) / 2;
        const [r, gg, bb] = rgb(colorOf(n.group));
        const grad = g.createRadialGradient(p.x / 2, p.y / 2, 0, p.x / 2, p.y / 2, rad);
        grad.addColorStop(0, `rgba(${r},${gg},${bb},${Math.min(1, a)})`);
        grad.addColorStop(0.4, `rgba(${r},${gg},${bb},${Math.min(1, a) * 0.4})`);
        grad.addColorStop(1, `rgba(${r},${gg},${bb},0)`);
        g.fillStyle = grad;
        g.fillRect(p.x / 2 - rad, p.y / 2 - rad, rad * 2, rad * 2);
      }
      if (focus) {
        g.lineWidth = 2.6;
        for (const id of near ?? []) {
          const a = pos.get(focus);
          const b = pos.get(id);
          if (!a || !b) continue;
          const [r, gg, bb] = rgb(colorOf(lay.byId.get(id)!.group));
          g.strokeStyle = `rgba(${r},${gg},${bb},0.5)`;
          g.beginPath();
          g.moveTo(a.x / 2, a.y / 2);
          g.lineTo(b.x / 2, b.y / 2);
          g.stroke();
        }
      }
      const img = g.getImageData(0, 0, gw, gh);
      const d = img.data;
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const i = (y * gw + x) * 4;
          const v = (d[i + 3] / 255) * LEVELS;
          const lo = Math.floor(v);
          // Alpha in a few hard steps: the wash reads as printed dots, the colour stays.
          d[i + 3] = (Math.min(LEVELS, lo + (v - lo > BAYER[(x & 3) + ((y & 3) << 2)] ? 1 : 0)) / LEVELS) * 255;
        }
      }
      g.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(glow, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;

      // 2. Links: all faint ink, the focused node's in its colours.
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = `rgba(${INK},0.075)`;
      ctx.beginPath();
      for (const e of lay.edges) {
        const a = pos.get(e.a)!;
        const b = pos.get(e.b)!;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      if (focus && near) {
        const a = pos.get(focus);
        for (const id of near) {
          const b = pos.get(id);
          if (!a || !b) continue;
          const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
          grad.addColorStop(0, colorOf(lay.byId.get(focus)!.group));
          grad.addColorStop(1, colorOf(lay.byId.get(id)!.group));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // 3. The points. "You" is Polly's diamond: an ink lozenge in a slowly turning, breathing
      //    double outline of violet and magenta.
      for (const n of lay.nodes) {
        const p = pos.get(n.id)!;
        const lit = n.id === focus || (near?.has(n.id) ?? false) || (matches?.has(n.id) ?? false);
        const dim = (matches && !matches.has(n.id)) || (focus && !lit && n.kind !== "me");
        if (n.kind === "me") {
          const diamond = (r: number, turn: number) => {
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
              const ang = turn + (k * Math.PI) / 2;
              const px = p.x + Math.cos(ang) * r;
              const py = p.y + Math.sin(ang) * r;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          };
          const breathe = Math.sin(t * 1.3) * 0.9;
          ctx.fillStyle = "#17151f";
          diamond(8, -Math.PI / 2);
          ctx.fill();
          ctx.fillStyle = "#fff";
          diamond(2.6, -Math.PI / 2);
          ctx.fill();
          const ring = ctx.createLinearGradient(p.x - 16, p.y - 16, p.x + 16, p.y + 16);
          ring.addColorStop(0, "#7c3aed");
          ring.addColorStop(1, "#db2777");
          ctx.strokeStyle = ring;
          ctx.lineWidth = 1.8;
          diamond(15 + breathe, -Math.PI / 2 + t * 0.15);
          ctx.stroke();
          ctx.strokeStyle = `rgba(124,58,237,0.35)`;
          ctx.lineWidth = 1;
          diamond(22 - breathe, -Math.PI / 2 - t * 0.1);
          ctx.stroke();
          continue;
        }
        const r = Math.max(1.4, Math.min(4.4, n.r * Math.max(0.55, s * 0.9))) * (lit ? 1.35 : 1);
        ctx.globalAlpha = dim ? 0.3 : 1;
        ctx.fillStyle = lit ? colorOf(n.group) : "#17151f";
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        if (lit || n.weight > 0.75) {
          ctx.strokeStyle = colorOf(n.group);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 3.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 4. Cluster names in spaced capitals; titles of the points in focus, with a paper halo.
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${quiet ? 9.5 : 10.5}px ${MONO}`;
      for (const c of lay.clusters) {
        const p = toScreen(c.x, c.y);
        ctx.fillStyle = focus || matches ? `rgba(${INK},0.16)` : `rgba(${INK},0.38)`;
        const label = c.name.toUpperCase().split("").join("  ");
        ctx.fillText(label, p.sx, p.sy + (c.radius + 16) * p.s);
      }
      const titled = new Set<string>();
      if (focus) {
        titled.add(focus);
        for (const id of near ?? []) titled.add(id);
      }
      if (matches) for (const id of matches) titled.add(id);
      if (!quiet && !focus && !matches && cam.current.zoom > 1.6) for (const n of lay.nodes) if (n.weight > 0.6) titled.add(n.id);
      ctx.font = `400 ${quiet ? 12.5 : 14}px ${SERIF}`;
      ctx.textAlign = "left";
      ctx.lineJoin = "round";
      for (const id of titled) {
        const n = lay.byId.get(id);
        const p = pos.get(id);
        if (!n || !p || n.kind === "me") continue;
        const text = n.title.length > 42 ? `${n.title.slice(0, 41)}…` : n.title;
        ctx.strokeStyle = "rgba(252,252,253,0.92)";
        ctx.lineWidth = 4;
        ctx.strokeText(text, p.x + 9, p.y);
        ctx.fillStyle = id === focus ? "#17151f" : `rgba(${INK},0.78)`;
        ctx.fillText(text, p.x + 9, p.y);
      }
    };

    const loop = (now: number) => {
      cancelAnimationFrame(raf);
      if (!visible || document.hidden) return;
      // About 30 frames a second is enough for a drift, and halves the dither work.
      if (dirty.current || (!reduced && now - last > 33)) {
        last = now;
        dirty.current = false;
        draw(now);
      }
      if (!reduced || dirty.current) raf = requestAnimationFrame(loop);
    };
    const wake = () => !document.hidden && loop(performance.now());
    document.addEventListener("visibilitychange", wake);
    loop(performance.now());
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [lay, toScreen, matches, selected, quiet, reduced]);

  // --- Pointer: hover card, click to open, drag to move, wheel to zoom -----------------------
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const pick = (clientX: number, clientY: number): Placed | null => {
    if (!lay || !stage.current) return null;
    const r = stage.current.getBoundingClientRect();
    const mx = clientX - r.left;
    const my = clientY - r.top;
    let best: Placed | null = null;
    let bestD = 14 * 14;
    for (const n of lay.nodes) {
      const p = toScreen(n.x, n.y);
      const d = (p.sx - mx) ** 2 + (p.sy - my) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  };
  const onMove = (e: React.PointerEvent) => {
    const dg = drag.current;
    if (dg) {
      const dx = e.clientX - dg.x;
      const dy = e.clientY - dg.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) dg.moved = true;
      if (dg.moved && lay) {
        const { s } = toScreen(0, 0);
        cam.current.x = dg.cx + dx / s;
        cam.current.y = dg.cy + dy / s;
        dirty.current = true;
      }
      return;
    }
    const n = pick(e.clientX, e.clientY);
    if ((n?.id ?? null) !== hover.current) {
      hover.current = n?.id ?? null;
      dirty.current = true;
      if (n && n.kind !== "me" && stage.current) {
        const p = toScreen(n.x, n.y);
        setTip({ node: n, x: p.sx, y: p.sy });
      } else setTip(null);
    }
  };
  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false };
  };
  const onUp = (e: React.PointerEvent) => {
    const dg = drag.current;
    drag.current = null;
    if (dg && !dg.moved && onSelect) {
      const n = pick(e.clientX, e.clientY);
      if (n) onSelect(n);
    }
  };
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const z = cam.current.zoom * Math.exp(-e.deltaY * 0.0022);
      cam.current.zoom = Math.max(0.6, Math.min(4.5, z));
      dirty.current = true;
      setTip(null);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const tipSide = tip && size.current.w && tip.x > size.current.w * 0.6 ? "left" : "right";
  return (
    <div
      ref={stage}
      className="mg-stage"
      style={{ height }}
      onPointerMove={onMove}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerLeave={() => {
        hover.current = null;
        dirty.current = true;
        setTip(null);
      }}
      onDoubleClick={() => {
        cam.current = { x: 0, y: 0, zoom: 1 };
        dirty.current = true;
      }}
    >
      <canvas ref={canvas} className="mg-canvas" aria-hidden />
      {!lay && <p className="mg-empty">Your memory draws itself here after the first build.</p>}
      {tip && (
        <div className={`mg-tip is-${tipSide}`} style={{ left: tip.x, top: tip.y }} role="tooltip">
          <span className="mg-tip-group" style={{ color: colorOf(tip.node.group) }}>
            {tip.node.label}
          </span>
          <b className="mg-tip-title">{tip.node.title}</b>
          {tip.node.snippet && <span className="mg-tip-snippet">{tip.node.snippet}</span>}
          {tip.node.kind === "entity" && !!tip.node.facts && <span className="mg-tip-meta">{tip.node.facts === 1 ? "1 fact" : `${tip.node.facts} facts`} · click to open</span>}
        </div>
      )}
    </div>
  );
}
