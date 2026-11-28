import { useSyncExternalStore } from "react";
import { PixelCanvas } from "../notch/PixelCanvas";
import { drawMascot, MASCOT } from "../notch/pixels";
import { CARD_MS, type Button, type SuggestStore } from "./store";

const LABEL: Record<Button, string> = { accept: "Accept", apply: "Apply", copy: "Copy", ignore: "Ignore" };
const KIND: Record<string, string> = { todo: "To-do spotted", draft_reply: "Draft reply", summarise: "Summary", formula: "Formula" };

/**
 * A proactive card: a black card in the island's family, top right, with Polly's visor, what kind
 * of help it is and for which app, the words it is about, the text it offers, and its buttons. A
 * thin bar runs down the card's life (it goes by itself after 30 s, which counts as nothing).
 */
export function SuggestLayer({ store }: { store: SuggestStore }) {
  const { card, applying, note, todos, panel } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const primary = card?.buttons.find((b) => b !== "ignore") ?? card?.buttons[0];
  const showBody = card && card.kind !== "todo" && card.body;
  return (
    <>
      {card && (
        <div className="cp-sg" data-hit role="dialog" aria-label={card.title} key={card.id}>
          <div className="cp-sg-top">
            <PixelCanvas className="cp-sg-mascot" w={MASCOT.w} h={MASCOT.h} cell={1} running={applying} tag={applying ? "a" : "i"} draw={(p, t) => drawMascot(p, applying ? "thinking" : "idle", t)} />
            <span className="cp-sg-kind">{KIND[card.kind] ?? "Suggestion"}</span>
            {card.app && <span className="cp-sg-app">{card.app}</span>}
          </div>
          <div className="cp-sg-title">{card.title}</div>
          {card.line && <div className="cp-sg-line">{card.line}</div>}
          {card.text && <blockquote className="cp-sg-about">{card.text}</blockquote>}
          {card.kind === "todo" && card.body && <div className="cp-sg-todo">{card.body}</div>}
          {showBody && (
            <div className="cp-sg-body" tabIndex={0} aria-label="The full text">
              {card.body}
            </div>
          )}
          <div className="cp-sg-buttons">
            <button type="button" className="cp-sg-never" disabled={applying} onClick={() => store.press("never")}>
              Don&rsquo;t show these
            </button>
            {card.buttons.map((b) => (
              <button key={b} type="button" className={b === primary ? "cp-sg-btn is-primary" : "cp-sg-btn"} disabled={applying} onClick={() => store.press(b)}>
                {b === "apply" && applying ? "Filling" : LABEL[b]}
              </button>
            ))}
          </div>
          {card.buttons.includes("apply") && <div className="cp-sg-once">Apply fills the field. It never sends.</div>}
          {!applying && <i className="cp-sg-life" style={{ animationDuration: `${CARD_MS}ms` }} aria-hidden="true" />}
        </div>
      )}
      {!card && note && (
        <div className="cp-sg cp-sg-note" data-hit role="status">
          {note}
        </div>
      )}
      {todos.length > 0 && (
        <div className="cp-td" data-hit>
          {panel && (
            <ul className="cp-td-list" aria-label="To-dos">
              {todos.map((t) => (
                <li key={t.id}>
                  <span>{t.text}</span>
                  <button type="button" className="cp-sg-btn" aria-label={`Done: ${t.text}`} onClick={() => store.todoDone(t.id)}>
                    Done
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="cp-td-chip" aria-expanded={panel} onClick={store.togglePanel}>
            To-dos <b>{todos.length}</b>
          </button>
        </div>
      )}
    </>
  );
}
