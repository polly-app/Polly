// What a kind of department looks like once it has moved into a tower, drawn flat for the
// catalog: the tower's base with the two banners, the sign at the entrance and the look's
// landmark, in the kind's accent. Colours come from CSS tokens.

import type { Look } from "./types";

export function KindPicture({ look, sign }: { look: Look; sign: string }) {
  return (
    <svg className="dpt-kindpic" viewBox="0 0 220 140" role="img" aria-label={`${sign}: banners, a sign and a landmark at its tower`}>
      <ellipse cx="110" cy="128" rx="104" ry="9" className="kp-ground" />
      {/* The tower rising out of the frame, with its glazing grid. */}
      <rect x="52" y="-4" width="116" height="128" className="kp-wall" />
      {[0, 1, 2, 3, 4, 5].map((r) => (
        <rect key={r} x="58" y={4 + r * 17} width="104" height="11" rx="1.5" className="kp-glass" />
      ))}
      {/* The entrance and its canopy. */}
      <rect x="92" y="104" width="36" height="20" className="kp-door" />
      <rect x="84" y="100" width="52" height="5" rx="1" className="kp-roof" />
      {/* The two banners. */}
      {[60, 146].map((x) => (
        <g key={x}>
          <rect x={x - 2} y="10" width="18" height="3" className="kp-roof" />
          <rect x={x} y="12" width="14" height="72" rx="1" className="kp-band" />
          <rect x={x + 3} y="18" width="8" height="60" rx="1" className="kp-lit" opacity="0.35" />
        </g>
      ))}
      {/* The sign at the entrance. */}
      <rect x="150" y="98" width="16" height="26" rx="2" className="kp-sign" />
      {look === "studio" ? (
        <g transform="rotate(8 34 124)">
          <rect x="29" y="70" width="10" height="44" className="kp-band" />
          <path d="M29 70 L34 56 L39 70 Z" className="kp-wood" />
          <path d="M32.6 60 L34 56 L35.4 60 Z" className="kp-door" />
          <rect x="29" y="114" width="10" height="7" className="kp-glass" />
        </g>
      ) : (
        <g>
          <circle cx="34" cy="104" r="15" className="kp-band" />
          <circle cx="34" cy="104" r="5" className="kp-door" />
        </g>
      )}
    </svg>
  );
}
