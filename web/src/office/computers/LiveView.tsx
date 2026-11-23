// The computer's screen, live: pictures from the backend drawn on a canvas, and (only while the
// user drives) the mouse and keyboard sent back. Pictures never touch React state: they are
// decoded and drawn straight onto the canvas, so a busy screen costs no renders.
//
// Keys: the tablet's key listener passes every key press here first (`computerUi`). While the
// user drives and the screen has the focus, all of them go to the computer except Shift+Esc,
// which hands back. A hidden text field holds that focus, so Cmd+V pastes the Mac's clipboard
// (a password from a password manager) and input methods work.

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { computerUi } from "./computerUi";
import { keyOutcome, pointerButton, toScreen, wheelSteps } from "./controlState";
import type { InputMessage } from "./types";

export type LiveViewHandle = {
  /** Tells the backend the user is still here (Keep control). */
  stay(): void;
  /** Puts the keyboard on the computer. */
  focus(): void;
  /** Back, Forward, Reload from the address bar (only while the user drives). */
  nav(to: "back" | "forward" | "reload"): void;
  /** Opens what the user typed in the address bar. */
  open(url: string): void;
  /** Sends text from the typing box, then optionally a key such as "enter". */
  typeText(text: string, then?: string): void;
};

/** The agent's cursor: the point of its latest action, in screen pixels. */
export type AgentCursor = { x: number; y: number; id: string; clicking: boolean };

type Props = {
  streamUrl: string;
  driving: boolean;
  /** What the picture is, for screen readers. */
  label: string;
  /** Called whenever the user sends input (the idle countdown starts over). */
  onInput(): void;
  onHandBack(): void;
  /** The agent's cursor while it drives, with its name and colour. */
  cursor?: AgentCursor | null;
  cursorName?: string;
  cursorColor?: string;
  /** The user clicked the picture while watching. */
  onRequestControl?(): void;
};

type Phase = "connecting" | "live" | "reconnecting" | "paused";

/** The picture formats the page will draw. Anything else from the stream is ignored. */
const MIMES = new Set(["image/jpeg", "image/png", "image/svg+xml"]);
const MOVE_EVERY_MS = 50;
const WHEEL_EVERY_MS = 90;
const TEXT_BATCH_MS = 40;

