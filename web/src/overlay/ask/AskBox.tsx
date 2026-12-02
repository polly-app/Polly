import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PixelCanvas } from "../notch/PixelCanvas";
import { drawMascot, MASCOT } from "../notch/pixels";
import type { AskStore } from "./store";

/**
 * Ask at the notch (Private Intelligence). The box grows out of the notch itself, the island's
 * black with ears into the screen edge, and goes back into it when it closes. While Polly thinks,
 * Polly's spectrum glows along its sides and bottom (never the top, which meets the bezel) and a
 * band of printed dots runs along its foot. Enter sends, Esc closes; clicking another app closes it.
 */
export function AskBox({ store }: { store: AskStore }) {
  const { open, leaving, turns, busy, notch } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || leaving) return;
    const t = setTimeout(() => input.current?.focus(), 220);
    // The panel lost the keyboard (another app was clicked): the box goes.
    const blur = () => store.close();
    addEventListener("blur", blur);
    return () => {
      clearTimeout(t);
      removeEventListener("blur", blur);
    };
  }, [open, leaving, store]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

  if (!open) return null;
  const send = () => {
    if (!text.trim() || busy) return;
    void store.ask(text);
    setText("");
  };
  const style = { "--n-w": `${Math.max(notch.w, 180)}px`, "--n-h": `${Math.max(notch.h, 30)}px` } as CSSProperties;
  return (
    <div className="cp-piask-wrap" style={style}>
      <div className={`cp-piask${busy ? " is-busy" : ""}${leaving ? " is-leaving" : ""}`} data-hit role="dialog" aria-label="Ask Polly">
        <i className="cp-piask-glow" aria-hidden />
        <i className="cp-piask-skirt" aria-hidden />
        <i className="cp-ear cp-ear-l" aria-hidden />
        <i className="cp-ear cp-ear-r" aria-hidden />
        <div className="cp-piask-body">
          <div className="cp-piask-top">
            <PixelCanvas className="cp-piask-mascot" w={MASCOT.w} h={MASCOT.h} cell={1} running={busy} tag={busy ? "t" : "i"} draw={(p, t) => drawMascot(p, busy ? "thinking" : "idle", t)} />
            <span className="cp-piask-title">Polly</span>
            <span className="cp-piask-tag">
              <i aria-hidden />
              Private · on this Mac
            </span>
            {turns.length > 0 && (
              <button type="button" className="cp-piask-new" onClick={() => void store.reset()}>
                New
              </button>
            )}
          </div>
          {turns.length > 0 && (
            <div className="cp-piask-turns" ref={list}>
              {turns.map((t) => (
                <div key={t.id} className="cp-piask-turn">
                  <div className="cp-piask-you">{t.text}</div>
                  {t.pending ? (
                    <div className="cp-piask-thinking">Thinking on this Mac</div>
                  ) : t.error ? (
                    <div className="cp-piask-error">{t.error}</div>
                  ) : (
                    <>
                      {t.say && <div className="cp-piask-say">{t.say}</div>}
                      {t.done.length > 0 && (
                        <ul className="cp-piask-done" aria-label="What Polly did">
                          {t.done.map((d, i) => (
                            <li key={i} style={{ animationDelay: `${i * 90}ms` }}>
                              {d}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="cp-piask-field">
            <textarea
              ref={input}
              rows={1}
              value={text}
              placeholder={turns.length ? "Ask a follow-up…" : "Fill this form, reply to Maya, when does my lease end…"}
              aria-label="Ask Polly"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  store.close();
                }
              }}
            />
            <button type="button" className="cp-piask-send" aria-label="Send" disabled={!text.trim() || busy} onClick={send}>
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" />
              </svg>
            </button>
          </div>
          <div className="cp-piask-keys">
            <span>
              <kbd>return</kbd> send
            </span>
            <span>
              <kbd>esc</kbd> close
            </span>
            <span className="cp-piask-keys-fill">
              <kbd>⌃</kbd>
              <kbd>⌃</kbd>
              <kbd>⌃</kbd> in any field to fill it
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
