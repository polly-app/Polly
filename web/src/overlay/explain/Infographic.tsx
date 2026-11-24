// The 2D kinds as plain SVG and DOM: box, text, icon, arrow on a board; chart, table, timeline and
// flow as panels. No GL, so a 2D card (or the panels beside a 3D one) costs no WebGL context.

import type { ReactNode } from "react";
import { brand } from "../../shared/brand";
import type { ArrowLine, ChartLine, FlowLine, IconName, Line, TableLine, TimelineLine } from "./guards";
import { visible } from "./builder";
import { bars, layoutFlow, linePoints, pie, slicePath } from "./infoMath";

// 24 by 24 outlines, drawn with the stroke. A fixed set: the model names one, it never sends a path.
const ICON_PATHS: Record<IconName, string> = {
  check: "M5 12l5 5 9-10",
  cross: "M6 6l12 12M18 6L6 18",
  arrow: "M4 12h15M13 6l6 6-6 6",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
  cloud: "M7 18a4 4 0 010-8 5 5 0 019.5-1A4.5 4.5 0 0117 18z",
  gear: "M12 9a3 3 0 100 6 3 3 0 000-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1",
  heart: "M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z",
  info: "M12 8v.01M12 11v6M12 3a9 9 0 100 18 9 9 0 000-18z",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  warning: "M12 4l9 16H3zM12 10v4M12 17v.01",
};

export function Icon({ name, size = 22 }: { name: IconName; size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

const SERIES = [brand.purple, brand.blue, brand.yellow, brand.lime, brand.lilac];

function Chart({ c }: { c: ChartLine }) {
  const W = 300;
  const H = 120;
  return (
    <section className="cp-ex-panel">
      {c.title && <h3>{c.title}</h3>}
      {c.type === "bar" && (
        <svg viewBox={`-4 -4 ${W + 8} ${H + 30}`} role="img" aria-label={c.title || "Bar chart"}>
          {bars(c.data, W, H).bars.map((b, i) => (
            <g key={i}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill={SERIES[0]} />
              <text x={b.x + b.w / 2} y={b.y - 3} textAnchor="middle" className="cp-ex-num">{b.value}</text>
              <text x={b.x + b.w / 2} y={H + 14} textAnchor="middle" className="cp-ex-axis">{b.label}</text>
            </g>
          ))}
          <line x1={0} y1={H} x2={W} y2={H} className="cp-ex-rule" />
        </svg>
      )}
      {c.type === "line" && (
        <svg viewBox={`-4 -8 ${W + 8} ${H + 34}`} role="img" aria-label={c.title || "Line chart"}>
          {(() => {
            const { points } = linePoints(c.data, W, H);
            return (
              <>
                <polyline points={points.map((p) => p.join(",")).join(" ")} fill="none" stroke={SERIES[0]} strokeWidth={2.5} strokeLinejoin="round" />
                {points.map((p, i) => (
                  <g key={i}>
                    <circle cx={p[0]} cy={p[1]} r={3.5} fill={SERIES[0]} />
                    <text x={p[0]} y={H + 14} textAnchor="middle" className="cp-ex-axis">{c.data[i][0]}</text>
                  </g>
                ))}
              </>
            );
          })()}
          <line x1={0} y1={H} x2={W} y2={H} className="cp-ex-rule" />
        </svg>
      )}
      {c.type === "pie" && (
        <div className="cp-ex-pie">
          <svg viewBox="0 0 120 120" role="img" aria-label={c.title || "Pie chart"}>
            {pie(c.data).map((a, i) => a.share > 0 && <path key={i} d={slicePath(60, 60, 56, a.from, a.to)} fill={SERIES[i % SERIES.length]} stroke={brand.white} strokeWidth={2} />)}
          </svg>
          <ul>
            {pie(c.data).map((a, i) => (
              <li key={i}>
                <i style={{ background: SERIES[i % SERIES.length] }} />
                {a.label} <b>{Math.round(a.share * 100)}%</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Table({ t }: { t: TableLine }) {
  return (
    <section className="cp-ex-panel">
      {t.title && <h3>{t.title}</h3>}
      <table>
        <thead><tr>{t.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{t.rows.map((r, i) => <tr key={i}>{t.head.map((_, j) => <td key={j}>{r[j] ?? ""}</td>)}</tr>)}</tbody>
      </table>
    </section>
  );
}

function Timeline({ t }: { t: TimelineLine }) {
  return (
    <section className="cp-ex-panel">
      {t.title && <h3>{t.title}</h3>}
      <ol className="cp-ex-timeline">{t.items.map((it, i) => <li key={i}><b>{it.at}</b><span>{it.text}</span></li>)}</ol>
    </section>
  );
}

function Flow({ f }: { f: FlowLine }) {
  const nodes = layoutFlow(f);
  const at = new Map(nodes.map((n) => [n.id, n]));
  return (
    <section className="cp-ex-panel">
      {f.title && <h3>{f.title}</h3>}
      <div className="cp-ex-flow">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {f.edges.map(([a, b], i) => {
            const p = at.get(a)!;
            const q = at.get(b)!;
            return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="cp-ex-edge" vectorEffect="non-scaling-stroke" />;
          })}
        </svg>
        {nodes.map((n) => <div key={n.id} className="cp-ex-node" style={{ left: `${n.x}%`, top: `${n.y}%` }}>{n.text}</div>)}
      </div>
    </section>
  );
}

function Arrow2D({ a }: { a: ArrowLine }) {
  const [x1, y1] = a.from;
  const [x2, y2] = a.to;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const head = (s: number) => `${x2 - 3 * Math.cos(ang - s)},${y2 - 3 * Math.sin(ang - s)}`;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} className="cp-ex-edge" vectorEffect="non-scaling-stroke" />
      <polyline points={`${head(0.5)} ${x2},${y2} ${head(-0.5)}`} className="cp-ex-edge" fill="none" vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/** The board (box, text, icon, 2D arrows) and the panels, for the lines whose step is reached. */
export function Infographic({ cards, arrows, shown }: { cards: Line[]; arrows: ArrowLine[]; shown: number }): ReactNode {
  const live = cards.filter((c) => "step" in c && visible(c, shown));
  const board = live.filter((c) => c.k === "box" || c.k === "text" || c.k === "icon");
  const flat = arrows.filter((a) => a.from.length === 2 && visible(a, shown));
  return (
    <div className="cp-ex-2d">
      {(board.length > 0 || flat.length > 0) && (
        <div className="cp-ex-board">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{flat.map((a, i) => <Arrow2D key={i} a={a} />)}</svg>
          {board.map((c, i) =>
            c.k === "box" ? <div key={i} className="cp-ex-box" style={{ left: `${c.pos[0]}%`, top: `${c.pos[1]}%`, width: `${c.size[0]}%`, minHeight: `${c.size[1]}%` }}>{c.text}</div>
            : c.k === "text" ? <div key={i} className="cp-ex-text" style={{ left: `${c.pos[0]}%`, top: `${c.pos[1]}%` }}>{c.text}</div>
            : c.k === "icon" ? <div key={i} className="cp-ex-icon" style={{ left: `${c.pos[0]}%`, top: `${c.pos[1]}%` }}><Icon name={c.name} />{c.text && <span>{c.text}</span>}</div>
            : null,
          )}
        </div>
      )}
      {live.map((c, i) => (c.k === "chart" ? <Chart key={i} c={c} /> : c.k === "table" ? <Table key={i} t={c} /> : c.k === "timeline" ? <Timeline key={i} t={c} /> : c.k === "flow" ? <Flow key={i} f={c} /> : null))}
    </div>
  );
}
