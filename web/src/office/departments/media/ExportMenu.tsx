// The editor's Export button and its menu: the files a piece can be saved as. A video: the MP4, a
// WebM copy, the frame on screen, the cover still and its captions; a poster: the picture and a PDF.
// Files the maker did not make for this version say so when asked for.

import { useEffect, useRef } from "react";
import type { FilePart } from "../departmentApi";
import { Icon, type IconName } from "../editors/icons";
import type { Item, MediaGroup } from "../types";
import { downloadDataUrl, downloadPart } from "./exportFile";

type Choice = { id: string; icon: IconName; word: string; what: string; run(): void };

type Props = {
  item: Item;
  group: MediaGroup;
  open: boolean;
  onOpen(open: boolean): void;
  /** The frame on screen, as a PNG data URL (null when the stage cannot give one). */
  still(): string | null;
};

export function ExportMenu({ item, group, open, onOpen, still }: Props) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) onOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open, onOpen]);

  const save = (part: FilePart) => () => void downloadPart(item, part);
  const ext = /\.([a-z0-9]{2,4})$/i.exec(item.file)?.[1]?.toUpperCase() ?? "PNG";
  const choices: Choice[] =
    group === "video"
      ? [
          { id: "mp4", icon: "film", word: "Video", what: "MP4, as rendered", run: save("main") },
          { id: "webm", icon: "film", word: "Video for the web", what: "WebM, smaller", run: save("webm") },
          {
            id: "frame",
            icon: "frame",
            word: "This frame",
            what: "PNG of the moment on screen",
            run: () => {
              const url = still();
              if (url) downloadDataUrl(item, url, "frame");
            },
          },
          ...(item.cover ? [{ id: "cover", icon: "image" as IconName, word: "Cover still", what: "PNG", run: save("cover") }] : []),
          { id: "captions", icon: "captions", word: "Captions", what: "WebVTT, when the video has them", run: save("captions") },
        ]
      : [
          { id: "main", icon: "poster", word: "Poster", what: `${ext}, full size`, run: save("main") },
          { id: "pdf", icon: "file", word: "Print", what: "PDF, when the maker made one", run: save("pdf") },
        ];

  return (
    <div className="mse-export" ref={root}>
      <button type="button" className="mse-btn" tabIndex={-1} aria-haspopup="menu" aria-expanded={open} onClick={() => onOpen(!open)} title="Export (E)">
        <Icon name="export" />
        Export
        <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <div className="mse-menu" role="menu" aria-label="Export">
          <p className="mse-menu-head">Save v{item.version} to this Mac</p>
          {choices.map((c) => (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="mse-menu-item"
              onClick={() => {
                onOpen(false);
                c.run();
              }}
            >
              <span className="mse-menu-icon" aria-hidden>
                <Icon name={c.icon} size={16} />
              </span>
              <span className="mse-menu-text">
                <b>{c.word}</b>
                <span>{c.what}</span>
              </span>
              <Icon name="download" size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
