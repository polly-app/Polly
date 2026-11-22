// A list of short lines the user edits in place: each line a field, with move up, move down and
// remove on hover, and an "Add" row at the end. Numbered for steps.

import { useRef } from "react";

type Props = {
  items: string[];
  onChange(items: string[]): void;
  numbered?: boolean;
  placeholder: string;
  addLabel: string;
  tone?: "good" | "bad";
};

export function ListEditor({ items, onChange, numbered = false, placeholder, addLabel, tone }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const set = (i: number, value: string) => onChange(items.map((x, k) => (k === i ? value : x)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = () => {
    onChange([...items, ""]);
    // Focus the new line once it is drawn.
    requestAnimationFrame(() => list.current?.querySelector<HTMLTextAreaElement>("li:last-child textarea")?.focus());
  };
  return (
    <div className="pr-list" data-tone={tone}>
      <ol ref={list} data-numbered={numbered || undefined}>
        {items.map((item, i) => (
          <li key={i}>
            {numbered && <span className="pr-num">{i + 1}</span>}
            <textarea
              rows={1}
              value={item}
              placeholder={placeholder}
              onChange={(e) => set(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  add();
                }
                if (e.key === "Backspace" && item === "") {
                  e.preventDefault();
                  onChange(items.filter((_, k) => k !== i));
                }
              }}
            />
            <span className="pr-list-tools">
              <button type="button" tabIndex={-1} onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path d="m4 10 4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
              <button type="button" tabIndex={-1} onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move down">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
              <button type="button" tabIndex={-1} onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label="Remove">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="pr-add" tabIndex={-1} onClick={add}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
        {addLabel}
      </button>
    </div>
  );
}
