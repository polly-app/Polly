// The design editor's line icons: 24 px grid, 1.7 stroke, round caps, drawn in the text colour.

import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  back: <path d="M15 18l-6-6 6-6" />,
  down: <path d="m6 9 6 6 6-6" />,
  right: <path d="m9 6 6 6-6 6" />,
  move: <path d="M5 3.5 18.5 10l-6 1.8-2.4 6.2L5 3.5Z" />,
  scale: <path d="M14 4h6v6M20 4l-8 8M4 12v8h8M4 20l5-5" />,
  hand: <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6.5m0-3a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.4a6 6 0 0 1-4.6-2.2L4.3 15.5a1.6 1.6 0 0 1 2.4-2.1L8 14.8" />,
  frame: <path d="M8 3v18M16 3v18M3 8h18M3 16h18" />,
  rect: <rect x="4" y="5" width="16" height="14" rx="1.5" />,
  ellipse: <circle cx="12" cy="12" r="8" />,
  line: <path d="M5 19 19 5" />,
  text: <path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6" />,
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m20.5 16-4.5-4.5L7 20" />
    </>
  ),
  vector: (
    <>
      <path d="M5 19c2-8 6-12 14-14" />
      <rect x="3" y="17" width="4" height="4" rx="1" />
      <rect x="17" y="3" width="4" height="4" rx="1" />
    </>
  ),
  group: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" strokeDasharray="3 2.4" />
      <rect x="8" y="8" width="8" height="8" rx="1" />
    </>
  ),
  comment: <path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5Z" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  eyeOff: <path d="M3 3l18 18M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.4M6.2 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5a9.4 9.4 0 0 0 4.2-1M9.9 9.9a2.8 2.8 0 0 0 4 4" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 7.7-1.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  link: <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />,
  share: <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5" />,
  download: <path d="M12 3.5V15M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />,
  upload: <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 19.5h14" />,
  send: <path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" />,
  check: <path d="M20 6 9 17l-5-5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  alignLeft: <path d="M4 3v18M8 7h10v4H8zM8 14h6v4H8z" />,
  alignHCenter: <path d="M12 3v18M6 7h12v4H6zM8.5 14h7v4h-7z" />,
  alignRight: <path d="M20 3v18M6 7h10v4H6zM10 14h6v4h-6z" />,
  alignTop: <path d="M3 4h18M7 8v10h4V8zM14 8v6h4V8z" />,
  alignVCenter: <path d="M3 12h18M7 6v12h4V6zM14 8.5v7h4v-7z" />,
  alignBottom: <path d="M3 20h18M7 6v10h4V6zM14 10v6h4v-6z" />,
  distH: <path d="M4 4v16M20 4v16M10 8h4v8h-4z" />,
  distV: <path d="M4 4h16M4 20h16M8 10h8v4H8z" />,
  row: <path d="M3.5 7h5v10h-5zM9.5 7h5v10h-5zM15.5 7h5v10h-5z" />,
  column: <path d="M7 3.5h10v5H7zM7 9.5h10v5H7zM7 15.5h10v5H7z" />,
  wrap: <path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 16l-2 2 2 2M4 18h5" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  page: <path d="M6 3h8l4 4v14H6zM14 3v4h4" />,
  layers: <path d="m12 3 9 5-9 5-9-5 9-5ZM3 13l9 5 9-5M3 17.5l9 5 9-5" />,
  bookmark: <path d="M6 3.5h12V21l-6-4.5L6 21z" />,
  rotate: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  radius: <path d="M4 20v-8a8 8 0 0 1 8-8h8" />,
  flipH: <path d="M12 3v18M9 7 4 17h5zM15 7l5 10h-5z" />,
  flipV: <path d="M3 12h18M7 9 17 4v5zM7 15l10 5v-5z" />,
  restore: <path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4M12 8v4l3 2" />,
  sparkle: <path d="M12 3.5 13.8 10l6.7 2-6.7 2L12 20.5 10.2 14l-6.7-2 6.7-2Z" />,
  arrowRight: <path d="M4 12h16M14 6l6 6-6 6" />,
  arrowDown: <path d="M12 4v16M6 14l6 6 6-6" />,
  stretch: <path d="M4 4v16M20 4v16M8 12h8M10 9l-2 3 2 3M14 9l2 3-2 3" />,
  gapH: <path d="M4 5v14M20 5v14M10 9v6M14 9v6" />,
  gapV: <path d="M5 4h14M5 20h14M9 10h6M9 14h6" />,
  auto: <path d="M4 12h16M4 8v8M20 8v8M9 12l-2-2M9 12l-2 2M15 12l2-2M15 12l2 2" />,
  padH: <path d="M4 4v16M20 4v16M8 9h8v6H8z" />,
  padV: <path d="M4 4h16M4 20h16M9 8h6v8H9z" />,
  corners: <path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3" />,
  opacity: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  search: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  panelLeft: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M9.5 4.5v15" />
    </>
  ),
  panelRight: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M14.5 4.5v15" />
    </>
  ),
  padding: <path d="M4 4h16v16H4zM8.5 8.5h7v7h-7z" />,
  fit: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  hug: <path d="M8 4 4 8l4 4M16 4l4 4-4 4M4 8h16M8 14l-4 4 4 4M16 14l4 4-4 4" />,
  fill: <path d="M4 4v16M20 4v16M8 12h8M10 9l-3 3 3 3M14 9l3 3-3 3" />,
  fixed: <path d="M4 12h16M4 8v8M20 8v8" />,
  absolute: <path d="M6 4h12v16H6zM10 9h4v4h-4z" />,
  clip: <path d="M6 3v13a2 2 0 0 0 2 2h13M3 6h13a2 2 0 0 1 2 2v13" />,
  dash: <path d="M3 12h4M10 12h4M17 12h4" />,
  shadow: (
    <>
      <rect x="4" y="4" width="12" height="12" rx="2" />
      <path d="M20 8v10a2 2 0 0 1-2 2H8" />
    </>
  ),
  blur: (
    <>
      <circle cx="12" cy="12" r="8" strokeDasharray="2.5 2.5" />
      <circle cx="12" cy="12" r="3.5" />
    </>
  ),
  arrowEnd: <path d="M4 12h16M15 7l5 5-5 5" />,
  textLeft: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  textCenter: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  textRight: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  textJustify: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  vTop: <path d="M4 4h16M12 8v12M8 12l4-4 4 4" />,
  vMiddle: <path d="M4 12h16M12 3v5M12 16v5M9 6l3 2 3-2M9 18l3-2 3 2" />,
  vBottom: <path d="M4 20h16M12 4v12M8 12l4 4 4-4" />,
  underline: <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />,
  strike: <path d="M4 12h16M16 6.5A4 3 0 0 0 12 5c-2.5 0-4 1.3-4 3 0 4 8 2.5 8 7.5 0 1.8-1.7 3.5-4.5 3.5A5 4 0 0 1 7 17" />,
  reference: <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 15l5-5 4 4 2-2 5 5" />,
  design: <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" />,
  zoomIn: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M11 8v6M8 11h6" />,
  zoomOut: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6" />,
  // Menus: edit, arrange, export formats, devices, zoom.
  paste: (
    <>
      <path d="M9 4.5H7A1.5 1.5 0 0 0 5.5 6v13A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 17 4.5h-2" />
      <rect x="9" y="3" width="6" height="3.5" rx="1" />
    </>
  ),
  pasteHere: <path d="M4 4l6.5 16 2.2-6.8L19.5 11 4 4ZM15 15l5 5" />,
  duplicate: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2M14 11v6M11 14h6" />
    </>
  ),
  ungroup: (
    <>
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" />
      <rect x="11.5" y="11.5" width="9" height="9" rx="1.5" strokeDasharray="3 2.4" />
    </>
  ),
  frameSelection: (
    <>
      <path d="M7 3v4M17 3v4M7 17v4M17 17v4M3 7h4M17 7h4M3 17h4M17 17h4" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
    </>
  ),
  toFront: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="1.5" fill="currentColor" fillOpacity="0.18" />
      <path d="M15 4H5.5A1.5 1.5 0 0 0 4 5.5V15" />
    </>
  ),
  forward: (
    <>
      <rect x="7" y="9" width="12" height="11" rx="1.5" />
      <path d="M12 15V3.5M8.5 7 12 3.5 15.5 7" />
    </>
  ),
  backward: (
    <>
      <rect x="7" y="4" width="12" height="11" rx="1.5" />
      <path d="M12 9v11.5M8.5 17l3.5 3.5 3.5-3.5" />
    </>
  ),
  toBack: (
    <>
      <rect x="4" y="4" width="11" height="11" rx="1.5" fill="currentColor" fillOpacity="0.18" />
      <path d="M9 20h9.5a1.5 1.5 0 0 0 1.5-1.5V9" />
    </>
  ),
  pdf: (
    <>
      <path d="M6 3h8l4 4v14H6zM14 3v4h4" />
      <path d="M9 13h6M9 16.5h4" />
    </>
  ),
  code: <path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13" />,
  braces: <path d="M8.5 4C6.5 4 6 5 6 6.5V10c0 1-.7 2-2 2 1.3 0 2 1 2 2v3.5C6 19 6.5 20 8.5 20M15.5 4c2 0 2.5 1 2.5 2.5V10c0 1 .7 2 2 2-1.3 0-2 1-2 2v3.5c0 1.5-.5 2.5-2.5 2.5" />,
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </>
  ),
  tablet: (
    <>
      <rect x="4.5" y="3" width="15" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </>
  ),
  desktop: (
    <>
      <rect x="3" y="4" width="18" height="12.5" rx="2" />
      <path d="M9 20.5h6M12 16.5v4" />
    </>
  ),
  actualSize: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M8 10l1.5-1v6M14.5 10l1.5-1v6M12 10.5v.01M12 13.5v.01" />
    </>
  ),
  fitSelection: (
    <>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1" strokeDasharray="2.4 2" />
    </>
  ),
  version: <path d="M12 7v5l3 2M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4 4v4h4" />,
  files: (
    <>
      <path d="M8 3h7l4 4v11H8zM15 3v4h4" />
      <path d="M5 7v13.5h10" />
    </>
  ),
  edit: <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4" />,
  refresh: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  split: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
};

