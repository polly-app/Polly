// Pieces the studios' dashboards share (the UI Studio's designs, the Media Studio's videos and
// posters): the line icons, a card's menu row, the delete confirm, the makers in the sidebar and how
// long ago something changed. Styled by designs.css (the `dsg-` classes).

import { type ReactNode, useEffect, useMemo, useRef } from "react";
import type { Agent } from "../../hub/contract";
import { useAgentAvatars } from "../../hub/avatars";
import { Face } from "../../hub/Face";
import { useHub } from "../../hub/hubStore";
import { hubUi } from "../../hub/hubUi";
import { useDepartments } from "../departmentStore";
import { deptUi } from "../deptUi";
import { extrasOf } from "../teamPlaces";
import type { Department, DepartmentKind } from "../types";
import type { Work } from "../work";
import "./designs.css";

/** Opens an agent's chat in the tablet, leaving the studio view it was asked from. */
export function messageAgent(agentId: string) {
  deptUi.close();
  deptUi.closeFullScreen();
  hubUi.openChat(agentId, false);
}

/** One of a studio's makers (designers, media makers), as the sidebar shows them. */
export type Maker = { id: string; name: string; agent: Agent | undefined; free: boolean; status: string };

/** A studio's own makers (its residents and the ones hired into it), with what they are on.
 * `titleOf` names a piece from its brief. */
