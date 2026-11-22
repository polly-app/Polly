// A space screen that shows no space, as live HTML over its picture when near enough to read
// (worldScreen/ScreenHtml). The same layout as the picture (emptyPicture.ts), from the same numbers,
// so the swap moves nothing. Colours come in as --sps-* variables.

import type { CSSProperties } from "react";
import { BAR_HEIGHTS, cardWidth, LINE_POINTS, LIST_ROWS, EMPTY_H, EMPTY_LAYOUT as L, EMPTY_TEXT, EMPTY_W, type EmptyColours } from "./emptyPicture";
import "./emptyScreen.css";

export function EmptyScreenHtml({ colours: c }: { colours: EmptyColours }) {
  const cw = cardWidth();
  const iw = cw - L.cards.inset * 2;
  const chartH = L.cards.h - 128 - L.cards.inset;
  const vars = {
    "--sps-bg": c.background,
    "--sps-panel": c.panel,
    "--sps-line": c.line,
    "--sps-text": c.text,
    "--sps-muted": c.muted,
    "--sps-accent": c.accent,
    width: EMPTY_W,
    height: EMPTY_H,
  } as CSSProperties;
  const barGap = 18;
  const barW = (iw - barGap * (BAR_HEIGHTS.length - 1)) / BAR_HEIGHTS.length;
  return (
    <div className="sps" style={vars}>
      <header className="sps-head" style={{ left: L.pad, right: L.pad, top: L.headY }}>
        <span className="sps-mark" style={{ width: L.mark.w, height: L.mark.h, borderRadius: L.mark.r, marginTop: 4 }} aria-hidden>
          <i style={{ top: 18, width: 22 }} />
          <i style={{ top: 28, width: 22 }} />
          <i style={{ top: 38, width: 14 }} />
        </span>
        <h2 style={{ fontSize: L.titleSize }}>{EMPTY_TEXT.title}</h2>
        <span className="sps-note" style={{ fontSize: L.noteSize }}>
          {EMPTY_TEXT.note}
        </span>
      </header>
      {[0, 1, 2].map((i) => (
        <div key={i} className="sps-card" style={{ left: L.pad + i * (cw + L.cards.gap), top: L.cards.y, width: cw, height: L.cards.h, borderRadius: L.cards.r }} aria-hidden>
          <i className="sps-bar" style={{ left: L.cards.inset, top: L.cards.inset, width: iw * 0.46, height: 18 }} />
          <i className="sps-bar" style={{ left: L.cards.inset, top: L.cards.inset + 34, width: iw * 0.28, height: 12 }} />
          <div className="sps-chart" style={{ left: L.cards.inset, top: 128, width: iw, height: chartH }}>
            {i === 0 && (
              <svg width={iw} height={chartH} viewBox={`0 0 ${iw} ${chartH}`}>
                <polyline points={LINE_POINTS.map(([x, y]) => `${x * iw},${y * chartH}`).join(" ")} />
              </svg>
            )}
            {i === 1 &&
              BAR_HEIGHTS.map((v, k) => <i key={k} className="sps-col" style={{ left: k * (barW + barGap), width: barW, top: chartH * (1 - v), height: chartH * v }} />)}
            {i === 2 &&
              Array.from({ length: LIST_ROWS }, (_, k) => {
                const y = k * (chartH / LIST_ROWS) + chartH / LIST_ROWS / 2;
                return (
                  <span key={k}>
                    <i className="sps-dot" style={{ left: 0, top: y - 14 }} />
                    <i className="sps-bar" style={{ left: 48, top: y - 7, width: iw * (k % 2 ? 0.52 : 0.68), height: 14 }} />
                  </span>
                );
              })}
          </div>
        </div>
      ))}
      <p className="sps-empty" style={{ left: L.pad, top: L.emptyY, fontSize: L.emptySize }}>
        {EMPTY_TEXT.empty}
      </p>
      <p className="sps-line" style={{ left: L.pad, top: L.lineY, fontSize: L.lineSize }}>
        {EMPTY_TEXT.line}
      </p>
    </div>
  );
}
