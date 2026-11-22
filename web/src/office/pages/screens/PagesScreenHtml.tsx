// A Pages screen as live HTML, over its texture when near enough to read (worldScreen/ScreenHtml).
// The same layout as the picture (pagesPicture.ts), from the same numbers, so the swap moves
// nothing. Colours come in as --pgs-* variables.

import type { CSSProperties } from "react";
import { BAR_HEIGHTS, cardWidth, LINE_POINTS, LIST_ROWS, PAGES_H, PAGES_LAYOUT as L, PAGES_TEXT, PAGES_W, type PagesColours } from "./pagesPicture";
import "./pagesScreen.css";

export function PagesScreenHtml({ colours: c }: { colours: PagesColours }) {
  const cw = cardWidth();
  const iw = cw - L.cards.inset * 2;
  const chartH = L.cards.h - 128 - L.cards.inset;
  const vars = {
    "--pgs-bg": c.background,
    "--pgs-panel": c.panel,
    "--pgs-line": c.line,
    "--pgs-text": c.text,
    "--pgs-muted": c.muted,
    "--pgs-accent": c.accent,
    width: PAGES_W,
    height: PAGES_H,
  } as CSSProperties;
  const barGap = 18;
  const barW = (iw - barGap * (BAR_HEIGHTS.length - 1)) / BAR_HEIGHTS.length;
  return (
    <div className="pgs" style={vars}>
      <header className="pgs-head" style={{ left: L.pad, right: L.pad, top: L.headY }}>
        <span className="pgs-mark" style={{ width: L.mark.w, height: L.mark.h, borderRadius: L.mark.r, marginTop: 4 }} aria-hidden>
          <i style={{ top: 18, width: 22 }} />
          <i style={{ top: 28, width: 22 }} />
          <i style={{ top: 38, width: 14 }} />
        </span>
        <h2 style={{ fontSize: L.titleSize }}>{PAGES_TEXT.title}</h2>
        <span className="pgs-note" style={{ fontSize: L.noteSize }}>
          {PAGES_TEXT.note}
        </span>
      </header>
      {[0, 1, 2].map((i) => (
        <div key={i} className="pgs-card" style={{ left: L.pad + i * (cw + L.cards.gap), top: L.cards.y, width: cw, height: L.cards.h, borderRadius: L.cards.r }} aria-hidden>
          <i className="pgs-bar" style={{ left: L.cards.inset, top: L.cards.inset, width: iw * 0.46, height: 18 }} />
          <i className="pgs-bar" style={{ left: L.cards.inset, top: L.cards.inset + 34, width: iw * 0.28, height: 12 }} />
          <div className="pgs-chart" style={{ left: L.cards.inset, top: 128, width: iw, height: chartH }}>
            {i === 0 && (
              <svg width={iw} height={chartH} viewBox={`0 0 ${iw} ${chartH}`}>
                <polyline points={LINE_POINTS.map(([x, y]) => `${x * iw},${y * chartH}`).join(" ")} />
              </svg>
            )}
            {i === 1 &&
              BAR_HEIGHTS.map((v, k) => <i key={k} className="pgs-col" style={{ left: k * (barW + barGap), width: barW, top: chartH * (1 - v), height: chartH * v }} />)}
            {i === 2 &&
              Array.from({ length: LIST_ROWS }, (_, k) => {
                const y = k * (chartH / LIST_ROWS) + chartH / LIST_ROWS / 2;
                return (
                  <span key={k}>
                    <i className="pgs-dot" style={{ left: 0, top: y - 14 }} />
                    <i className="pgs-bar" style={{ left: 48, top: y - 7, width: iw * (k % 2 ? 0.52 : 0.68), height: 14 }} />
                  </span>
                );
              })}
          </div>
        </div>
      ))}
      <p className="pgs-empty" style={{ left: L.pad, top: L.emptyY, fontSize: L.emptySize }}>
        {PAGES_TEXT.empty}
      </p>
      <p className="pgs-line" style={{ left: L.pad, top: L.lineY, fontSize: L.lineSize }}>
        {PAGES_TEXT.line}
      </p>
    </div>
  );
}
