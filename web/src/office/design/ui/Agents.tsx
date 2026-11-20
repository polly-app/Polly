// Agents seen at work: each agent's cursor gliding over the canvas to what it changes, its face,
// and the "is designing" chip on the screens it works on. Cursors live in page space (they pan and
// zoom with the canvas) at a constant size on screen, and never take a click.

import { useEffect, useRef, useState } from "react";
import type { Author } from "../../../shared/design/types";
import { portraitUrl } from "../../characters/catalog";
import { agentColor, cursorOpacity, drift, firstName, glideMs, glidePoint } from "../agents";
import { toScreen } from "../camera";
import { reducedMotion } from "../controller";
import type { Point } from "../geom";
import { useCtl, useEditor } from "../store";

/** An agent's sticker portrait in a ring of its colour (initials when there is no portrait). */
export function AgentFace({ by, size = 20 }: { by: Author; size?: number }) {
  const ctl = useCtl();
  const avatar = by.kind === "agent" ? ctl.avatarOf?.(by) : undefined;
  const [failed, setFailed] = useState(false);
  const color = by.kind === "agent" ? agentColor(by.id) : "var(--de-primary)";
  const initials = by.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className="de-face" style={{ width: size, height: size, background: color, fontSize: size * 0.42, color: by.kind === "agent" ? "#fff" : "var(--de-on-primary)" }} title={by.name} aria-hidden>
      {avatar && !failed ? <img src={portraitUrl(avatar)} alt="" draggable={false} onError={() => setFailed(true)} /> : initials || "?"}
    </span>
  );
}

/** "Mira is designing…" beside a screen's title, in the agent's colour. */
export function WorkChip({ by, compact }: { by: Author; compact?: boolean }) {
  if (compact)
    return (
      <span className="de-work-chip is-compact" style={{ ["--agent" as string]: agentColor(by.id) }} title={`${firstName(by.name)} is designing`}>
        <AgentFace by={by} size={16} />
      </span>
    );
  return (
    <span className="de-work-chip" style={{ ["--agent" as string]: agentColor(by.id) }}>
      <AgentFace by={by} size={16} />
      <span>{firstName(by.name)} is designing</span>
      <span className="de-dots-anim" aria-hidden>
        <i>.</i>
        <i>.</i>
        <i>.</i>
      </span>
    </span>
  );
}

type Motion = { from: Point; to: Point; start: number; dur: number; seed: number };

export function AgentCursors() {
  const ctl = useCtl();
  const cursors = useEditor((s) => s.cursors);
  const els = useRef(new Map<string, HTMLDivElement>());
  const motion = useRef(new Map<string, Motion>());

  // A new target: glide there from wherever the cursor is now.
  useEffect(() => {
    const now = Date.now();
    const reduced = reducedMotion();
    const zoom = ctl.state.camera.zoom;
    for (const [id, c] of Object.entries(cursors)) {
      const m = motion.current.get(id);
      if (!m) {
        // First appearance: arrive from a little up and to the left.
        motion.current.set(id, { from: { x: c.target.x - 80 / zoom, y: c.target.y - 60 / zoom }, to: c.target, start: now, dur: reduced ? 0 : 520, seed: id.length * 1.7 });
        continue;
      }
      if (m.to.x === c.target.x && m.to.y === c.target.y) continue;
      const t = m.dur ? (now - m.start) / m.dur : 1;
      const here = glidePoint(m.from, m.to, Math.min(1, t), reduced);
      const dist = Math.hypot(c.target.x - here.x, c.target.y - here.y) * zoom;
      motion.current.set(id, { ...m, from: here, to: c.target, start: now, dur: reduced ? 0 : glideMs(dist) });
    }
    for (const id of [...motion.current.keys()]) if (!cursors[id]) motion.current.delete(id);
  }, [cursors, ctl]);

  // Every frame: place each cursor on screen (camera, glide, idle drift) and fade it with time.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const s = ctl.state;
      const now = Date.now();
      const reduced = reducedMotion();
      for (const [id, el] of els.current) {
        const c = s.cursors[id];
        const m = motion.current.get(id);
        if (!c || !m) continue;
        const t = m.dur ? (now - m.start) / m.dur : 1;
        const p = toScreen(s.camera, glidePoint(m.from, m.to, Math.min(1, t), reduced));
        const working = !!s.presence[id]?.text;
        const d = t >= 1 && working ? drift(now - m.start - m.dur, m.seed, reduced) : { x: 0, y: 0 };
        el.style.transform = `translate(${(p.x + d.x).toFixed(1)}px, ${(p.y + d.y).toFixed(1)}px)`;
        el.style.opacity = String(cursorOpacity(now - c.at));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ctl]);

  return (
    <div className="de-cursors" aria-hidden>
      {Object.entries(cursors).map(([id, c]) => (
        <div
          key={id}
          className="de-cursor"
          style={{ ["--agent" as string]: agentColor(id) }}
          ref={(el) => {
            if (el) els.current.set(id, el);
            else els.current.delete(id);
          }}
        >
          <svg className="de-cursor-arrow" width="18" height="22" viewBox="0 0 18 22">
            <path d="M2 1.5v16.2l4.6-4.3 2.9 6.6 3-1.3-2.9-6.5h6.3z" />
          </svg>
          <span className="de-cursor-pill">
            <AgentFace by={c.by} size={18} />
            {firstName(c.by.name)}
          </span>
        </div>
      ))}
    </div>
  );
}
