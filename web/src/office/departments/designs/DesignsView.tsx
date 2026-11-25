// A UI Studio's body, full screen and in the tablet alike, laid out like a design tool's file
// browser. A sidebar holds the studio's name (full screen), the views with their counts (all,
// waiting for you, in progress, approved, archived) and the designers: new work starts by
// messaging one of them in chat, so each designer row opens their chat. The main pane has the
// view's title, a search over the briefs and the way back, then a grid of large cards with each
// file's cover, state, title, maker, version and time. A card opens the file in the design editor;
// its "…" menu archives it, and under Archived restores it or deletes it for good (after a confirm).
//
// Keys (no text box focused): arrows choose · Enter opens · / searches

import { useEffect, useMemo, useRef, useState } from "react";
import type { Agent } from "../../hub/contract";
import { useAgentAvatars } from "../../hub/avatars";
import { Face } from "../../hub/Face";
import { useHub } from "../../hub/hubStore";
import { departmentStore, fileUrl, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi } from "../deptUi";
import type { Department, Item } from "../types";
import { type Work, worksOf } from "../work";
import { briefText, type DesignFilter, designTitle, keeps, platformOf } from "./designFiles";
import { ago, ConfirmDelete, Glyph, type GlyphName, Makers, MenuItem, messageAgent, useMakers } from "./studioParts";
import "./designs.css";

const STATE_WORD: Record<Item["state"], string> = {
  making: "Being made",
  review: "Waiting for you",
  approved: "Approved",
  commented: "Sent back",
  redo: "Sent back",
  failed: "Not finished",
};

const FILTERS: { id: DesignFilter; word: string; icon: GlyphName; blurb: string }[] = [
  { id: "all", word: "All designs", icon: "grid", blurb: "" },
  { id: "waiting", word: "Waiting for you", icon: "inbox", blurb: "Finished screens the designers sent you to review." },
  { id: "making", word: "In progress", icon: "pen", blurb: "Designs being made or reworked right now." },
  { id: "approved", word: "Approved", icon: "check", blurb: "Designs you signed off." },
  { id: "archived", word: "Archived", icon: "archive", blurb: "Kept out of the studio's lists and screens until you restore or delete them." },
];

type Props = {
  dept: Department;
  teamId?: string | null;
  /** The studio's (or team's) name and a line under it, shown at the top of the sidebar (full screen). */
  heading?: { title: string; sub: string } | null;
  /** The way back out (full screen); the tablet has its own. */
  onLeave?: (() => void) | null;
};