export function useMakers(dept: Department, kind: DepartmentKind | undefined, titleOf: (brief: string) => string): Maker[] {
  const { data } = useDepartments();
  const hub = useHub();
  return useMemo(() => {
    const own = [
      ...dept.residentIds.map((id, i) => ({ id, name: kind?.residents[i]?.name ?? "" })),
      ...extrasOf(dept)
        .filter((e) => !e.teamId)
        .map((e) => ({ id: e.agentId, name: e.spec?.name ?? "" })),
    ];
    return own.map(({ id, name }) => {
      const agent = hub.data.agents.find((a) => a.id === id);
      const making = Object.values(data.items)
        .filter((i) => i.departmentId === dept.id && i.madeBy === id && i.state === "making")
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      const on = making ? `on “${titleOf(making.brief)}”` : agent?.currentTask ? `on ${agent.currentTask}` : "";
      let status: string;
      let free = false;
      if (!agent) status = "Not in the office";
      else if (agent.state === "offline") status = "Offline";
      else if (agent.state === "stuck") status = "Stuck, needs a look";
      else if (agent.state === "needs_you") status = "Waiting for your answer";
      else if (agent.state === "working" || making) status = on ? `Busy, ${on}` : "Busy";
      else {
        status = "Free";
        free = true;
      }
      return { id, name: agent?.name || name, agent, free, status };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept, kind, data.items, hub.data.agents]);
}

/** A studio's makers in the sidebar; a row opens that maker's chat (new work starts there). */
export function Makers({ makers: designers, label }: { makers: Maker[]; label: string }) {
  const avatarOf = useAgentAvatars();
  if (designers.length === 0) return null;
  return (
    <section className="dsg-team" aria-label={label}>
      <h3 className="dsg-side-label">{label}</h3>
      <ul className="dsg-people">
        {designers.map((d) => {
          const tone = !d.agent ? "off" : d.free ? "free" : d.agent.state === "stuck" || d.agent.state === "needs_you" ? "attention" : "busy";
          return (
            <li key={d.id}>
              <button type="button" className="dsg-person" tabIndex={-1} disabled={!d.agent} title={d.agent ? `Message ${d.name}` : `${d.name} is not in the office`} onClick={() => messageAgent(d.id)}>
                <Face avatar={avatarOf(d.agent ?? ({ id: d.id, name: d.name, appearance: "" } as Agent))} size="sm" />
                <span className="dsg-person-text">
                  <b>{d.name}</b>
                  <span data-tone={tone}>{d.status}</span>
                </span>
                <span className="dsg-person-chat" aria-hidden>
                  <Glyph name="chat" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function MenuItem({ icon, word, onClick, danger, disabled, hint }: { icon: GlyphName; word: string; onClick(): void; danger?: boolean; disabled?: boolean; hint?: string }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} className="dsg-menu-item" data-danger={danger || undefined} disabled={disabled} onClick={onClick}>
      <Glyph name={icon} />
      <span>{word}</span>
      {hint && <em>{hint}</em>}
    </button>
  );
}

/** Asks before a result is deleted for good. `one` is what one is called ("design", "video"). */
export function ConfirmDelete({ work, title, one, busy, onCancel, onDelete }: { work: Work; title: string; one: string; busy: boolean; onCancel(): void; onDelete(): void }) {
  const n = work.versions.length;
  const ref = useRef<HTMLDivElement>(null);
  // Escape cancels it (the studio's keys ask the view first).
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="dsg-scrim" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dsg-dialog" role="alertdialog" aria-modal="true" aria-label={`Delete ${title} for good?`} tabIndex={-1} ref={ref}>
        <h3>Delete “{title}” for good?</h3>
        <p>
          {n > 1 ? `All ${n} versions, their` : `The ${one}, its`} comments and files are removed from this Mac. This cannot be undone.
        </p>
        <div className="dsg-dialog-actions">
          <button type="button" className="dsg-btn" tabIndex={-1} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="dsg-btn is-danger" tabIndex={-1} disabled={busy} onClick={onDelete}>
            {busy ? "Deleting…" : "Delete for good"}
          </button>
        </div>
      </div>
    </div>
  );
}

export type GlyphName = "search" | "chat" | "more" | "archive" | "restore" | "trash" | "open" | "grid" | "inbox" | "pen" | "check" | "back" | "layout" | "video" | "poster" | "play" | "spark" | "download";
const GLYPHS: Record<GlyphName, ReactNode> = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  chat: <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7.5L7 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="4.5" rx="1" />
      <path d="M5 8.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5M10 12.5h4" />
    </>
  ),
  restore: <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4.5V9h4.5" />,
  trash: <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.2a1 1 0 0 0 1 .8h7.2a1 1 0 0 0 1-.8L17.5 7M10.2 11v5M13.8 11v5" />,
  open: <path d="M7 17 17 7M9 7h8v8" />,
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.6" />
      <rect x="13" y="4" width="7" height="7" rx="1.6" />
      <rect x="4" y="13" width="7" height="7" rx="1.6" />
      <rect x="13" y="13" width="7" height="7" rx="1.6" />
    </>
  ),
  inbox: <path d="M4 13.5 6.4 6a1.5 1.5 0 0 1 1.4-1h8.4a1.5 1.5 0 0 1 1.4 1L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18v-4.5Zm0 0h4.5l1.5 2.5h4l1.5-2.5H20" />,
  pen: <path d="M14.5 5.5 18.5 9.5M4 20l1-4.5L15.8 4.7a1.4 1.4 0 0 1 2 0l1.5 1.5a1.4 1.4 0 0 1 0 2L8.5 19 4 20Z" />,
  check: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.3 12.2 2.6 2.6 4.9-5.3" />
    </>
  ),
  back: <path d="M19 12H5.5M11 6l-6 6 6 6" />,
  video: (
    <>
      <rect x="3" y="5.5" width="13" height="13" rx="2.5" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  poster: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2.2" />
      <path d="m5 16 4-4a1.4 1.4 0 0 1 2 0l5 5" />
      <circle cx="15" cy="8" r="1.5" />
    </>
  ),
  play: <path d="M8.5 6.2v11.6a.8.8 0 0 0 1.2.7l9.3-5.8a.8.8 0 0 0 0-1.4L9.7 5.5a.8.8 0 0 0-1.2.7Z" fill="currentColor" stroke="none" />,
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />,
  spark: <path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.4l-1.9-5.6L4.5 10.9 10.1 9 12 3.5Z" />,
  layout: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9h17M9 9v10.5" />
    </>
  ),
};

export function Glyph({ name }: { name: GlyphName }) {
  return (
    <svg className="dsg-glyph" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {GLYPHS[name]}
    </svg>
  );
}

export function ago(seconds: number): string {
  const s = Math.max(0, Date.now() / 1000 - seconds);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
