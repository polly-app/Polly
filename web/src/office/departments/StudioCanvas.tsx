// A department's canvas: every job as a row of large cards, each card holding the versions of one
// result. The right rail has the review tray, the new-job form and the studio's settings.
//
// Keys (while the canvas is on screen and no text box has the focus):
//   ← → ↑ ↓  move between cards        A  approve       C  comment       R  redo (retry if failed)
//   [ ]      step through versions      Enter  compare versions large     N  write a new brief
//   Esc      close the comparison, then leave the canvas

import { useEffect, useMemo, useRef, useState } from "react";
import { prefersReducedMotion } from "../agents/tabletFocus";
import type { Agent } from "../hub/contract";
import { useAgentAvatars } from "../hub/avatars";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { type Card, focusOrder, JOB_WORD, type JobRow, layoutCanvas, STATE_WORD, trayOf } from "./canvasLayout";
import { departmentStore, useDepartments } from "./departmentStore";
import { departmentParts, kindOf } from "./departmentState";
import { deptUi } from "./deptUi";
import { ItemPicture } from "./ItemPicture";
import { ReviewTray } from "./ReviewTray";
import { StudioSide } from "./StudioSide";
import type { Department, DepartmentKind, Item } from "./types";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Who made an item, in words. */
function useMaker(dept: Department, kind: DepartmentKind) {
  const { data } = useHub();
  return (item: Item): string => {
    if (!item.madeBy) return "Made by the studio";
    const agent = data.agents.find((a) => a.id === item.madeBy);
    const index = dept.residentIds.indexOf(item.madeBy);
    const title = index >= 0 ? kind.residents[index]?.title : "";
    const name = agent?.name ?? (index >= 0 ? kind.residents[index]?.name : "") ?? "";
    return name ? `${name}${title ? `, ${title.toLowerCase()}` : ""}` : "Made by a resident";
  };
}

