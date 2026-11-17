// A small picture for each app: a line glyph on a sticker tile. The glyphs are drawn in the
// current text colour and the tile reads the theme tokens, so both themes work. An app with no
// glyph shows its first letter.

import type { ReactNode } from "react";

const GLYPHS: Record<string, ReactNode> = {
  // An envelope.
  gmail: (
    <>
      <rect x="3.5" y="6" width="17" height="12.5" rx="2.5" />
      <path d="M4.5 8l7.5 6 7.5-6" />
    </>
  ),
  // A page with lines.
  notion: (
    <>
      <path d="M7 3.5h7.5L19 8v10a2.5 2.5 0 01-2.5 2.5H7A2.5 2.5 0 014.5 18V6A2.5 2.5 0 017 3.5z" />
      <path d="M14.5 3.5V8H19M8.5 12.5h7M8.5 16h5" />
    </>
  ),
  // A channel sign.
  slack: <path d="M9.5 4l-1.5 16M16 4l-1.5 16M4.5 9h16M3.5 15h16" />,
  // Three lines rising.
  linear: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M7 14.5l5-5M9.5 17l6.5-6.5M6.5 11l4-4" />
    </>
  ),
  // A folder.
  googledrive: <path d="M4 8.5A2.5 2.5 0 016.5 6h3l2 2.5h6A2.5 2.5 0 0120 11v5.5a2.5 2.5 0 01-2.5 2.5h-11A2.5 2.5 0 014 16.5z" />,
};

export function AppIcon({ slug, name, size = "md" }: { slug: string; name: string; size?: "sm" | "md" }) {
  const glyph = GLYPHS[slug];
  return (
    <span className="apps-icon" data-size={size} aria-hidden>
      {glyph ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          {glyph}
        </svg>
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
