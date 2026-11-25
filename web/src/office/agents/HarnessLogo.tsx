// A harness's own logo (public/logos/harness, from Lobe Icons 1.104.0). Shown only where a harness
// is chosen (an agent's setup panel, Settings), never on an agent's face or card.
//
// Some marks are app tiles with their own colours (Codex, Kiro, Gemini CLI) and are drawn as they
// are. The rest are one-colour glyphs: Claude Code's crab keeps its orange; OpenCode, Goose and
// Hermes Agent and Cursor CLI take the text colour, so they read in both themes. A harness with no logo gets its
// initial on a quiet tile.

import type { CSSProperties } from "react";
import "./harnessLogo.css";

type Logo = { file: string; kind: "tile" | "glyph" | "mono" };

const LOGOS: Record<string, Logo> = {
  "claude-code": { file: "claude-code", kind: "glyph" },
  codex: { file: "codex", kind: "tile" },
  kiro: { file: "kiro", kind: "tile" },
  gemini: { file: "gemini", kind: "tile" },
  "gemini-cli": { file: "gemini", kind: "tile" },
  cursor: { file: "cursor", kind: "mono" },
  opencode: { file: "opencode", kind: "mono" },
  goose: { file: "goose", kind: "mono" },
  hermes: { file: "hermes", kind: "mono" },
};

const src = (file: string) => `./logos/harness/${file}.svg`;

export function HarnessLogo({ id, name, size = 18 }: { id: string; name: string; size?: number }) {
  const logo = LOGOS[id];
  const style = { "--logo-size": `${size}px` } as CSSProperties;
  if (!logo) {
    return (
      <span className="harness-logo is-letter" style={style} aria-hidden>
        {(name.trim()[0] ?? "?").toUpperCase()}
      </span>
    );
  }
  if (logo.kind === "mono") {
    // The mask is set inline: a relative url() inside a CSS variable resolves against the
    // stylesheet's address, not the page's, and the logo would not be found.
    const mask = `url("${src(logo.file)}")`;
    return (
      <span className="harness-logo is-mono" style={style} aria-hidden>
        <span className="harness-logo-mask" style={{ maskImage: mask, WebkitMaskImage: mask }} />
      </span>
    );
  }
  return (
    <span className={`harness-logo is-${logo.kind}`} style={style} aria-hidden>
      <img src={src(logo.file)} alt="" draggable={false} />
    </span>
  );
}
