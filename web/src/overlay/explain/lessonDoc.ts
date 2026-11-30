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

/**
 * The brain's code with a guard at the top of every braced loop (`for`, `while`, `do`): a loop that
 * runs past the kit's limit throws instead of freezing Polly's overlay (the frame may share its
 * thread). Strings, template literals and comments are skipped; a loop without braces is left as it
 * is (the brain is told to use braces).
 */
export function guardLoops(code: string, guard = "__lp();"): string {
  let out = "";
  let i = 0;
  const n = code.length;
  const word = (at: number, w: string) => code.startsWith(w, at) && !/[\w$]/.test(code[at - 1] ?? "") && !/[\w$]/.test(code[at + w.length] ?? "");
  const skipString = (q: string) => {
    let j = i + 1;
    while (j < n && code[j] !== q) j += code[j] === "\\" ? 2 : 1;
    return j + 1;
  };
  while (i < n) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "/") {
      const end = code.indexOf("\n", i);
      const j = end < 0 ? n : end;
      out += code.slice(i, j);
      i = j;
    } else if (c === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      const j = end < 0 ? n : end + 2;
      out += code.slice(i, j);
      i = j;
    } else if (c === '"' || c === "'" || c === "`") {
      const j = skipString(c);
      out += code.slice(i, j);
      i = j;
    } else if (word(i, "do")) {
      let j = i + 2;
      while (j < n && /\s/.test(code[j])) j++;
      out += code.slice(i, j);
      i = j;
      if (code[i] === "{") {
        out += "{" + guard;
        i++;
      }
    } else if (word(i, "for") || word(i, "while")) {
      // Past the condition's parentheses, then the body's brace.
      let j = i + (code[i] === "f" ? 3 : 5);
      while (j < n && /\s/.test(code[j])) j++;
      if (code[j] !== "(") {
        out += code.slice(i, j);
        i = j;
        continue;
      }
      let depth = 0;
      let k = j;
      for (; k < n; k++) {
        const ch = code[k];
        if (ch === '"' || ch === "'" || ch === "`") {
          let m = k + 1;
          while (m < n && code[m] !== ch) m += code[m] === "\\" ? 2 : 1;
          k = m;
        } else if (ch === "(") depth++;
        else if (ch === ")" && --depth === 0) break;
      }
      let b = k + 1;
      while (b < n && /\s/.test(code[b])) b++;
      if (code[b] === "{") {
        out += code.slice(i, b) + "{" + guard;
        i = b + 1;
      } else {
        out += code.slice(i, k + 1);
        i = k + 1;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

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
  return [head.replace("@LINE@", String(line)), inScript(guardLoops(lesson.code)), "});</script>", "</body>", "</html>"].join("\n");
}
