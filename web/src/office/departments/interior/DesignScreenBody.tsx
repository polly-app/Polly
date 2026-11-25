// What the UI Studio's wall screen shows, on the screen's 1024 x 576 grid: the design file's live
// canvas as the editor draws it, read-only. A slim header (the file's name, its state in words,
// who makes it), the layers on the left, the canvas fitted to the rest. The properties panel is
// folded away, except on the staged sample a floor shows before it has a design, where a layer is
// shown selected with its properties. Drawn twice: as the live HTML up close (ScreenHtml), and
// hidden, for the texture painted from it (DesignWallScreen.tsx).

import type { CSSProperties } from "react";
import type { DesignDoc } from "../../../shared/design/types";
import { CanvasPreview, LayerTree, NodeInspector } from "../../design/CanvasPreview";
import { SCREEN_H, SCREEN_W } from "./studioScreen";
import "./studioScreenHtml.css";

export type DesignHeader = {
  title: string;
  /** "Waiting for you", "Being made", "Approved"; null on the sample. */
  state: string | null;
  tone: "waiting" | "making" | "done" | null;
  /** Who makes it ("Nova"), or "". */
  who: string;
  version: number;
};

type Props = {
  header: DesignHeader;
  doc: DesignDoc | null;
  assets: (asset: string) => string;
  /** The layer shown selected, with its properties (the sample's); null folds the properties away. */
  selected: string | null;
  accent: string;
  /** A picture of the file to show while it cannot be loaded (its cover), or null. */
  cover?: string | null;
  /** Framed in the accent: the screen F acts on. */
  targeted?: boolean;
};

const PAD = 8;
const HEAD_H = 38;
const LAYERS_W = 196;
const PROPS_W = 184;

export function DesignScreenBody({ header, doc, assets, selected, accent, cover = null, targeted = false }: Props) {
  const bodyH = SCREEN_H - PAD * 3 - HEAD_H;
  const canvasW = SCREEN_W - PAD * 2 - LAYERS_W - PAD - (selected ? PROPS_W + PAD : 0);
  return (
    <div className="dsh" style={{ width: SCREEN_W, height: SCREEN_H, "--cpv-accent": accent } as CSSProperties}>
      <header className="dsh-head" style={{ height: HEAD_H }}>
        <h2>{header.title}</h2>
        {header.version > 1 && <span className="dsh-version">v{header.version}</span>}
        <span className="dsh-gap" />
        {header.state && (
          <span className="dsh-state" data-tone={header.tone ?? undefined}>
            {header.state}
          </span>
        )}
        {header.who && <span className="dsh-who">{header.who}</span>}
      </header>
      <div className="dsh-body" style={{ height: bodyH }}>
        <aside className="dsh-panel" style={{ width: LAYERS_W }}>
          {doc && <LayerTree doc={doc} selected={selected} max={22} />}
        </aside>
        <div className="dsh-panel dsh-stage" style={{ width: canvasW }}>
          {doc ? (
            <CanvasPreview doc={doc} width={canvasW} height={bodyH} assets={assets} selected={selected} />
          ) : (
            <div className="dsh-empty" data-dots="20 0 0">{cover && <img src={cover} alt="" draggable={false} />}</div>
          )}
        </div>
        {selected && doc && (
          <aside className="dsh-panel" style={{ width: PROPS_W }}>
            <NodeInspector doc={doc} id={selected} />
          </aside>
        )}
      </div>
      {targeted && <i className="dsh-target" style={{ borderColor: accent }} />}
    </div>
  );
}
