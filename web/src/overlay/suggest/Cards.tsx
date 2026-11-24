import { useSyncExternalStore } from "react";
import type { Button, SuggestStore } from "./store";

const LABEL: Record<Button, string> = { accept: "Accept", apply: "Apply", copy: "Copy", ignore: "Ignore" };

/** The card, a note after Apply, and the to-do chip with its list. Flat Ink panels, tokens only. */
export function SuggestLayer({ store }: { store: SuggestStore }) {
  const { card, applying, note, todos, panel } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const primary = card?.buttons[0];
  const showBody = card && card.kind !== "todo" && card.body;
  return (
    <>
      {card && (
        <div className="cp-sg pf" data-hit role="dialog" aria-label={card.title}>
          <div className="cp-sg-head">
            <span className="cp-sg-title">{card.title}</span>
            {card.app && <span className="cp-sg-app">{card.app}</span>}
          </div>
          {card.line && <div className="cp-sg-line">{card.line}</div>}
          {card.text && <blockquote className="cp-sg-about">{card.text}</blockquote>}
          {card.kind === "todo" && card.body && <div className="cp-sg-todo">{card.body}</div>}
          {showBody && (
            <div className="cp-sg-body" tabIndex={0} aria-label="The full text">
              {card.body}
            </div>
          )}
          {card.buttons.includes("apply") && <div className="cp-sg-once">Apply fills the field. It never sends.</div>}
          <div className="cp-sg-buttons">
            {card.buttons.map((b) => (
              <button key={b} type="button" className={b === primary ? "pf-btn" : "pf-btn-soft"} disabled={applying} onClick={() => store.press(b)}>
                {b === "apply" && applying ? "Filling" : LABEL[b]}
              </button>
            ))}
          </div>
          <button type="button" className="cp-sg-never" disabled={applying} onClick={() => store.press("never")}>
            Don&rsquo;t show these
          </button>
        </div>
      )}
      {!card && note && (
        <div className="cp-sg cp-sg-note pf" data-hit role="status">
          {note}
        </div>
      )}
      {todos.length > 0 && (
        <div className="cp-td pf" data-hit>
          {panel && (
            <ul className="cp-td-list" aria-label="To-dos">
              {todos.map((t) => (
                <li key={t.id}>
                  <span>{t.text}</span>
                  <button type="button" className="pf-btn-soft" aria-label={`Done: ${t.text}`} onClick={() => store.todoDone(t.id)}>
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
