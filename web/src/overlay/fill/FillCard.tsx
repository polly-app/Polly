import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Orbit } from "./Orbit";
import { type FillStore, place, type Rect } from "./store";

const TITLE: Record<string, string> = {
  draft: "Draft",
  filling: "Writing it in",
  done: "Done",
  error: "Fill",
};

/**
 * Fill at the field. While the draft is written there is no card: only Polly's orbit tightening
 * round the caret and a thin outline of printed dots round the field. When the draft is ready the
 * orbit lands in the caret and the card rises under the field with the text as it will go in and
 * the keys (Tab puts it in, Esc closes). It never sends: the text lands in the field and stops.
 */
export function FillCard({ store }: { store: FillStore }) {
  const v = useSyncExternalStore(store.subscribe, store.get, store.get);
  const card = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 400, h: 130 });
  const [landing, setLanding] = useState(false);
  const was = useRef(v.state);
  useEffect(() => {
    if (was.current === "thinking" && v.state === "draft") {
      setLanding(true);
      const t = setTimeout(() => setLanding(false), 900);
      was.current = v.state;
      return () => clearTimeout(t);
    }
    was.current = v.state;
  }, [v.state]);
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (Math.abs(r.width - size.w) > 1 || Math.abs(r.height - size.h) > 1) setSize({ w: r.width, h: r.height });
  });
  if (v.state === "hidden") return null;
  const at = place(v.rect, size, { w: innerWidth, h: innerHeight });
  const caret = caretPoint(v.caret, v.rect);
  const showOrbit = caret && (v.state === "thinking" || landing);
  return (
    <>
      {v.rect && (v.state === "thinking" || landing) && <FieldAura rect={v.rect} fading={landing} />}
      {showOrbit && <Orbit key={`${Math.round(caret.x)}:${Math.round(caret.y)}`} x={caret.x} y={caret.y} caretH={caret.h} landing={landing} />}
      {v.state !== "thinking" && (
        <div
          ref={card}
          className={`cp-fill is-${v.state}${at.above ? " is-above" : ""}${landing ? " is-landing" : ""}`}
          data-hit
          role="dialog"
          aria-label="Fill"
          style={{ left: at.left, top: at.top }}
        >
          <div className="cp-fill-top">
            <i className="cp-fill-mark" aria-hidden />
            <span className="cp-fill-title">{TITLE[v.state] ?? "Fill"}</span>
            {v.app && <span className="cp-fill-app">for {v.app}</span>}
            {v.usedMemory && v.state === "draft" && <span className="cp-fill-mem">from your memory</span>}
          </div>
          {(v.state === "draft" || v.state === "filling") && <div className="cp-fill-text">{v.text}</div>}
          {v.state === "error" && <div className="cp-fill-note">{v.text}</div>}
          {v.state === "draft" && (
            <div className="cp-fill-foot">
              <span className="cp-fill-keys">
                <kbd>tab</kbd> put it in <kbd>esc</kbd> close
              </span>
              <span className="cp-fill-buttons">
                <button type="button" className="cp-fill-btn" onClick={store.dismiss}>
                  Close
                </button>
                <button type="button" className="cp-fill-btn is-primary" onClick={store.accept}>
                  Insert
                </button>
              </span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function caretPoint(caret: Rect | null, rect: Rect | null): { x: number; y: number; h: number } | null {
  if (caret && caret.h > 0) return { x: caret.x + caret.w / 2, y: caret.y + caret.h / 2, h: Math.min(40, caret.h) };
  if (rect) return { x: rect.x + 18, y: rect.y + Math.min(rect.h, 44) / 2, h: Math.min(22, rect.h * 0.6) };
  return null;
}

/** A thin outline of printed dots round the field, its colour turning slowly. */
function FieldAura({ rect, fading }: { rect: Rect; fading: boolean }) {
  return (
    <span
      className={`cp-aura${fading ? " is-fading" : ""}`}
      data-show
      style={{ left: rect.x - 5, top: rect.y - 5, width: rect.w + 10, height: Math.min(rect.h, 260) + 10 }}
      aria-hidden
    />
  );
}