export const LiveView = forwardRef<LiveViewHandle, Props>(function LiveView({ streamUrl, driving, label, onInput, onHandBack, cursor, cursorName, cursorColor, onRequestControl }, ref) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const keys = useRef<HTMLTextAreaElement>(null);
  const socket = useRef<WebSocket | null>(null);
  const screen = useRef({ width: 1024, height: 640, mime: "image/jpeg" });
  const text = useRef({ buffer: "", timer: 0 });
  const live = useRef({ driving, onInput, onHandBack });
  live.current = { driving, onInput, onHandBack };
  const [phase, setPhase] = useState<Phase>("connecting");
  const [problem, setProblem] = useState("");
  const [typing, setTyping] = useState(false);
  const [size, setSize] = useState({ width: 1024, height: 640 });

  // --- The stream: connect, draw, reconnect -----------------------------------------------------
  useEffect(() => {
    let closed = false;
    let ended = false;
    let drawn = false;
    let retry = 0;
    let wait = 400;
    let decoding = false;
    let latest: ArrayBuffer | null = null;

    const draw = (data: ArrayBuffer) => {
      latest = data;
      if (decoding || !MIMES.has(screen.current.mime)) return;
      decoding = true;
      const url = URL.createObjectURL(new Blob([data], { type: screen.current.mime }));
      const image = new Image();
      const done = () => {
        URL.revokeObjectURL(url);
        decoding = false;
        // Only the newest picture matters: anything that arrived meanwhile replaces this one.
        if (!closed && latest && latest !== data) draw(latest);
      };
      image.onload = () => {
        const el = canvas.current;
        if (el && !closed && image.naturalWidth > 0) {
          if (el.width !== image.naturalWidth || el.height !== image.naturalHeight) {
            el.width = image.naturalWidth;
            el.height = image.naturalHeight;
          }
          el.getContext("2d")?.drawImage(image, 0, 0);
          if (!drawn) {
            drawn = true;
            setPhase("live");
          }
        }
        done();
      };
      image.onerror = done;
      image.src = url;
    };

    const open = () => {
      if (closed) return;
      const ws = new WebSocket(streamUrl);
      ws.binaryType = "arraybuffer";
      socket.current = ws;
      ws.onopen = () => {
        wait = 400;
      };
      ws.onmessage = (m) => {
        if (typeof m.data !== "string") return draw(m.data as ArrayBuffer);
        let msg: { type?: string; width?: number; height?: number; mime?: string; message?: string };
        try {
          msg = JSON.parse(m.data);
        } catch {
          return;
        }
        if (msg.type === "screen" && typeof msg.width === "number" && typeof msg.height === "number" && msg.width > 0 && msg.height > 0) {
          screen.current = { width: msg.width, height: msg.height, mime: typeof msg.mime === "string" ? msg.mime : "" };
          wrap.current?.style.setProperty("--cmp-ratio", String(msg.width / msg.height));
          setSize({ width: msg.width, height: msg.height });
        } else if (msg.type === "paused") setPhase("paused");
        else if (msg.type === "error") setProblem(typeof msg.message === "string" ? msg.message : "Could not read the screen. Trying again.");
        else if (msg.type === "ok") setProblem("");
        else if (msg.type === "ended") ended = true;
      };
      ws.onclose = () => {
        if (closed || ended) return;
        drawn = false;
        setPhase((p) => (p === "connecting" ? p : "reconnecting"));
        retry = window.setTimeout(open, wait);
        wait = Math.min(wait * 2, 4000);
      };
      ws.onerror = () => ws.close();
    };
    open();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      socket.current?.close();
      socket.current = null;
    };
  }, [streamUrl]);

  // --- Sending input ----------------------------------------------------------------------------
  const post = (message: object) => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };
  const flushText = () => {
    const t = text.current;
    window.clearTimeout(t.timer);
    t.timer = 0;
    if (t.buffer) post({ type: "input", kind: "text", text: t.buffer });
    t.buffer = "";
  };
  const send = (input: InputMessage) => {
    if (!live.current.driving) return;
    live.current.onInput();
    if (input.kind === "text") {
      // Fast typing goes as a few short strings instead of one request per letter.
      const t = text.current;
      t.buffer = (t.buffer + input.text).slice(0, 2000);
      if (!t.timer) t.timer = window.setTimeout(flushText, TEXT_BATCH_MS);
      return;
    }
    flushText();
    post({ type: "input", ...input });
  };
  const sender = useRef(send);
  sender.current = send;

  useImperativeHandle(ref, () => ({
    stay: () => post({ type: "stay" }),
    focus: () => keys.current?.focus({ preventScroll: true }),
    nav: (to) => {
      if (!live.current.driving) return;
      live.current.onInput();
      post({ type: "nav", to });
    },
    open: (url) => {
      if (!live.current.driving || !url.trim()) return;
      live.current.onInput();
      post({ type: "open", url: url.trim() });
    },
    typeText: (value, then) => {
      if (!live.current.driving) return;
      live.current.onInput();
      if (value) post({ type: "input", kind: "text", text: value.slice(0, 2000) });
      if (then) post({ type: "input", kind: "key", key: then, modifiers: [] });
    },
  }));

  // The keyboard goes to the computer when the user takes over, and comes back when they stop.
  useEffect(() => {
    if (driving) keys.current?.focus({ preventScroll: true });
    else keys.current?.blur();
  }, [driving]);

  // Keys, through the tablet's listener.
  useEffect(() => {
    computerUi.setLiveKeys((e) => {
      if (!live.current.driving || document.activeElement !== keys.current) return false;
      const outcome = keyOutcome(e);
      e.stopImmediatePropagation();
      if (outcome.do === "paste" || outcome.do === "ignore") return true;
      e.preventDefault();
      if (outcome.do === "handback") {
        if (!e.repeat) live.current.onHandBack();
      } else sender.current(outcome.input);
      return true;
    });
    return () => computerUi.setLiveKeys(null);
  }, []);

  // The wheel needs a listener that may cancel the tablet's own scrolling.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let last = 0;
    const wheel = (e: WheelEvent) => {
      if (!live.current.driving) return;
      e.preventDefault();
      const now = performance.now();
      const steps = wheelSteps(e.deltaY, e.deltaMode);
      if (steps === 0 || now - last < WHEEL_EVERY_MS) return;
      last = now;
      sender.current({ kind: "scroll", ...toScreen(e.clientX, e.clientY, el.getBoundingClientRect(), screen.current.width, screen.current.height), steps });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const lastMove = useRef(0);
  const at = (e: React.PointerEvent) => toScreen(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), screen.current.width, screen.current.height);

  return (
    <div className="cmp-view" ref={wrap} data-driving={driving} data-phase={phase}>
      <canvas
        ref={canvas}
        className="cmp-canvas"
        width={1024}
        height={640}
        role="img"
        aria-label={label}
        onPointerDown={(e) => {
          if (!driving) {
            if (e.button === 0) onRequestControl?.();
            return;
          }
          e.preventDefault();
          keys.current?.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          send({ kind: "down", ...at(e), button: pointerButton(e.button) });
        }}
        onPointerUp={(e) => {
          if (driving) send({ kind: "up", ...at(e), button: pointerButton(e.button) });
        }}
        onPointerMove={(e) => {
          if (!driving || e.timeStamp - lastMove.current < MOVE_EVERY_MS) return;
          lastMove.current = e.timeStamp;
          send({ kind: "move", ...at(e) });
        }}
        onContextMenu={(e) => driving && e.preventDefault()}
      />
      <textarea
        ref={keys}
        className="cmp-keys"
        aria-label="Keyboard for the computer"
        tabIndex={-1}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        onPaste={(e) => {
          e.preventDefault();
          const pasted = e.clipboardData.getData("text/plain");
          if (pasted) send({ kind: "text", text: pasted.slice(0, 2000) });
        }}
        onCompositionEnd={(e) => {
          if (e.data) send({ kind: "text", text: e.data });
          e.currentTarget.value = "";
        }}
        onInput={(e) => {
          // Text that arrived without key presses (dictation, an emoji picker, autofill).
          if ((e.nativeEvent as InputEvent).isComposing) return;
          if (e.currentTarget.value) send({ kind: "text", text: e.currentTarget.value.slice(0, 2000) });
          e.currentTarget.value = "";
        }}
      />
      {cursor && phase === "live" && !driving && (
        <span
          className="cmp-cursor"
          style={{ left: `${(cursor.x / size.width) * 100}%`, top: `${(cursor.y / size.height) * 100}%`, ["--cmp-cursor" as string]: cursorColor ?? "var(--pf-accent)" }}
          aria-hidden
        >
          {cursor.clicking && <i key={cursor.id} className="cmp-cursor-ring" />}
          <svg viewBox="0 0 14 20" width="16" height="22">
            <path d="M1 1v15l4-4 3 7 3-1-3-7h5z" />
          </svg>
          {cursorName && <b>{cursorName}</b>}
        </span>
      )}
      {phase === "connecting" && (
        <div className="cmp-veil" role="status">
          <span className="cmp-spin" aria-hidden />
          Connecting to the screen…
        </div>
      )}
      {phase === "reconnecting" && (
        <div className="cmp-veil is-soft" role="status">
          <span className="cmp-spin" aria-hidden />
          Reconnecting to the screen…
        </div>
      )}
      {phase === "paused" && (
        <button
          type="button"
          className="cmp-veil is-button"
          tabIndex={-1}
          onClick={() => {
            post({ type: "resume" });
            setPhase("live");
          }}
        >
          Paused. Nothing has happened here for a while.
          <span className="cmp-veil-go">Keep watching</span>
        </button>
      )}
      {phase === "live" && problem && (
        <p className="cmp-view-note is-warn" role="status">
          {problem}
        </p>
      )}
      {phase === "live" && !problem && driving && !typing && <p className="cmp-view-note">Click the screen to type on it</p>}
    </div>
  );
});
