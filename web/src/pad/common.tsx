// Pieces every game on the phone uses: the card for a game that has not started (press Start on
// the Mac, drawn as a small looping picture), the round clock ring, and the big result that pops
// after a ball or a dart (Strike, Treble 20, Checkout).

import { type ReactNode, useEffect, useState } from "react";

/** The game's lobby: nothing to do here until Start is pressed on the Mac. */
export function WaitForStart({ game, count, children }: { game: string; count: number | null; children?: ReactNode }) {
  return (
    <div className="pad-card pad-wait pad-enter">
      <svg viewBox="0 0 160 92" className="pad-wait-art" aria-hidden="true">
        {/* The Mac, its lobby card, and the Start button being pressed. */}
        <rect x="22" y="6" width="116" height="70" rx="7" className="pad-art-mac" />
        <rect x="28" y="12" width="104" height="58" rx="3" className="pad-art-screen" />
        <rect x="80" y="18" width="46" height="46" rx="5" className="pad-art-cardbox" />
        <rect x="85" y="24" width="24" height="4" rx="2" className="pad-art-text" />
        <rect x="85" y="32" width="34" height="4" rx="2" className="pad-art-text pad-art-faint" />
        <rect x="85" y="50" width="36" height="9" rx="3" className="pad-art-start" />
        <path d="M10 82 H150" className="pad-art-base" />
        <g className="pad-art-cursor">
          <path d="M0 0 L0 13 L3.4 9.8 L6 15 L8.2 14 L5.6 9 L10 9 Z" />
        </g>
        <circle cx="103" cy="54.5" r="9" className="pad-art-press" />
      </svg>
      <div className="pad-wait-text">
        <div className="pad-kicker">{game} · Not started yet</div>
        <div className="pad-line">Press Start on your Mac</div>
        <p className="pad-copy">{count && count > 1 ? `${count} players are in. ` : ""}This page turns into your controls as soon as the game starts.</p>
      </div>
      {children}
    </div>
  );
}

/** A ring that empties as the round's time runs out, with the seconds in the middle. */
export function ClockRing({ left, total }: { left: number; total: number }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="pad-ring" data-low={left <= 10 || undefined} aria-label={`${left} seconds left`}>
      <svg viewBox="0 0 44 44">
        <circle cx="22" cy="22" r={r} className="pad-ring-track" />
        <circle cx="22" cy="22" r={r} className="pad-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - share)} />
      </svg>
      <span>{left}</span>
    </div>
  );
}

export type Burst = { id: number; title: string; sub?: string; big: boolean };

/** The result over the play area: pops in, holds, fades. Big ones get rays behind them. */
export function BurstPop({ burst, ms = 1900 }: { burst: Burst | null; ms?: number }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!burst) return;
    setShown(burst.id);
    const t = setTimeout(() => setShown((x) => (x === burst.id ? null : x)), ms);
    return () => clearTimeout(t);
  }, [burst, ms]);
  if (!burst || shown !== burst.id) return null;
  return (
    <div className="pad-burst" data-big={burst.big || undefined} key={burst.id} aria-live="polite" style={{ animationDuration: `${ms}ms` }}>
      {burst.big && <div className="pad-burst-rays" />}
      <strong>{burst.title}</strong>
      {burst.sub && <span>{burst.sub}</span>}
    </div>
  );
}

/** Whether the person asked for less motion. */
export const lessMotion = (): boolean => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};
