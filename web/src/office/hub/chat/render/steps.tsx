// What an opened step shows, by its kind: an edit's diff, a command's output, where a read looked,
// else the step's text. Drawn from the step itself (the tool call's arguments).

import { useState } from "react";
import type { Activity, FileDiff } from "../../../agents/types";
import { fileName } from "../../../agents/agentEvents";
import { type DiffLine, diffOf } from "./diff";
import { highlight, languageOf } from "./highlight";

// Lines shown before "Show all".
const FOLD = 14;

/** The step's text, as before: what the harness said, verbatim. */
export function PlainBody({ step }: { step: Partial<Activity> }) {
  const detail = (step.detail ?? "").trim();
  return detail ? <pre className="ac-step-detail">{detail}</pre> : null;
}

export function EditBody({ step }: { step: Partial<Activity> }) {
  const diffs = step.diffs ?? [];
  if (diffs.length === 0) return <PlainBody step={step} />;
  return (
    <div className="ac-diffs">
      {diffs.map((d, i) => (
        <DiffView key={`${d.path}-${i}`} diff={d} />
      ))}
    </div>
  );
}

/** Counts for a step's head ("+12 −3"), or null when it changed no file. */
export function diffStat(step: Partial<Activity>): { added: number; removed: number } | null {
  if (!step.diffs?.length) return null;
  let added = 0;
  let removed = 0;
  for (const d of step.diffs) {
    const s = diffOf(d.old, d.new);
    added += s.added;
    removed += s.removed;
  }
  return { added, removed };
}

/** One file's change. No line numbers: harnesses often send only the changed part of a file, so
 *  its lines would not be the file's. */
function DiffView({ diff }: { diff: FileDiff }) {
  const [all, setAll] = useState(false);
  const d = diffOf(diff.old, diff.new);
  const lang = languageOf(diff.path);
  const lines: (DiffLine | null)[] = [];
  d.hunks.forEach((h, k) => {
    if (k > 0) lines.push(null);
    lines.push(...h.lines);
  });
  const shown = all ? lines : lines.slice(0, FOLD);
  return (
    <figure className="ac-diff">
      <figcaption>
        <span className="ac-diff-path" title={diff.path}>
          {fileName(diff.path)}
        </span>
        {diff.old === null && <span className="ac-diff-tag">New file</span>}
        <span className="ac-diff-stat">
          <b className="is-add">+{d.added}</b> <b className="is-del">−{d.removed}</b>
        </span>
      </figcaption>
      <div className="ac-diff-body" role="table" aria-label={`Changes to ${fileName(diff.path)}`}>
        {shown.map((l, i) =>
          l === null ? (
            <div key={`gap-${i}`} className="ac-diff-gap" aria-hidden>
              ⋯
            </div>
          ) : (
            <div key={i} className="ac-diff-line" data-kind={l.kind} role="row">
              <span className="ac-diff-sign" aria-hidden>
                {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
              </span>
              <Code text={l.text} lang={lang} />
            </div>
          ),
        )}
      </div>
      {(lines.length > FOLD || diff.truncated) && (
        <div className="ac-fold-row">
          {lines.length > FOLD && (
            <button type="button" className="ac-fold" tabIndex={-1} onClick={() => setAll(!all)}>
              {all ? "Show less" : `Show all ${lines.filter(Boolean).length} lines`}
            </button>
          )}
          {diff.truncated && <span className="ac-note">The file was too long to show in full.</span>}
        </div>
      )}
    </figure>
  );
}

function Code({ text, lang }: { text: string; lang: string | undefined }) {
  const html = text ? highlight(text, lang) : null;
  return html !== null ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text || " "}</code>;
}

export function CommandBody({ step }: { step: Partial<Activity> }) {
  const [all, setAll] = useState(false);
  const command = step.command ?? "";
  const output = (step.output ?? "").replace(/\s+$/, "");
  if (!command && !output) return <PlainBody step={step} />;
  const lines = output ? output.split("\n") : [];
  const shown = all ? lines : lines.slice(-FOLD);
  return (
    <figure className="ac-term" data-failed={step.status === "failed" || undefined}>
      {command && (
        <div className="ac-term-cmd">
          <span aria-hidden>$</span>
          <code>{command}</code>
        </div>
      )}
      {lines.length > 0 && (
        <pre className="ac-term-out">
          {!all && lines.length > FOLD && <span className="ac-dim">{`… ${lines.length - FOLD} earlier lines\n`}</span>}
          {shown.join("\n")}
        </pre>
      )}
      {(lines.length > FOLD || step.truncated) && (
        <div className="ac-fold-row">
          {lines.length > FOLD && (
            <button type="button" className="ac-fold" tabIndex={-1} onClick={() => setAll(!all)}>
              {all ? "Show less" : `Show all ${lines.length} lines`}
            </button>
          )}
          {step.truncated && <span className="ac-note">The output was cut; it was too long to keep.</span>}
        </div>
      )}
    </figure>
  );
}

/** A read, search or fetch: where it looked, then what it said. */
export function LookBody({ step }: { step: Partial<Activity> }) {
  const places = step.locations ?? [];
  return (
    <>
      {places.length > 0 && (
        <div className="ac-places">
          {places.map((p, i) => (
            <span key={`${p.path}-${i}`} className="ac-place" title={p.path}>
              {fileName(p.path)}
              {p.line != null && <span className="ac-dim">:{p.line}</span>}
            </span>
          ))}
        </div>
      )}
      <PlainBody step={step} />
    </>
  );
}
