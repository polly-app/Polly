// The lesson window: a white Polly window over the screen. The drawing runs in a sandboxed frame
// (lessonDoc.ts, the kit); beside it, or under it at the normal size, the step Polly is saying with
// its math (KaTeX) and code. It opens at about 44% of the screen; the header drags it, the corner
// resizes it, and one button makes it full screen. It never asks for focus.

import katex from "katex";
import "katex/dist/katex.min.css";
import { useEffect, useMemo, useRef, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { highlight } from "../../office/hub/chat/render/highlight";
import { PixelCanvas } from "../notch/PixelCanvas";
import { drawGlyph, drawMascot, GLYPH, MASCOT } from "../notch/pixels";
import kit from "./kitSource";
import type { CodeExample } from "./lesson";
import { LESSON_SANDBOX, lessonDocument } from "./lessonDoc";
import type { ExplainStore, FrameReport } from "./store";

function TeX({ tex }: { tex: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(tex, { displayMode: true, throwOnError: false, trust: false, strict: "ignore", output: "html" });
    } catch {
      return null;
    }
  }, [tex]);
  return html ? <div className="cp-ls-math" dangerouslySetInnerHTML={{ __html: html }} /> : <pre className="cp-ls-math cp-ls-math-raw">{tex}</pre>;
}

function Code({ code, copy }: { code: CodeExample; copy(text: string): void }) {
  const html = useMemo(() => highlight(code.text, code.lang === "cpp" || code.lang === "c" ? undefined : code.lang), [code]);
  return (
    <div className="cp-ls-code">
      <div className="cp-ls-code-head">
        <span>{code.lang === "text" ? "Code" : code.lang}</span>
        <button type="button" tabIndex={-1} onClick={() => copy(code.text)}>
          Copy
        </button>
      </div>
      <pre>{html !== null ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code.text}</code>}</pre>
      {code.output && (
        <>
          <div className="cp-ls-code-head cp-ls-out-head">
            <span>Output</span>
          </div>
          <pre className="cp-ls-out">
            <code>{code.output}</code>
          </pre>
        </>
      )}
    </div>
  );
}