export function DesignsView({ dept, teamId = null, heading = null, onLeave = null }: Props) {
  const { data, busy } = useDepartments();
  const hub = useHub();
  const kind = kindOf(data, dept);
  const designers = useMakers(dept, kind, designTitle);
  const live = useMemo(() => worksOf(data, dept.id, "designs", teamId), [data, dept.id, teamId]);
  const archived = useMemo(() => worksOf(data, dept.id, "designs", teamId, "only"), [data, dept.id, teamId]);
  const [filter, setFilter] = useState<DesignFilter>("all");
  const [query, setQuery] = useState("");
  const pool = filter === "archived" ? archived : live;
  const works = useMemo(() => pool.filter((w) => keeps(filter, w.newest, query)), [pool, filter, query]);
  const [picked, setPicked] = useState(0);
  const [menu, setMenu] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Work | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const byKeys = useRef(false);
  const at = Math.min(picked, Math.max(0, works.length - 1));

  const makerName = (item: Item): string => {
    if (!item.madeBy) return "";
    return hub.data.agents.find((a) => a.id === item.madeBy)?.name ?? designers.find((d) => d.id === item.madeBy)?.name ?? "";
  };

  // Keys: arrows choose a card, Enter opens it, / goes to the search.
  const worksRef = useRef(works);
  worksRef.current = works;
  // What Escape closes first, read by the keys below (the studio closes only when nothing is open).
  const open = useRef({ menu, confirm, query });
  open.current = { menu, confirm, query };
  useEffect(() => {
    deptUi.setViewKeys((e, editable) => {
      if (e.code === "Escape") {
        const now = open.current;
        if (now.confirm) setConfirm(null);
        else if (now.menu) setMenu(null);
        else if (e.target === search.current) {
          if (now.query) setQuery("");
          else search.current?.blur();
        } else return false;
        return true;
      }
      // The delete confirm takes every other key while it is up (its buttons are clicked).
      if (open.current.confirm) return !editable;
      if (editable || e.metaKey || e.ctrlKey || e.altKey) return false;
      const list = worksRef.current;
      const gridEl = grid.current?.querySelector<HTMLElement>(".dsg-grid");
      const cols = gridEl ? getComputedStyle(gridEl).gridTemplateColumns.split(" ").filter(Boolean).length : 1;
      const move = (d: number) => {
        setMenu(null);
        byKeys.current = true;
        setPicked((p) => Math.max(0, Math.min(list.length - 1, Math.min(p, list.length - 1) + d)));
      };
      switch (e.code) {
        case "ArrowLeft":
          move(-1);
          return true;
        case "ArrowRight":
          move(1);
          return true;
        case "ArrowUp":
          move(-cols);
          return true;
        case "ArrowDown":
          move(cols);
          return true;
        case "Enter":
        case "NumpadEnter": {
          const w = list[Math.min(picked, list.length - 1)];
          if (w && !e.repeat) deptUi.openDesign(dept.id, w.newest.id);
          return true;
        }
        case "Slash":
          if (!e.repeat) search.current?.focus({ preventScroll: true });
          return true;
      }
      return false;
    });
    return () => deptUi.setViewKeys(null);
  }, [dept.id, picked]);

  // A card chosen with the keys is scrolled into view (one under the mouse is already there). The
  // first card scrolls the list to its top, so the section title above it shows too.
  useEffect(() => {
    if (!byKeys.current) return;
    byKeys.current = false;
    if (at === 0) grid.current?.scrollTo({ top: 0 });
    else grid.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  // A menu closes on a click elsewhere (and on Escape, in the keys above).
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".dsg-menu, .dsg-more")) setMenu(null);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [menu]);

  const count = (f: DesignFilter) => (f === "archived" ? archived.length : live.filter((w) => keeps(f, w.newest, "")).length);
  const sections: { title: string; works: Work[] }[] =
    filter === "all" && !query.trim()
      ? [
          { title: "Waiting for you", works: works.filter((w) => w.newest.state === "review") },
          { title: "In progress", works: works.filter((w) => ["making", "commented", "redo"].includes(w.newest.state)) },
          { title: "Everything else", works: works.filter((w) => !["review", "making", "commented", "redo"].includes(w.newest.state)) },
        ].filter((s) => s.works.length)
      : [{ title: "", works }];
  const free = designers.find((d) => d.free && d.agent) ?? designers.find((d) => d.agent);

  const current = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
  const waitingN = count("waiting");
  const summary =
    filter === "all"
      ? `${live.length} ${live.length === 1 ? "design" : "designs"}${waitingN ? ` · ${waitingN} waiting for your review` : ""}`
      : current.blurb;
  const pickFilter = (f: DesignFilter) => {
    setFilter(f);
    setPicked(0);
    setMenu(null);
  };

  return (
    <div className="dsg-page" data-chrome={heading ? "full" : undefined}>
      <aside className="dsg-side">
        {heading && (
          <div className="dsg-brand">
            <span className="dsg-brand-mark" aria-hidden>
              <Glyph name="layout" />
            </span>
            <span className="dsg-brand-text">
              <b>{heading.title}</b>
              <span>{heading.sub}</span>
            </span>
          </div>
        )}
        <nav className="dsg-nav" role="tablist" aria-label="Show" aria-orientation="vertical">
          {FILTERS.map((f) => {
            const n = count(f.id);
            return (
              <button key={f.id} type="button" role="tab" tabIndex={-1} aria-selected={f.id === filter} className="dsg-nav-item" data-filter={f.id} onClick={() => pickFilter(f.id)}>
                <Glyph name={f.icon} />
                <span className="dsg-nav-word">{f.id === "all" ? "All" : f.word}</span>
                <span className="dsg-nav-n" data-hot={(f.id === "waiting" && n > 0) || undefined}>
                  {n}
                </span>
              </button>
            );
          })}
        </nav>
        <Makers makers={designers} label="Designers" />
        <div className="dsg-side-foot">
          <div className="dsg-tip">
            <span className="dsg-tip-icon" aria-hidden>
              <Glyph name="chat" />
            </span>
            <p>
              <b>New designs start in chat</b> Tell a designer what you need; the screens show up here for your review.
            </p>
          </div>
          <p className="dsg-keys" aria-hidden>
            <span>
              <kbd>↵</kbd> open
            </span>
            <span>
              <kbd>/</kbd> search
            </span>
            <span>
              <kbd>←</kbd>
              <kbd>→</kbd> choose
            </span>
          </p>
        </div>
      </aside>
      <section className="dsg-files" aria-label={`${dept.name}: design files`}>
        <header className="dsg-top">
          <div className="dsg-top-text">
            <h2>{current.word}</h2>
            {summary && <p>{summary}</p>}
          </div>
          <label className="dsg-search">
            <Glyph name="search" />
            <input
              ref={search}
              type="search"
              value={query}
              placeholder="Search designs"
              aria-label="Search designs"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
            {!query && <kbd>/</kbd>}
          </label>
          {onLeave && (
            <button type="button" className="dsg-btn dsg-leave" tabIndex={-1} onClick={onLeave} title="Back to the office (Esc)">
              <Glyph name="back" />
              Office
              <kbd>Esc</kbd>
            </button>
          )}
        </header>
        <div className="dsg-scroll" ref={grid}>
          {live.length === 0 && filter !== "archived" ? (
            <div className="dsg-empty">
              <EmptyArt />
              <h3>{archived.length ? "No designs in the studio right now" : "No designs yet"}</h3>
              <p>To start one, message a designer in chat with what you need. They build the screens here, where you can watch, edit and comment, and send them to you for review.</p>
              {free && (
                <button type="button" className="dsg-btn is-ink" tabIndex={-1} onClick={() => messageAgent(free.id)}>
                  <Glyph name="chat" /> Message {free.name}
                </button>
              )}
            </div>
          ) : works.length === 0 ? (
            <div className="dsg-empty is-small">
              <span className="dsg-empty-icon" aria-hidden>
                <Glyph name={query.trim() ? "search" : current.icon} />
              </span>
              <h3>{filter === "archived" && !query.trim() ? "Nothing archived" : "Nothing here"}</h3>
              <p>{query.trim() ? `No design matches “${query.trim()}”.` : filter === "archived" ? "Designs you archive are kept here until you restore or delete them." : "No designs in this view yet."}</p>
            </div>
          ) : (
            sections.map((s) => (
              <div key={s.title || "list"} className="dsg-section">
                {s.title && (
                  <h3 className="dsg-section-title">
                    {s.title} <span>{s.works.length}</span>
                  </h3>
                )}
                <div className="dsg-grid">
                  {s.works.map((w) => {
                    const index = works.indexOf(w);
                    return (
                      <Card
                        key={w.group}
                        work={w}
                        index={index}
                        current={index === at}
                        maker={makerName(w.newest)}
                        makerAgent={hub.data.agents.find((a) => a.id === w.newest.madeBy)}
                        busy={!!busy[w.newest.id]}
                        menuOpen={menu === w.group}
                        onPick={() => setPicked(index)}
                        onMenu={(open) => setMenu(open ? w.group : null)}
                        onOpen={() => deptUi.openDesign(dept.id, w.newest.id)}
                        onArchive={() => void departmentStore.archive(w.newest.id)}
                        onRestore={() => void departmentStore.unarchive(w.newest.id)}
                        onDelete={() => setConfirm(w)}
                        onAsk={w.newest.madeBy && designers.some((d) => d.id === w.newest.madeBy && d.agent) ? () => messageAgent(w.newest.madeBy) : null}
                      />
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
      {confirm && (
        <ConfirmDelete
          work={confirm}
          title={designTitle(confirm.newest.brief)}
          one="design"
          busy={!!busy[confirm.newest.id]}
          onCancel={() => setConfirm(null)}
          onDelete={async () => {
            if (await departmentStore.deleteItem(confirm.newest.id)) setConfirm(null);
          }}
        />
      )}
    </div>
  );
}

type CardProps = {
  work: Work;
  index: number;
  current: boolean;
  maker: string;
  makerAgent: Agent | undefined;
  busy: boolean;
  menuOpen: boolean;
  onPick(): void;
  onMenu(open: boolean): void;
  onOpen(): void;
  onArchive(): void;
  onRestore(): void;
  onDelete(): void;
  /** Opens the maker's chat (to ask again), when the maker is in the office. */
  onAsk: (() => void) | null;
};

function Card({ work, index, current, maker, makerAgent, busy, menuOpen, onPick, onMenu, onOpen, onArchive, onRestore, onDelete, onAsk }: CardProps) {
  const avatarOf = useAgentAvatars();
  const item = work.newest;
  const title = designTitle(item.brief);
  const platform = platformOf(item.brief);
  const isArchived = item.archivedAt != null;
  const making = item.state === "making";
  const failed = item.state === "failed";
  const state = isArchived ? `Archived ${ago(item.archivedAt ?? item.updatedAt)}` : making && maker ? `${maker} is designing` : STATE_WORD[item.state];
  const versions = work.versions.length;
  return (
    <article className="dsg-card" data-index={index} data-state={item.state} data-archived={isArchived || undefined} aria-current={current || undefined} onMouseEnter={onPick}>
      <button
        type="button"
        className="dsg-card-hit"
        tabIndex={-1}
        title={briefText(item.brief)}
        aria-label={isArchived ? `Open ${title}, archived` : `Open ${title}`}
        onClick={() => {
          onPick();
          onOpen();
        }}
      />
      <div className="dsg-cover" data-state={isArchived ? "archived" : item.state}>
        <Thumb item={item} title={title} />
        <span className="dsg-state" data-state={isArchived ? "archived" : item.state}>
          {state}
        </span>
        {making && <span className="dsg-making-bar" aria-hidden />}
      </div>
      <div className="dsg-card-body">
        <div className="dsg-card-title">{title}</div>
        <div className="dsg-card-meta">
          {maker && (
            <span className="dsg-maker">
              <Face avatar={avatarOf(makerAgent ?? ({ id: item.madeBy, name: maker, appearance: "" } as Agent))} size="xs" />
              {maker}
            </span>
          )}
          <span className="dsg-meta-rest">
            {[platform, `v${item.version}${versions > 1 ? ` of ${versions}` : ""}`, ago(item.updatedAt)].filter(Boolean).join(" · ")}
          </span>
        </div>
        {failed && !isArchived && (
          <div className="dsg-failed">
            <p>{item.reason || "This design was not finished."}</p>
            <div className="dsg-failed-actions">
              {onAsk && (
                <button type="button" className="dsg-btn is-small is-ink" tabIndex={-1} onClick={onAsk}>
                  <Glyph name="chat" /> Ask {maker || "the designer"} again
                </button>
              )}
              <button type="button" className="dsg-btn is-small" tabIndex={-1} disabled={busy} onClick={onArchive}>
                <Glyph name="archive" /> Archive
              </button>
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        className="dsg-more"
        tabIndex={-1}
        aria-label={`More for ${title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          onPick();
          onMenu(!menuOpen);
        }}
      >
        <Glyph name="more" />
      </button>
      {menuOpen && (
        <div className="dsg-menu" role="menu" aria-label={title}>
          {isArchived ? (
            <>
              <MenuItem icon="open" word="Open" onClick={() => (onMenu(false), onOpen())} />
              <MenuItem icon="restore" word="Restore" disabled={busy} onClick={() => (onMenu(false), onRestore())} />
              <MenuItem icon="trash" word="Delete for good…" danger disabled={busy} onClick={() => (onMenu(false), onDelete())} />
            </>
          ) : (
            <>
              <MenuItem icon="open" word={making ? "Watch" : "Open"} onClick={() => (onMenu(false), onOpen())} />
              {onAsk && <MenuItem icon="chat" word={`Message ${maker}`} onClick={() => (onMenu(false), onAsk())} />}
              <MenuItem icon="archive" word="Archive" disabled={busy || making} hint={making ? "Ready first" : undefined} onClick={() => (onMenu(false), onArchive())} />
            </>
          )}
        </div>
      )}
    </article>
  );
}

/** A design file's cover on the canvas-grey well, or its state drawn in the same frame. */
function Thumb({ item, title }: { item: Item; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [shape, setShape] = useState<"tall" | "wide" | null>(null);
  useEffect(() => {
    setUrl(null);
    setBroken(false);
    setShape(null);
    const pending = item.cover ? fileUrl(item, "cover") : null;
    if (!pending) return;
    let live = true;
    pending.then(
      (u) => live && setUrl(u),
      () => live && setBroken(true),
    );
    return () => {
      live = false;
    };
  }, [item.id, item.file, item.cover]);

  if (item.cover && !broken) {
    // The screen peeks up out of the cover, top first: phones narrow, wide screens near full width.
    return (
      <span className="dsg-thumb" data-shape={shape ?? undefined}>
        {url && (
          <img
            src={url}
            alt={title}
            draggable={false}
            decoding="async"
            onLoad={(e) => {
              const img = e.currentTarget;
              setShape(img.naturalHeight > img.naturalWidth * 1.15 ? "tall" : "wide");
            }}
          />
        )}
      </span>
    );
  }
  const phone = /iphone|android|ipad|tablet|ios/i.test(platformOf(item.brief));
  // A failed one says so under its title; its cover is only the faded frame.
  const word = item.state === "making" ? "Designing the screens" : item.state === "failed" ? "" : broken ? "Preview could not load" : "No preview yet";
  return (
    <span className="dsg-thumb is-blank" data-state={item.state} role="img" aria-label={`${title}: ${word || "not finished"}`}>
      <svg viewBox="0 0 120 80" aria-hidden className="dsg-blank-art">
        {phone ? (
          <>
            <rect x="46" y="8" width="28" height="56" rx="5" className="b-frame" />
            <rect x="51" y="16" width="14" height="3" rx="1.5" className="b-line" />
            <rect x="51" y="24" width="18" height="14" rx="2" className="b-fill" />
            <rect x="51" y="54" width="18" height="5" rx="2.5" className="b-line" />
          </>
        ) : (
          <>
            <rect x="22" y="10" width="76" height="52" rx="4" className="b-frame" />
            <rect x="22" y="10" width="16" height="52" rx="4" className="b-fill" />
            <rect x="44" y="17" width="22" height="3" rx="1.5" className="b-line" />
            <rect x="44" y="26" width="23" height="14" rx="2" className="b-fill" />
            <rect x="70" y="26" width="22" height="14" rx="2" className="b-fill" />
            <rect x="44" y="45" width="48" height="10" rx="2" className="b-fill" />
          </>
        )}
      </svg>
      {word && <span className="dsg-blank-word">{word}</span>}
    </span>
  );
}

/** Two phone frames and a desktop frame, drawn in the UI's own lines. */
function EmptyArt() {
  return (
    <svg className="dsg-empty-art" viewBox="0 0 160 96" aria-hidden>
      <rect x="6" y="18" width="92" height="64" rx="6" className="a-panel" />
      <rect x="12" y="26" width="30" height="5" rx="2.5" className="a-line" />
      <rect x="12" y="36" width="80" height="22" rx="4" className="a-fill" />
      <rect x="12" y="63" width="38" height="12" rx="3" className="a-line" />
      <rect x="104" y="8" width="44" height="80" rx="8" className="a-panel" />
      <rect x="110" y="18" width="24" height="4" rx="2" className="a-line" />
      <circle cx="126" cy="44" r="12" className="a-fill" />
      <rect x="110" y="70" width="32" height="9" rx="4.5" className="a-accent" />
    </svg>
  );
}