/** The Figma mark in its five brand colours, drawn square so it sits in line with the icons. */
export function FigmaLogo({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg className={className ? `de-ico de-figma ${className}` : "de-ico de-figma"} width={size} height={size} viewBox="-11 -1.5 60 60" aria-hidden>
      <path fill="#0acf83" d="M9.5 57A9.5 9.5 0 0 0 19 47.5V38H9.5a9.5 9.5 0 0 0 0 19Z" />
      <path fill="#a259ff" d="M0 28.5A9.5 9.5 0 0 1 9.5 19H19v19H9.5A9.5 9.5 0 0 1 0 28.5Z" />
      <path fill="#f24e1e" d="M0 9.5A9.5 9.5 0 0 1 9.5 0H19v19H9.5A9.5 9.5 0 0 1 0 9.5Z" />
      <path fill="#ff7262" d="M19 0h9.5a9.5 9.5 0 0 1 0 19H19V0Z" />
      <path fill="#1abcfe" d="M38 28.5a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0Z" />
    </svg>
  );
}

export type IconName = keyof typeof P;

export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg className={className ? `de-ico ${className}` : "de-ico"} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {P[name] ?? null}
    </svg>
  );
}

/** A layer's icon: its type, and an auto-layout frame's direction. */
export function layerIcon(n: { type: string; layout?: { mode: string } }): string {
  if (n.type === "frame" && n.layout?.mode === "row") return "row";
  if (n.type === "frame" && n.layout?.mode === "column") return "column";
  return TYPE_ICON[n.type] ?? "rect";
}

/** A layer's colour family in the tree: frames, groups, shapes, text and pictures each get a muted hue. */
export function layerKind(n: { type: string }): "frame" | "group" | "shape" | "text" | "image" {
  if (n.type === "frame" || n.type === "group" || n.type === "text" || n.type === "image") return n.type;
  return "shape";
}

export const TYPE_ICON: Record<string, string> = {
  frame: "frame",
  group: "group",
  rect: "rect",
  ellipse: "ellipse",
  line: "line",
  text: "text",
  image: "image",
  vector: "vector",
};