function Loader({ text }: { text: string }) {
  return (
    <div className="cp-ls-loading" aria-live="polite">
      <PixelCanvas className="cp-ls-loader" w={GLYPH.w} h={GLYPH.h} cell={3} fps={14} running draw={(p, t) => drawGlyph(p, "thinking", t, 0)} />
      <span>{text}</span>
    </div>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
    <path d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

/** The app's copy of a pinch or scroll over the window (register.ts), for the drawing. */
export const NATIVE_ZOOM = "polly-lesson-zoom";

export function LessonWindow({ store, copy }: { store: ExplainStore; copy(text: string): void }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  const frame = useRef<HTMLIFrameElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const sizing = useRef<{ px: number; py: number; w: number; h: number } | null>(null);
  const win = useRef<HTMLDivElement>(null);
  const lesson = view.lesson;

  const doc = useMemo(() => (lesson ? lessonDocument(lesson, view.id, kit) : ""), [lesson, view.id]);

  // The frame's messages: its report, its step count, and the user turning or zooming it.
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data as { source?: string; type?: string; [k: string]: unknown };
      if (m?.source !== "polly-lesson") return;
      if (m.type === "report") {
        store.frameReport({
          ok: m.ok === true,
          error: typeof m.error === "string" ? m.error.slice(0, 600) : "",
          warnings: Array.isArray(m.warnings) ? m.warnings.filter((w): w is string => typeof w === "string").slice(0, 20) : [],
          picture: typeof m.picture === "string" && m.picture.startsWith("data:image/jpeg;base64,") ? m.picture : null,
          ms: typeof m.ms === "number" ? m.ms : null,
        } satisfies FrameReport);
      } else if (m.type === "steps" && typeof m.max === "number") store.frameSteps(m.max);
      // Turning, zooming or sliding in the drawing never touches Polly's voice.
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, [store]);

  // The app's pinches and scrolls go to the drawing (it drops them when it had them itself).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ pinch?: unknown; dy?: unknown }>).detail ?? {};
      const pinch = typeof d.pinch === "number" && Number.isFinite(d.pinch) ? d.pinch : undefined;
      const dy = typeof d.dy === "number" && Number.isFinite(d.dy) ? d.dy : undefined;
      if (pinch !== undefined || dy !== undefined) frame.current?.contentWindow?.postMessage({ type: "nativeZoom", pinch, dy }, "*");
    };
    addEventListener(NATIVE_ZOOM, on);
    return () => removeEventListener(NATIVE_ZOOM, on);
  }, []);

  // The step the window shows goes to the frame.
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: "step", n: view.step }, "*");
  }, [view.step, view.status, view.id]);

  const zoom = (dir: number) => {
    frame.current?.contentWindow?.postMessage({ type: "zoom", dir }, "*");
  };

  const onDown = (e: PointerEvent<HTMLElement>) => {
    if (view.full || (e.target as HTMLElement).closest("button")) return;
    drag.current = { px: e.clientX, py: e.clientY, x: view.at.x, y: view.at.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d) store.moveTo(d.x + e.clientX - d.px, d.y + e.clientY - d.py);
  };
  const onUp = () => void (drag.current = null);

  const onSizeDown = (e: PointerEvent<HTMLElement>) => {
    const r = win.current?.getBoundingClientRect();
    if (!r) return;
    sizing.current = { px: e.clientX, py: e.clientY, w: r.width, h: r.height };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.stopPropagation();
  };
  const onSizeMove = (e: PointerEvent<HTMLElement>) => {
    const s = sizing.current;
    if (s) store.resize(Math.max(480, Math.min(innerWidth - 40, s.w + e.clientX - s.px)), Math.max(420, Math.min(innerHeight - 40, s.h + e.clientY - s.py)));
  };
  const onSizeUp = () => void (sizing.current = null);

  const step = lesson?.steps[Math.min(view.step, lesson.steps.length) - 1];
  const max = view.maxStep;
  const style = view.full ? undefined : { translate: `${view.at.x}px ${view.at.y}px`, ...(view.size ? { width: view.size.w, height: view.size.h } : {}) };

  return (
    <div ref={win} className={view.full ? "cp-ls is-full" : "cp-ls"} data-hit style={style} role="dialog" aria-label={view.title || "Lesson"}>
      <header className="cp-ls-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <PixelCanvas className="cp-ls-mascot" w={MASCOT.w} h={MASCOT.h} cell={1} running={view.status === "building" || view.status === "drawing"} tag={view.status} draw={(p, t) => drawMascot(p, view.status === "building" || view.status === "drawing" ? "thinking" : "idle", t)} />
        <h2>{view.title || "Lesson"}</h2>
        {lesson && max > 1 && <span className="cp-ls-chip">Step {Math.min(view.step, max)} of {max}</span>}
        <button
          type="button"
          tabIndex={-1}
          className={view.voice ? "cp-ls-icon is-on" : "cp-ls-icon"}
          aria-pressed={view.voice}
          aria-label={view.voice ? "Mute Polly's explanation" : "Let Polly explain aloud"}
          title={view.voice ? "Mute Polly" : "Unmute Polly"}
          onClick={() => store.setVoice(!view.voice)}
        >
          <Icon d={view.voice ? "M2 5.2h2.2L7.4 2.5v9L4.2 8.8H2zM9.6 4.6a3.2 3.2 0 0 1 0 4.8M11.2 3a5.4 5.4 0 0 1 0 8" : "M2 5.2h2.2L7.4 2.5v9L4.2 8.8H2zM9.6 5.2l3 3.6M12.6 5.2l-3 3.6"} />
        </button>
        <button type="button" tabIndex={-1} className="cp-ls-icon" aria-label={view.full ? "Exit full screen" : "Full screen"} title={view.full ? "Exit full screen" : "Full screen"} onClick={() => store.setFull(!view.full)}>
          <Icon d={view.full ? "M5 1.5v3.5H1.5M9 1.5v3.5h3.5M5 12.5V9H1.5M9 12.5V9h3.5" : "M1.5 5V1.5H5M9 1.5h3.5V5M1.5 9v3.5H5M12.5 9v3.5H9"} />
        </button>
        <button type="button" tabIndex={-1} className="cp-ls-icon" aria-label="Close" title="Close" onClick={() => store.close()}>
          <Icon d="M2.5 2.5l9 9M11.5 2.5l-9 9" />
        </button>
      </header>

      <div className="cp-ls-body">
        <div className="cp-ls-stage">
          {lesson && <iframe key={view.id} ref={frame} className="cp-ls-frame" title={lesson.title} sandbox={LESSON_SANDBOX} srcDoc={doc} referrerPolicy="no-referrer" tabIndex={-1} />}
          {(view.status === "building" || view.status === "drawing") && <Loader text={view.status === "building" ? "Polly is drawing the lesson" : "Checking the drawing"} />}
          {view.status === "failed" && !lesson && <div className="cp-ls-loading cp-ls-failed">{view.note || "Polly couldn't draw this one."}</div>}
          {lesson && view.status !== "building" && (
            <div className="cp-ls-zoom">
              <button type="button" tabIndex={-1} aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1)}>
                <Icon d="M7 3v8M3 7h8" />
              </button>
              <button type="button" tabIndex={-1} aria-label="Zoom out" title="Zoom out" onClick={() => zoom(-1)}>
                <Icon d="M3 7h8" />
              </button>
              <button type="button" tabIndex={-1} aria-label="Reset view" title="Reset view" onClick={() => zoom(0)}>
                <Icon d="M3.2 5.2A4.2 4.2 0 1 1 3 8.6M3 2.4v2.9h2.9" />
              </button>
            </div>
          )}
        </div>

        <aside className="cp-ls-side">
          {step ? (
            <div className="cp-ls-step" key={`${view.id}-${step.n}`}>
              {step.title && (
                <h3>
                  <b>{step.n}</b>
                  {step.title}
                </h3>
              )}
              <p className="cp-ls-say">{step.say}</p>
              {step.math.map((m, i) => (
                <TeX key={i} tex={m} />
              ))}
              {step.code && <Code code={step.code} copy={copy} />}
            </div>
          ) : (
            <p className="cp-ls-say cp-ls-wait">{view.status === "building" ? "The steps come with the drawing." : ""}</p>
          )}
          {view.note && <p className="cp-ls-note">{view.note}</p>}
        </aside>
      </div>

      <footer className="cp-ls-foot">
        {lesson && max > 1 ? (
          <span className="cp-ls-dots" aria-hidden>
            {Array.from({ length: max }, (_, i) => (
              <button key={i} type="button" tabIndex={-1} className={i + 1 < view.step ? "is-done" : i + 1 === view.step ? "is-now" : ""} onClick={() => store.goStep(i + 1)} />
            ))}
          </span>
        ) : (
          <span />
        )}
        {lesson && max > 1 && (
          <span className="cp-ls-nav">
            <button type="button" tabIndex={-1} className="cp-ls-btn" disabled={view.step <= 1} onClick={() => store.goStep(view.step - 1)}>
              Back
            </button>
            <button type="button" tabIndex={-1} className="cp-ls-btn is-primary" disabled={view.step >= max} onClick={() => store.goStep(view.step + 1)}>
              Next
            </button>
          </span>
        )}
      </footer>
      {!view.full && <span className="cp-ls-grip" onPointerDown={onSizeDown} onPointerMove={onSizeMove} onPointerUp={onSizeUp} onPointerCancel={onSizeUp} aria-hidden />}
    </div>
  );
}
