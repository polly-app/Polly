// The document a space is shown in: the frame's `srcdoc`. In order: a content security policy that
// allows the page's own inline styles and scripts and data: images and fonts, and nothing from the
// network; the space kit's styles (and its board templates) with the brand colours as variables; the saved state; the kit's
// script; then the page as the agent wrote it, in <body>. Pure (the kit's two files come in as
// text at build time).

import { brand } from "../../shared/brand";
import boardsCss from "./kit/boards.css?raw";
import fontsCss from "./kit/brandFonts.css?raw";
import kitCss from "./kit/spaceKit.css?raw";
import kitJs from "./kit/spaceKit.js?raw";
import type { SpaceState } from "./types";

/** No network at all: the page may only run what it carries. */
export const SPACE_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
].join("; ");

/** Where the page is shown: the tablet's space page, or a wall screen (no scrollbars). */
export type Surface = "tablet" | "screen";

/** The accent, the chart colours (brand tokens), the design's status colours and the brand palette.
 *  No pink. */
const COLOURS = [
  `--accent:${brand.purple}`,
  `--c1:${brand.purple}`,
  `--c2:${brand.blue}`,
  "--c3:#14b8a6",
  "--c4:#d97706",
  `--c5:${brand.lilac}`,
  "--c6:#6c6979",
  "--good:#16a34a",
  "--warn:#d97706",
  "--bad:#dc2626",
  // The whole brand palette, for pages in Polly's own look.
  `--lilac:${brand.lilac}`,
  `--sky:${brand.blue}`,
  `--lime:${brand.lime}`,
  `--sun:${brand.yellow}`,
  `--navy:${brand.ink}`,
].join(";");

/** JSON that is safe inside a <script>: `<` never appears raw, so no value can end the script. */
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value ?? {})
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

/** The kit's script text, made safe to inline (it holds no `</script>`, checked in the tests). */
const KIT_SCRIPT = kitJs.replace(/<\/script/gi, "<\\/script");

export function spaceDocument(html: string, state: SpaceState = {}, surface: Surface = "tablet"): string {
  return [
    "<!doctype html>",
    `<html lang="en" data-surface="${surface}">`,
    "<head>",
    `<meta http-equiv="Content-Security-Policy" content="${SPACE_POLICY}">`,
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>:root{${COLOURS}}</style>`,
    // Anton and Urbanist, so a page can use the brand's type (`font-family: Anton`).
    `<style>${fontsCss}</style>`,
    `<style>${kitCss}</style>`,
    // The meeting boards' templates (spec meeting-agent): inert unless a page uses `.board`.
    `<style>${boardsCss}</style>`,
    `<script>window.__pollyState=${scriptJson(state)};</script>`,
    `<script>${KIT_SCRIPT}</script>`,
    "</head>",
    "<body>",
    html,
    "</body>",
    "</html>",
  ].join("\n");
}
