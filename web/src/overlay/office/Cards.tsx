import { useSyncExternalStore } from "react";
import { PixelCanvas } from "../notch/PixelCanvas";
import { drawMascot, MASCOT } from "../notch/pixels";
import { DONE_MS, isOver, type Handoff, type OfficeStore, type Person } from "./store";

/**
 * Work handed to the office from the notch: black cards in the island's family, bottom right,
 * newest on top. Each says what was handed over and to whom, then one row for the receiver (the
 * Chief's step, or its reply) and one per person it briefed (their step, then their last words).
 * A spinner marks what is still running; a problem is said in words. Open shows the chat of whoever
 * has the work; a finished card goes by itself.
 */
export function OfficeCards({ store }: { store: OfficeStore }) {
  const cards = useSyncExternalStore(store.subscribe, store.get, store.get);
  if (!cards.length) return null;
  return (
    <div className="cp-of-stack" aria-label="Work handed to the office">
      {cards.map((h) => (
        <OfficeCard key={h.id} h={h} store={store} />
      ))}
    </div>
  );
}

const RUNNING = new Set(["sent", "working"]);

function OfficeCard({ h, store }: { h: Handoff; store: OfficeStore }) {
  const over = isOver(h);
  const busy = !over;
  const receiverRunning = RUNNING.has(h.state);
  const receiverText = receiverRunning ? h.line : h.reply || h.line;
  const who = h.people.find((p) => p.state === "working" || p.state === "needs_you") ?? h.people[h.people.length - 1];
  const openLabel = who ? `Open ${who.name}'s chat` : h.to.kind === "team" ? "Open the team" : "Open the chat";
  return (
    <div className={`cp-of${over ? " is-over" : ""}${h.state === "failed" ? " is-failed" : ""}`} data-hit role="status" aria-label={`${h.label}: ${h.title}`}>
      <div className="cp-of-top">
        <PixelCanvas className="cp-of-mascot" w={MASCOT.w} h={MASCOT.h} cell={1} running={busy} tag={busy ? "w" : "i"} draw={(p, t) => drawMascot(p, busy ? "thinking" : "idle", t)} />
        <span className="cp-of-kind">{h.label}</span>
        <span className="cp-of-to">to {h.to.name}</span>
        <button type="button" className="cp-of-x" aria-label="Close" onClick={() => store.dismiss(h.id)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="cp-of-title">{h.title}</div>
      {(h.app || h.pictures > 0) && (
        <div className="cp-of-meta">
          {h.app && <span>From {h.app}</span>}
          {h.pictures > 0 && <span>{h.pictures === 1 ? "1 screenshot" : `${h.pictures} screenshots`}</span>}
        </div>
      )}
      <ol className="cp-of-rows">
        <Row name={h.to.name} running={receiverRunning} failed={h.state === "failed" && !h.people.length} text={h.state === "failed" && !h.people.length ? h.error || h.line : receiverText} quote={!receiverRunning && Boolean(h.reply)} />
        {h.people.map((p) => (
          <PersonRow key={p.id} p={p} />
        ))}
      </ol>
      <div className="cp-of-buttons">
        <button type="button" className="cp-sg-btn is-primary" onClick={() => store.open(h.id)}>
          {openLabel}
        </button>
      </div>
      {over && <i className="cp-of-life" style={{ animationDuration: `${DONE_MS}ms` }} aria-hidden="true" />}
    </div>
  );
}

function PersonRow({ p }: { p: Person }) {
  const running = p.state === "working";
  const text = p.state === "done" ? p.result || p.line : p.line;
  return <Row name={p.name} running={running} failed={p.state === "failed"} waiting={p.state === "needs_you"} text={text} quote={p.state === "done" && Boolean(p.result)} />;
}

function Row({ name, running, failed, waiting, text, quote }: { name: string; running: boolean; failed?: boolean; waiting?: boolean; text: string; quote?: boolean }) {
  return (
    <li className={`cp-of-row${failed ? " is-failed" : ""}${waiting ? " is-waiting" : ""}`}>
      <span className="cp-of-mark" aria-hidden="true">
        {running ? (
          <i className="cp-of-spin" />
        ) : failed || waiting ? (
          <svg viewBox="0 0 24 24">
            <path d="M12 7v6M12 16.5v.5" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24">
            <path d="M5.5 12.5l4 4 9-9" />
          </svg>
        )}
      </span>
      <span className="cp-of-name">{name}</span>
      {text && <span className={quote ? "cp-of-text is-quote" : "cp-of-text"}>{text}</span>}
    </li>
  );
}
