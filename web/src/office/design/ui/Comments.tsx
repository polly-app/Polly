// Comments: pins on the canvas (pinned to a spot on a frame or a layer), a thread popover with
// replies, resolve and reopen, the composer for a new pin, and the side list (open and
// resolved) when Comments is on. Agents' replies show with their initials in their colour.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Author } from "../../../shared/design/types";
import { toScreen } from "../camera";
import { AgentFace } from "./Agents";
import type { DesignComment } from "../designApi";
import { useCtl, useEditor } from "../store";
import { IconButton, useDismiss } from "./fields";
import { Icon } from "./icons";

export function Face({ by, size = 24 }: { by: Author; size?: number }) {
  return <AgentFace by={by} size={size} />;
}

/** `t` in seconds, like every time the kit sends. */
function when(t: number) {
  const s = Math.round(Date.now() / 1000 - t);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Pins and popovers on the canvas, in screen space. */
export function CommentPins() {
  const ctl = useCtl();
  const comments = useEditor((s) => s.comments);
  const open = useEditor((s) => s.openComment);
  const draft = useEditor((s) => s.draftPin);
  const cam = useEditor((s) => s.camera);
  useEditor((s) => s.doc);
  useEditor((s) => s.pageId);
  const showResolved = useEditor((s) => s.commentsOpen);
  const pins = comments
    .filter((c) => c.state === "open" || c.id === open || showResolved)
    .map((c, i) => ({ c, n: i + 1, at: ctl.commentPoint(c) }))
    .filter((p): p is { c: DesignComment; n: number; at: { x: number; y: number } } => !!p.at);
  const openPin = pins.find((p) => p.c.id === open);
  const draftAt = draft ? (draft.nodeId ? ctl.commentPoint({ ...draft, id: "", itemId: "", by: { kind: "user", id: "", name: "" }, text: "", replies: [], state: "open", createdAt: 0 }) : { x: draft.x, y: draft.y }) : null;
  return (
    <>
      {pins.map(({ c, n, at }) => {
        const s = toScreen(cam, at);
        return (
          <button
            key={c.id}
            type="button"
            className="de-pin"
            data-resolved={c.state === "resolved" || undefined}
            aria-pressed={c.id === open}
            style={{ left: s.x, top: s.y }}
            title={`${c.by.name}: ${c.text}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => ctl.store.set({ openComment: c.id === open ? null : c.id, draftPin: null })}
          >
            <span>{n}</span>
          </button>
        );
      })}
      {openPin && <Thread comment={openPin.c} at={toScreen(cam, openPin.at)} />}
      {draft && draftAt && <Composer at={toScreen(cam, draftAt)} />}
    </>
  );
}

/** A thread beside its pin, kept inside the canvas (flipped to the pin's left when needed). */
function usePlace(at: { x: number; y: number }, ref: React.RefObject<HTMLDivElement | null>) {
  const [box, setBox] = useState<{ w: number; h: number; cw: number; ch: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const canvas = el?.offsetParent as HTMLElement | null;
    if (!el || !canvas) return;
    const fit = () => setBox({ w: el.offsetWidth, h: el.offsetHeight, cw: canvas.clientWidth, ch: canvas.clientHeight });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  if (!box) return { left: at.x + 18, top: Math.max(8, at.y - 18) };
  const left = at.x + 18 + box.w > box.cw - 8 ? Math.max(8, at.x - 18 - box.w) : at.x + 18;
  const top = Math.max(8, Math.min(at.y - 18, box.ch - box.h - 8));
  return { left, top };
}

function Composer({ at }: { at: { x: number; y: number } }) {
  const ctl = useCtl();
  const [text, setText] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const draft = useEditor((s) => s.draftPin);
  useDismiss(ref, () => ctl.store.set({ draftPin: null }));
  const pos = usePlace(at, ref);
  const send = () => draft && text.trim() && void ctl.addComment(draft, text.trim());
  return (
    <>
      <span className="de-pin is-draft" style={{ left: at.x, top: at.y }} />
      <div ref={ref} className="de-pop de-thread" style={pos} onPointerDown={(e) => e.stopPropagation()}>
        <textarea
          className="de-input de-textarea"
          autoFocus
          placeholder="Add a comment"
          value={text}
          rows={3}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || !e.shiftKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="de-thread-actions">
          <span className="de-quiet">{draft?.nodeId ? `On ${ctl.doc.nodes[draft.nodeId]?.name ?? "a layer"}` : "On the page"}</span>
          <button type="button" className="de-btn is-dark is-small" disabled={!text.trim()} onClick={send}>
            <Icon name="send" size={13} />
            Comment
          </button>
        </div>
      </div>
    </>
  );
}

function Thread({ comment, at }: { comment: DesignComment; at: { x: number; y: number } }) {
  const ctl = useCtl();
  const ref = useRef<HTMLDivElement>(null);
  const [reply, setReply] = useState("");
  useDismiss(ref, () => ctl.store.set({ openComment: null }));
  const pos = usePlace(at, ref);
  const layer = comment.nodeId ? ctl.doc.nodes[comment.nodeId]?.name : null;
  return (
    <div ref={ref} className="de-pop de-thread" style={pos} onPointerDown={(e) => e.stopPropagation()}>
      <div className="de-thread-head">
        <span className="de-quiet">{layer ? `On ${layer}` : "On the page"}</span>
        <span className="de-spacer" />
        <IconButton
          icon={comment.state === "open" ? "check" : "restore"}
          title={comment.state === "open" ? "Resolve" : "Reopen"}
          onClick={() => void ctl.setCommentState(comment.id, comment.state === "open" ? "resolved" : "open")}
        />
        {comment.by.kind === "user" && <IconButton icon="trash" title="Delete" onClick={() => void ctl.removeComment(comment.id)} />}
        <IconButton icon="x" title="Close" onClick={() => ctl.store.set({ openComment: null })} />
      </div>
      <Message by={comment.by} text={comment.text} at={comment.createdAt} />
      {comment.replies.map((r) => (
        <Message key={r.id} by={r.by} text={r.text} at={r.createdAt} />
      ))}
      <div className="de-reply">
        <input
          className="de-input"
          placeholder="Reply"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && reply.trim() && !e.nativeEvent.isComposing) {
              void ctl.replyComment(comment.id, reply.trim());
              setReply("");
            }
          }}
        />
        <IconButton
          icon="send"
          title="Reply"
          disabled={!reply.trim()}
          onClick={() => {
            void ctl.replyComment(comment.id, reply.trim());
            setReply("");
          }}
        />
      </div>
    </div>
  );
}

function Message({ by, text, at }: { by: Author; text: string; at: number }) {
  return (
    <div className="de-msg">
      <Face by={by} size={24} />
      <div className="de-msg-body">
        <div className="de-msg-meta">
          <b>{by.name}</b>
          <span className="de-quiet">{when(at)}</span>
        </div>
        <p>{text}</p>
      </div>
    </div>
  );
}

/** The side list of comments (right panel while Comments is on). */
export function CommentsPanel() {
  const ctl = useCtl();
  const comments = useEditor((s) => s.comments);
  const open = useEditor((s) => s.openComment);
  const [filter, setFilter] = useState<"open" | "resolved">("open");
  const list = comments.filter((c) => c.state === filter).sort((a, b) => b.createdAt - a.createdAt);
  const counts = { open: comments.filter((c) => c.state === "open").length, resolved: comments.filter((c) => c.state === "resolved").length };
  useEffect(() => {
    if (!counts.open && counts.resolved) setFilter("resolved");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="de-comments">
      <div className="de-panel-head">
        <span className="de-panel-title">Comments</span>
        <IconButton icon="x" title="Close comments" onClick={() => ctl.store.set({ commentsOpen: false })} />
      </div>
      <div className="de-tabs is-small">
        {(["open", "resolved"] as const).map((f) => (
          <button key={f} type="button" className="de-tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
            <Icon name={f === "open" ? "comment" : "check"} size={13} />
            {f === "open" ? "Open" : "Resolved"} <span className="de-count">{counts[f]}</span>
          </button>
        ))}
      </div>
      <div className="de-comment-list">
        {!list.length && <p className="de-empty">{filter === "open" ? "No open comments. Press C and click the canvas to pin one." : "Nothing resolved yet."}</p>}
        {list.map((c) => {
          const page = ctl.doc.pages.find((p) => p.id === c.pageId);
          const layer = c.nodeId ? ctl.doc.nodes[c.nodeId]?.name : null;
          return (
            <button
              key={c.id}
              type="button"
              className="de-comment-card"
              aria-selected={c.id === open}
              onClick={() => {
                if (c.pageId !== ctl.state.pageId && page) ctl.store.set({ pageId: c.pageId });
                ctl.store.set({ openComment: c.id, draftPin: null });
                if (c.nodeId && ctl.doc.nodes[c.nodeId]) ctl.reveal(c.nodeId);
              }}
            >
              <div className="de-msg">
                <Face by={c.by} size={24} />
                <div className="de-msg-body">
                  <div className="de-msg-meta">
                    <b>{c.by.name}</b>
                    <span className="de-quiet">{when(c.createdAt)}</span>
                  </div>
                  <p>{c.text}</p>
                  <span className="de-quiet">
                    {[page?.name, layer].filter(Boolean).join(" · ")}
                    {c.replies.length ? ` · ${c.replies.length} ${c.replies.length === 1 ? "reply" : "replies"}` : ""}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

