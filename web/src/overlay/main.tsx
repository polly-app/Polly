import { StrictMode, useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";
import "../office/ui/puffy.css";
import "./overlay.css";
import "./notch/notch.css";
import { isNative, send, subscribe, type BridgeMessage } from "../shared/bridge";
import { features, type FeatureContext } from "./features";
import { playDemo, stateAt, DEMO_MOMENTS } from "./demo/demo";
import { Notch } from "./notch/Notch";
import { initialNotch, reduceNotch, type NotchEvent } from "./notch/reducer";
import { DEFAULT_NOTCH, type Size } from "./notch/shape";
import { useHitRects } from "./notch/useHitRects";

// Rendered in a transparent panel above all apps. The panel is click-through except inside the
// rectangles of the parts marked `data-hit` (see notch/hitRects.ts). Two things draw here: the
// notch (the companion's states) and the dev card (`overlay.showCard`, Debug "Send a test card").
type Card = { title: string; body: string };

const NOTCH_EVENTS = /^(companion\.(ptt|looking|level|permission|live\.|esc\.|stopAll$)|notch\.)/;
const params = new URLSearchParams(location.search);

/** The dev card (Debug "Send a test card"). Drag it to move it. */
function DevCard({ card }: { card: Card }) {
  const [at, setAt] = useState({ x: 0, y: 0 });
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = { px: e.clientX, py: e.clientY, ...at };
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setAt({ x: start.x + m.clientX - start.px, y: start.y + m.clientY - start.py });
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  return (
    <div className="overlay-card pf" data-hit style={{ translate: `${at.x}px ${at.y}px` }} onPointerDown={onDown}>
      <h1>{card.title}</h1>
      <p>{card.body}</p>
    </div>
  );
}

function Overlay() {
  const [state, dispatch] = useReducer(reduceNotch, params.has("at") ? stateAt(DEMO_MOMENTS[params.get("at") ?? ""] ?? 0) : initialNotch);
  const [card, setCard] = useState<Card | null>(null);
  const [notch, setNotch] = useState<Size>(DEFAULT_NOTCH);
  const [viewportW, setViewportW] = useState(innerWidth);

  useHitRects(send);

  useEffect(() => {
    const resize = () => setViewportW(innerWidth);
    addEventListener("resize", resize);
    return () => removeEventListener("resize", resize);
  }, []);

  useEffect(
    () =>
      subscribe((msg: BridgeMessage) => {
        if (msg.type === "overlay.showCard") setCard({ title: String(msg.title), body: String(msg.body) });
        else if (msg.type === "overlay.clear") setCard(null);
        else if (msg.type === "companion.display") {
          const n = msg.notch as Partial<Size> | undefined;
          if (n && Number.isFinite(n.w) && Number.isFinite(n.h) && n.w! > 0 && n.h! > 0) setNotch({ w: n.w!, h: n.h! });
        } else if (NOTCH_EVENTS.test(msg.type)) dispatch(msg as NotchEvent);
      }),
    [],
  );

  // Features start once and get the same doors the page uses.
  const ctx = useMemo<FeatureContext>(() => ({ dispatch, send, subscribe }), []);
  useEffect(() => {
    const stops = features.map((f) => f.start?.(ctx));
    return () => stops.forEach((s) => s?.());
  }, [ctx]);

  // An error line shows for a few seconds, then the notch folds.
  const error = state.captions.error;
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => dispatch({ type: "notch.fold" }), 5000);
    return () => clearTimeout(t);
  }, [error]);

  // Esc pressed once: the hint to press it again goes when the app stops counting.
  useEffect(() => {
    if (!state.armed) return;
    const t = setTimeout(() => dispatch({ type: "companion.esc.disarm" }), 1600);
    return () => clearTimeout(t);
  }, [state.armed]);

  // After Polly's reply the answer stays a moment under the notch, then folds away.
  const after = state.phase === "idle" && state.after;
  useEffect(() => {
    if (!after) return;
    const t = setTimeout(() => dispatch({ type: "notch.fold" }), 8000);
    return () => clearTimeout(t);
  }, [after, state.captions.lines.length]);

  // The browser demo: `?demo` plays a turn now and again on a key press.
  useEffect(() => {
    if (isNative() || !params.has("demo") || params.has("at")) return;
    let stop = playDemo(dispatch);
    const again = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      stop();
      stop = playDemo(dispatch);
    };
    addEventListener("keydown", again);
    return () => {
      stop();
      removeEventListener("keydown", again);
    };
  }, []);

  const fold = useCallback(() => dispatch({ type: "notch.fold" }), []);

  return (
    <>
      <Notch state={state} notch={notch} viewportW={viewportW} onFold={fold} />
      {card && <DevCard card={card} />}
      {features.map((f) => f.View && <f.View key={f.id} />)}
    </>
  );
}

document.documentElement.style.background = "transparent";
if (!isNative() && params.has("demo")) document.documentElement.classList.add("cp-demo");
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
);
