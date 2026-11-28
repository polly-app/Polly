// The document a lesson's drawing runs in: the sandboxed frame's `srcdoc`. In order: a content
// security policy that allows inline scripts and styles and data: images, and nothing from the
// network; the lesson's mode; the kit (three.js with it, bundled into one script); then the brain's
// code, inside a function the kit calls. Pure: the kit's text comes in as an argument.

import type { Lesson } from "./lesson";

/** No network at all: the drawing may only run what it carries. */
export const LESSON_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "media-src 'none'",
  "worker-src 'none'",
  "form-action 'none'",
].join("; ");

/** Scripts only: no same origin, no forms, no popups, no top navigation. */
export const LESSON_SANDBOX = "allow-scripts";

/** Text that is safe inside a <script>: nothing in it can end the script early. */
export const inScript = (js: string): string => js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");

/** JSON that is safe inside a <script>. */
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value ?? {})
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

export function lessonDocument(lesson: Pick<Lesson, "mode" | "code">, id: string, kit: string): string {
  const head = [
    "<!doctype html>",
    "<html lang=\"en\" data-code-line=\"@LINE@\">",
    "<head>",
    `<meta http-equiv="Content-Security-Policy" content="${LESSON_POLICY}">`,
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "</head>",
    "<body>",
    '<div id="stage"></div>',
    `<script>window.__lesson=${scriptJson({ mode: lesson.mode, id })};</script>`,
    `<script>${inScript(kit)}</script>`,
    // The kit did not start (it reports why itself when it can): say so rather than wait.
    '<script>if (!window.__runLesson) parent.postMessage({ source: "polly-lesson", type: "report", ok: false, error: "The lesson kit did not start." }, "*");</script>',
    "<script>window.__runLesson && window.__runLesson(async (THREE, kit) => {",
  ].join("\n");
  // The code's first line, so an error's line number is the code's own.
  const line = head.split("\n").length;
  return [head.replace("@LINE@", String(line)), inScript(lesson.code), "});</script>", "</body>", "</html>"].join("\n");
}