export function StudioCanvas({ dept, teamId = null }: { dept: Department; teamId?: string | null }) {
  const { data, busy } = useDepartments();
  const kind = kindOf(data, dept);
  const { jobs, items } = useMemo(() => departmentParts(data, dept.id, teamId), [data, dept.id, teamId]);
  const rows = useMemo(() => layoutCanvas(jobs, items), [jobs, items]);
  const order = useMemo(() => focusOrder(rows), [rows]);
  const tray = useMemo(() => trayOf(rows), [rows]);
  const [focus, setFocus] = useState<string | null>(null);
  /** Per card: which version is shown (an index into its versions, 0 = newest). */
  const [step, setStep] = useState<Record<string, number>>({});
  const [commenting, setCommenting] = useState<string | null>(null);
  const [comparing, setComparing] = useState<string | null>(null);
  const briefRef = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // Keep the focus on a card that exists; start on the first one waiting for the user.
  const focused = order.find((c) => c.group === focus) ?? null;
  useEffect(() => {
    if (focused || !order.length) return;
    setFocus((tray[0]?.card ?? order[0]).group);
  }, [focused, order, tray]);
  useEffect(() => {
    if (!focus) return;
    scroller.current?.querySelector(`[data-group="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [focus]);

  const act = {
    approve: (card: Card) => card.newest.state === "review" && void departmentStore.approve(card.newest.id),
    redo: (card: Card) => {
      const item = card.newest;
      if (item.state === "failed") void departmentStore.retryItem(item.id);
      else if (item.state === "review" || item.state === "approved") void departmentStore.redo(item.id);
    },
    comment: (card: Card) => {
      if (card.newest.state === "review" || card.newest.state === "approved") setCommenting(card.group);
    },
  };

  // The canvas's keys, through the tablet's listener.
  const keys = useRef<(e: KeyboardEvent, editable: boolean) => boolean>(() => false);
  keys.current = (e, editable) => {
    if (editable) {
      if (e.code === "Escape" && commenting) {
        setCommenting(null);
        return true;
      }
      return false;
    }
    if (e.code === "Escape" && comparing) {
      setComparing(null);
      return true;
    }
    const at = focused ? order.indexOf(focused) : -1;
    const move = (to: number) => {
      const card = order[Math.max(0, Math.min(order.length - 1, to))];
      if (card) setFocus(card.group);
      if (comparing && card) setComparing(card.group);
      return true;
    };
    const rowOf = (card: Card) => rows.findIndex((r) => r.cards.includes(card));
    switch (e.code) {
      case "ArrowRight":
        return move(at + 1);
      case "ArrowLeft":
        return move(at - 1);
      case "ArrowDown":
      case "ArrowUp": {
        if (!focused) return move(0);
        const r = rowOf(focused);
        const col = rows[r].cards.indexOf(focused);
        let next = r + (e.code === "ArrowDown" ? 1 : -1);
        while (rows[next] && rows[next].cards.length === 0) next += e.code === "ArrowDown" ? 1 : -1;
        const target = rows[next]?.cards[Math.min(col, rows[next].cards.length - 1)];
        if (target) setFocus(target.group);
        return true;
      }
      case "BracketLeft":
      case "BracketRight": {
        if (!focused) return false;
        const max = focused.versions.length - 1;
        const now = step[focused.group] ?? 0;
        const next = Math.max(0, Math.min(max, now + (e.code === "BracketLeft" ? 1 : -1)));
        setStep({ ...step, [focused.group]: next });
        return true;
      }
      case "Enter":
      case "NumpadEnter":
        if (!focused) return false;
        if (!e.repeat) setComparing(comparing ? null : focused.group);
        return true;
      case "KeyA":
        if (focused && !e.repeat) act.approve(focused);
        return !!focused;
      case "KeyC":
        if (focused && !e.repeat) {
          setComparing(null);
          act.comment(focused);
        }
        return !!focused;
      case "KeyR":
        if (focused && !e.repeat) act.redo(focused);
        return !!focused;
      case "KeyN":
        briefRef.current?.focus();
        return true;
      default:
        return false;
    }
  };
  useEffect(() => {
    deptUi.setViewKeys((e, editable) => keys.current(e, editable));
    return () => deptUi.setViewKeys(null);
  }, []);

  if (!kind) return <p className="dpt-empty">This building's kind is not known to this version of Polly.</p>;
  const comparingCard = order.find((c) => c.group === comparing) ?? null;

  return (
    <div className="dpt-studio">
      <div className="dpt-canvas" ref={scroller} role="region" aria-label={`${dept.name} canvas`}>
        {rows.length === 0 ? (
          <div className="dpt-blank pf-empty">
            <strong>No {kind.makesWhat} yet.</strong>
            <span>
              Write a brief on the right and press <kbd className="hub-kbd">N</kbd> to start. {kind.residents.map((r) => r.name).join(" and ")} will make it, and
              each one lands here for you to approve, comment on or send back.
            </span>
          </div>
        ) : (
          rows.map((row) => (
            <JobRowView
              key={row.job.id}
              row={row}
              dept={dept}
              kind={kind}
              focus={focus}
              step={step}
              busy={busy}
              commenting={commenting}
              onFocus={setFocus}
              onStep={(group, i) => setStep({ ...step, [group]: i })}
              onCommentDone={() => setCommenting(null)}
              act={act}
            />
          ))
        )}
      </div>
      <aside className="dpt-rail">
        <ReviewTray entries={tray} focus={focus} onPick={(group) => setFocus(group)} makesWhat={kind.makesWhat} />
        <NewJob dept={dept} kind={kind} briefRef={briefRef} />
        <StudioSide dept={dept} kind={kind} />
      </aside>
      {comparingCard && <Compare card={comparingCard} dept={dept} kind={kind} onClose={() => setComparing(null)} act={act} />}
    </div>
  );
}

type Act = { approve(c: Card): void; redo(c: Card): void; comment(c: Card): void };

function JobRowView(props: {
  row: JobRow;
  dept: Department;
  kind: DepartmentKind;
  focus: string | null;
  step: Record<string, number>;
  busy: Record<string, true>;
  commenting: string | null;
  onFocus(group: string): void;
  onStep(group: string, i: number): void;
  onCommentDone(): void;
  act: Act;
}) {
  const { row, dept, kind, focus, step, busy } = props;
  const { job } = row;
  const { data: hub } = useHub();
  const owner = (job.ownerId && hub.agents.find((a) => a.id === job.ownerId)?.name) || "The studio";
  const approved = row.cards.filter((c) => c.newest.state === "approved").length;
  const from = job.from.kind === "team" ? `From ${job.from.name || "a team"}` : "From you";
  const waitingYes = job.status === "waiting_approval";
  return (
    <section className="dpt-job" data-status={job.status} aria-label={`Job: ${job.brief}`}>
      <header className="dpt-job-head">
        <span className="dpt-from" data-team={job.from.kind === "team" || undefined}>
          {from}
        </span>
        <p className="dpt-brief" title={job.brief}>
          “{job.brief}”
        </p>
        <span className="dpt-job-state" data-status={job.status}>
          {JOB_WORD[job.status]}
          {row.cards.length > 0 && job.status !== "waiting_approval" && <> · {approved} of {job.count} approved</>}
        </span>
        {job.status === "review" && (
          <button type="button" className="dpt-link" tabIndex={-1} disabled={!!busy[job.id]} onClick={() => void departmentStore.finish(job.id)}>
            Take them as they are
          </button>
        )}
      </header>
      {waitingYes ? (
        <div className="dpt-ask">
          <p>
            {job.from.name || "A team"} asks for {plural(job.count, kind.makesWhat.replace(/s$/, ""), kind.makesWhat)}. Nothing is made until you say yes.
          </p>
          <div className="dpt-ask-buttons">
            <button type="button" className="pf-btn" tabIndex={-1} disabled={!!busy[job.id]} onClick={() => void departmentStore.answer(job.id, true)}>
              Start it
            </button>
            <button type="button" className="pf-btn-soft" tabIndex={-1} disabled={!!busy[job.id]} onClick={() => void departmentStore.answer(job.id, false)}>
              Say no
            </button>
          </div>
        </div>
      ) : (
        <div className="dpt-cards" data-count={row.cards.length + row.ghosts}>
          {row.cards.map((card) => (
            <CardView
              key={card.group}
              card={card}
              dept={dept}
              kind={kind}
              focused={card.group === focus}
              shown={Math.min(step[card.group] ?? 0, card.versions.length - 1)}
              busy={!!busy[card.newest.id]}
              commenting={props.commenting === card.group}
              onFocus={() => props.onFocus(card.group)}
              onStep={(i) => props.onStep(card.group, i)}
              onCommentDone={props.onCommentDone}
              act={props.act}
            />
          ))}
          {Array.from({ length: row.ghosts }, (_, i) => (
            <div key={`ghost-${i}`} className="dpt-card is-ghost" aria-label="Not started yet">
              <span className="dpt-pic is-making" data-size="md">
                <span className="dpt-shimmer" aria-hidden />
                <span className="dpt-pic-word">{owner} is on it…</span>
              </span>
            </div>
          ))}
        </div>
      )}
      {job.reason && job.status !== "waiting_approval" && <p className="dpt-reason">{job.reason}</p>}
    </section>
  );
}

function CardView(props: {
  card: Card;
  dept: Department;
  kind: DepartmentKind;
  focused: boolean;
  shown: number;
  busy: boolean;
  commenting: boolean;
  onFocus(): void;
  onStep(i: number): void;
  onCommentDone(): void;
  act: Act;
}) {
  const { card, kind, focused, shown, busy } = props;
  const item = card.versions[shown];
  const newest = card.newest;
  const maker = useMaker(props.dept, kind);
  const canReview = shown === 0 && newest.state === "review";
  const canSendBack = shown === 0 && (newest.state === "review" || newest.state === "approved");
  return (
    <article className="dpt-card" data-group={card.group} data-state={item.state} data-focused={focused || undefined} onPointerDown={props.onFocus}>
      <div className="dpt-card-pic">
        <ItemPicture item={item} label={`${kind.makesWhat.replace(/s$/, "")}: ${item.brief}`} />
        <span className="dpt-state" data-state={item.state}>
          {STATE_WORD[item.state]}
        </span>
        {card.versions.length > 1 && (
          <span className="dpt-versions" role="group" aria-label="Versions">
            {[...card.versions].reverse().map((v) => {
              const i = card.versions.indexOf(v);
              return (
                <button key={v.id} type="button" tabIndex={-1} aria-pressed={i === shown} onClick={() => props.onStep(i)}>
                  v{v.version}
                </button>
              );
            })}
          </span>
        )}
      </div>
      <div className="dpt-card-body">
        <p className="dpt-made">{item.state === "making" ? (item.madeBy ? `${maker(item).split(",")[0]} is on it` : "The studio is on it") : maker(item)}</p>
        {item.comment && <p className="dpt-comment">You said: “{item.comment}”</p>}
        {item.state === "failed" && <p className="dpt-reason">{item.reason || "This could not be made."}</p>}
        {props.commenting ? (
          <CommentBox item={newest} onDone={props.onCommentDone} />
        ) : (
          <div className="dpt-actions">
            {newest.state === "failed" && shown === 0 ? (
              <button type="button" className="pf-btn" tabIndex={-1} disabled={busy} onClick={() => props.act.redo(card)}>
                Try again {focused && <kbd className="hub-kbd">R</kbd>}
              </button>
            ) : (
              <>
                {kind.trayActions.includes("approve") && (
                  <button type="button" className="pf-btn dpt-approve" tabIndex={-1} disabled={!canReview || busy} onClick={() => props.act.approve(card)}>
                    {newest.state === "approved" && shown === 0 ? "Approved" : "Approve"} {focused && canReview && <kbd className="hub-kbd">A</kbd>}
                  </button>
                )}
                {kind.trayActions.includes("comment") && (
                  <button type="button" className="pf-btn-soft" tabIndex={-1} disabled={!canSendBack || busy} onClick={() => props.act.comment(card)}>
                    Comment {focused && canSendBack && <kbd className="hub-kbd">C</kbd>}
                  </button>
                )}
                {kind.trayActions.includes("redo") && (
                  <button type="button" className="pf-btn-soft" tabIndex={-1} disabled={!canSendBack || busy} onClick={() => props.act.redo(card)}>
                    Redo {focused && canSendBack && <kbd className="hub-kbd">R</kbd>}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function CommentBox({ item, onDone }: { item: Item; onDone(): void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const send = async () => {
    if (!text.trim()) return;
    if (await departmentStore.comment(item.id, text.trim())) onDone();
  };
  return (
    <form
      className="dpt-commentbox"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={box}
        rows={2}
        value={text}
        placeholder="What should change?"
        aria-label="Your comment"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="dpt-actions">
        <button type="submit" className="pf-btn" disabled={!text.trim()}>
          Send back <kbd className="hub-kbd">↵</kbd>
        </button>
        <button type="button" className="dpt-link" onClick={onDone}>
          Cancel <kbd className="hub-kbd">Esc</kbd>
        </button>
      </div>
    </form>
  );
}

function NewJob({ dept, kind, briefRef }: { dept: Department; kind: DepartmentKind; briefRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const { data, busy } = useDepartments();
  const [brief, setBrief] = useState("");
  const [count, setCount] = useState(Math.min(2, kind.maxCount));
  const ready = data.images.ready || kind.itemKind !== "image";
  const send = async () => {
    if (!brief.trim() || !ready) return;
    if (await departmentStore.newJob(dept.id, brief.trim(), count)) setBrief("");
  };
  const one = kind.makesWhat.replace(/s$/, "");
  return (
    <form
      className="dpt-rail-card dpt-new"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <h3>New job</h3>
      {!ready && <p className="dpt-notset">{data.images.message || "Pictures are not set up."}</p>}
      <textarea
        ref={briefRef}
        rows={3}
        value={brief}
        maxLength={2000}
        placeholder={`Describe the ${one} you want…`}
        aria-label="Brief"
        onChange={(e) => setBrief(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
          if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
        }}
      />
      <div className="dpt-new-row">
        <div className="dpt-count" role="group" aria-label="How many">
          {Array.from({ length: kind.maxCount }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" tabIndex={-1} aria-pressed={n === count} onClick={() => setCount(n)}>
              {n}
            </button>
          ))}
        </div>
        <button type="submit" className="pf-btn" disabled={!brief.trim() || !ready || !!busy.job}>
          {busy.job ? "Starting…" : `Make ${plural(count, one, kind.makesWhat)}`}
        </button>
      </div>
    </form>
  );
}

function Compare({ card, dept, kind, onClose, act }: { card: Card; dept: Department; kind: DepartmentKind; onClose(): void; act: Act }) {
  const maker = useMaker(dept, kind);
  // The newest, and the version it answers (if any), side by side.
  const newest = card.newest;
  const before = card.versions[1] ?? null;
  return (
    <div className="dpt-compare" role="dialog" aria-label="Compare versions">
      <div className="dpt-compare-pics" data-two={!!before || undefined}>
        {before && (
          <figure>
            <ItemPicture item={before} size="lg" />
            <figcaption>
              <b>v{before.version}</b> {STATE_WORD[before.state]}
              {before.comment && <> · “{before.comment}”</>}
            </figcaption>
          </figure>
        )}
        <figure>
          <ItemPicture item={newest} size="lg" />
          <figcaption>
            <b>v{newest.version}</b> {STATE_WORD[newest.state]} · {maker(newest)}
          </figcaption>
        </figure>
      </div>
      <footer className="dpt-compare-foot">
        <p className="dpt-brief">“{newest.brief}”</p>
        <div className="dpt-actions">
          <button type="button" className="pf-btn" tabIndex={-1} disabled={newest.state !== "review"} onClick={() => act.approve(card)}>
            Approve <kbd className="hub-kbd">A</kbd>
          </button>
          <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => { onClose(); act.comment(card); }}>
            Comment <kbd className="hub-kbd">C</kbd>
          </button>
          <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => act.redo(card)}>
            Redo <kbd className="hub-kbd">R</kbd>
          </button>
          <button type="button" className="dpt-link" tabIndex={-1} onClick={onClose}>
            Back <kbd className="hub-kbd">Esc</kbd>
          </button>
        </div>
      </footer>
    </div>
  );
}

/** A resident's face, from the tablet's agents when the backend has them. */
export function ResidentFace({ agentId, name }: { agentId: string; name: string }) {
  const avatarOf = useAgentAvatars();
  const { data } = useHub();
  const agent = data.agents.find((a) => a.id === agentId) ?? ({ id: agentId, appearance: "", name } as Agent);
  return <Face avatar={avatarOf(agent)} size="sm" />;
}
