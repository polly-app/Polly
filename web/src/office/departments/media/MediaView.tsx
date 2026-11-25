// The Media Studio's dashboard, full screen and in the tablet alike, laid out like the UI Studio's
// file browser (the same sidebar, cards and menus): the studio, its views with counts (all, waiting
// for you, in progress, approved, archived) and its media makers in the sidebar; new work starts by
// messaging a maker in chat. The main pane has the view's title, a Videos / Posters switch, a
// search and the way back, then a grid of cards: a video's still with its length, a poster on its
// well. A card opens the piece in its editor (`deptUi.openWork`); its "…" menu downloads it,
// archives it, and under Archived restores it or deletes it for good (after a confirm).
//
// Keys (no text box focused): arrows choose · Enter opens · / searches · 1 2 3 all, videos, posters

import { useEffect, useMemo, useRef, useState } from "react";
import type { Agent } from "../../hub/contract";
import { useAgentAvatars } from "../../hub/avatars";
import { Face } from "../../hub/Face";
import { useHub } from "../../hub/hubStore";
import { departmentStore, fileUrl, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { type DesignFilter, keeps } from "../designs/designFiles";
import { ago, ConfirmDelete, Glyph, type GlyphName, Makers, MenuItem, messageAgent, useMakers } from "../designs/studioParts";
import { MEDIA_STATE_WORD, mediaTitle } from "../interior/mediaScreen";
import type { Department, Item, MediaGroup } from "../types";
import { clock, GROUP_WORD, GROUPS, type Work, worksOf } from "../work";
import { downloadPart } from "./exportFile";
import "../designs/designs.css";
import "./media.css";

const FILTERS: { id: DesignFilter; word: string; icon: GlyphName; blurb: string }[] = [
  { id: "all", word: "All work", icon: "grid", blurb: "" },
  { id: "waiting", word: "Waiting for you", icon: "inbox", blurb: "Finished pieces the makers sent you to watch and review." },
  { id: "making", word: "In progress", icon: "pen", blurb: "Pieces being made, rendered or reworked right now." },
  { id: "approved", word: "Approved", icon: "check", blurb: "Pieces you signed off." },
  { id: "archived", word: "Archived", icon: "archive", blurb: "Kept out of the studio's lists and screens until you restore or delete them." },
];

type Kinds = "all" | MediaGroup;
const KINDS: { id: Kinds; word: string; icon: GlyphName }[] = [
  { id: "all", word: "All", icon: "grid" },
  { id: "video", word: "Videos", icon: "video" },
  { id: "posters", word: "Posters", icon: "poster" },
];

/** Every live (or archived) piece of the studio, both kinds, waiting work first. */
function allWorks(data: ReturnType<typeof useDepartments>["data"], deptId: string, teamId: string | null, archived: "hide" | "only"): Work[] {
  const rank = (w: Work) => (w.newest.state === "review" ? 0 : w.newest.state === "making" ? 1 : w.newest.state === "failed" ? 2 : 3);
  return GROUPS.flatMap((g) => worksOf(data, deptId, g, teamId, archived)).sort((a, b) => rank(a) - rank(b) || b.newest.updatedAt - a.newest.updatedAt);
}

const groupOfWork = (w: Work): MediaGroup => (w.newest.kind === "video" || w.newest.kind === "clip" ? "video" : "posters");

type Props = {
  dept: Department;
  teamId?: string | null;
  /** The studio's (or team's) name and a line under it, shown at the top of the sidebar (full screen). */
  heading?: { title: string; sub: string } | null;
  /** The way back out (full screen); the tablet has its own. */
  onLeave?: (() => void) | null;
};

export function MediaView({ dept, teamId = null, heading = null, onLeave = null }: Props) {
  const { data, busy } = useDepartments();
  const hub = useHub();
  const kind = kindOf(data, dept);
  const makers = useMakers(dept, kind, mediaTitle);
  const live = useMemo(() => allWorks(data, dept.id, teamId, "hide"), [data, dept.id, teamId]);
  const archived = useMemo(() => allWorks(data, dept.id, teamId, "only"), [data, dept.id, teamId]);
  const [filter, setFilter] = useState<DesignFilter>("all");
  const [kinds, setKinds] = useState<Kinds>("all");
  const [query, setQuery] = useState("");
  const pool = filter === "archived" ? archived : live;
  const works = useMemo(() => pool.filter((w) => (kinds === "all" || groupOfWork(w) === kinds) && keeps(filter, w.newest, query)), [pool, filter, kinds, query]);
  const [picked, setPicked] = useState(0);
  const [menu, setMenu] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Work | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const byKeys = useRef(false);
  const at = Math.min(picked, Math.max(0, works.length - 1));

  const makerName = (item: Item): string => {
    if (!item.madeBy) return "";
    return hub.data.agents.find((a) => a.id === item.madeBy)?.name ?? makers.find((d) => d.id === item.madeBy)?.name ?? "";
  };
  const open = (w: Work) => deptUi.openWork(w.group);

  const worksRef = useRef(works);
  worksRef.current = works;
  const state = useRef({ menu, confirm, query });
  state.current = { menu, confirm, query };
  useEffect(() => {
    deptUi.setViewKeys((e, editable) => {
      if (e.code === "Escape") {
        const now = state.current;
        if (now.confirm) setConfirm(null);
        else if (now.menu) setMenu(null);
        else if (e.target === search.current) {
          if (now.query) setQuery("");
          else search.current?.blur();
        } else return false;
        return true;
      }
      if (state.current.confirm) return !editable;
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
          if (w && !e.repeat) open(w);
          return true;
        }
        case "Slash":
          if (!e.repeat) search.current?.focus({ preventScroll: true });
          return true;
        case "Digit1":
        case "Digit2":
        case "Digit3":
          setKinds(KINDS[Number(e.code.slice(5)) - 1].id);
          setPicked(0);
          return true;
      }
      return false;
    });
    return () => deptUi.setViewKeys(null);
  }, [dept.id, picked]);

  useEffect(() => {
    if (!byKeys.current) return;
    byKeys.current = false;
    if (at === 0) grid.current?.scrollTo({ top: 0 });
    else grid.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".dsg-menu, .dsg-more")) setMenu(null);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [menu]);

  const ofKind = (list: Work[]) => (kinds === "all" ? list : list.filter((w) => groupOfWork(w) === kinds));
  const count = (f: DesignFilter) => (f === "archived" ? ofKind(archived).length : ofKind(live).filter((w) => keeps(f, w.newest, "")).length);
  const kindCount = (k: Kinds) => (k === "all" ? live.length : live.filter((w) => groupOfWork(w) === k).length);
  const sections: { title: string; works: Work[] }[] =
    filter === "all" && !query.trim()
      ? [
          { title: "Waiting for you", works: works.filter((w) => w.newest.state === "review") },
          { title: "In progress", works: works.filter((w) => ["making", "commented", "redo"].includes(w.newest.state)) },
          { title: "Everything else", works: works.filter((w) => !["review", "making", "commented", "redo"].includes(w.newest.state)) },
        ].filter((s) => s.works.length)
      : [{ title: "", works }];
  const free = makers.find((d) => d.free && d.agent) ?? makers.find((d) => d.agent);

  const current = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
  const waitingN = count("waiting");
  const videos = live.filter((w) => groupOfWork(w) === "video").length;
  const posters = live.length - videos;
  const summary =
    filter === "all"
      ? [`${videos} ${videos === 1 ? "video" : "videos"}`, `${posters} ${posters === 1 ? "poster" : "posters"}`, waitingN ? `${waitingN} waiting for your review` : ""].filter(Boolean).join(" · ")
      : current.blurb;
  const pickFilter = (f: DesignFilter) => {
    setFilter(f);
    setPicked(0);
    setMenu(null);
  };
  const what = kinds === "all" ? "work" : GROUP_WORD[kinds].many;

  return (
    <div className="dsg-page med-dash" data-chrome={heading ? "full" : undefined}>
      <aside className="dsg-side">
        {heading && (
          <div className="dsg-brand">
            <span className="dsg-brand-mark" aria-hidden>
              <Glyph name="video" />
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
        <Makers makers={makers} label="Media makers" />
        <div className="dsg-side-foot">
          <div className="dsg-tip">
            <span className="dsg-tip-icon" aria-hidden>
              <Glyph name="chat" />
            </span>
            <p>
              <b>New work starts in chat</b> Tell a maker the video or poster you need; it shows up here for your review.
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
              <kbd>1</kbd>
              <kbd>3</kbd> kinds
            </span>
          </p>
        </div>
      </aside>
      <section className="dsg-files" aria-label={`${dept.name}: videos and posters`}>
        <header className="dsg-top">
          <div className="dsg-top-text">
            <h2>{current.word}</h2>
            {summary && <p>{summary}</p>}
          </div>
          <span className="mdb-kinds" role="group" aria-label="Kind of work">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                tabIndex={-1}
                aria-pressed={kinds === k.id}
                onClick={() => {
                  setKinds(k.id);
                  setPicked(0);
                }}
              >
                <Glyph name={k.icon} />
                {k.word}
                <span>{kindCount(k.id)}</span>
              </button>
            ))}
          </span>
          <label className="dsg-search">
            <Glyph name="search" />
            <input
              ref={search}
              type="search"
              value={query}
              placeholder="Search"
              aria-label="Search videos and posters"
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
              <h3>{archived.length ? "Nothing in the studio right now" : "No videos or posters yet"}</h3>
              <p>To start one, message a media maker in chat with what you need. They make it here, where you can watch it, draw and comment on it, and send it back or approve it.</p>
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
              <p>{query.trim() ? `Nothing matches “${query.trim()}”.` : filter === "archived" ? "Pieces you archive are kept here until you restore or delete them." : `No ${what} in this view yet.`}</p>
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
                        progress={data.progress[w.newest.id]?.done ?? null}
                        menuOpen={menu === w.group}
                        onPick={() => setPicked(index)}
                        onMenu={(o) => setMenu(o ? w.group : null)}
                        onOpen={() => open(w)}
                        onArchive={() => void departmentStore.archive(w.newest.id)}
                        onRestore={() => void departmentStore.unarchive(w.newest.id)}
                        onDelete={() => setConfirm(w)}
                        onAsk={w.newest.madeBy && makers.some((d) => d.id === w.newest.madeBy && d.agent) ? () => messageAgent(w.newest.madeBy) : null}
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
          title={mediaTitle(confirm.newest.brief)}
          one={groupOfWork(confirm) === "video" ? "video" : "poster"}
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
  progress: number | null;
  menuOpen: boolean;
  onPick(): void;
  onMenu(open: boolean): void;
  onOpen(): void;
  onArchive(): void;
  onRestore(): void;
  onDelete(): void;
  onAsk: (() => void) | null;
};

const ratioWord = (w: number, h: number): string => {
  if (!w || !h) return "";
  const r = w / h;
  if (Math.abs(r - 16 / 9) < 0.02) return "16:9";
  if (Math.abs(r - 9 / 16) < 0.02) return "9:16";
  if (Math.abs(r - 1) < 0.02) return "1:1";
  if (Math.abs(r - 4 / 5) < 0.02) return "4:5";
  return `${w}×${h}`;
};

function Card({ work, index, current, maker, makerAgent, busy, progress, menuOpen, onPick, onMenu, onOpen, onArchive, onRestore, onDelete, onAsk }: CardProps) {
  const avatarOf = useAgentAvatars();
  const item = work.newest;
  const group = groupOfWork(work);
  const title = mediaTitle(item.brief);
  const isArchived = item.archivedAt != null;
  const making = item.state === "making";
  const failed = item.state === "failed";
  const state = isArchived ? `Archived ${ago(item.archivedAt ?? item.updatedAt)}` : making ? (progress !== null ? `Rendering ${Math.round(progress * 100)}%` : maker ? `${maker} is making it` : "Being made") : MEDIA_STATE_WORD[item.state];
  const versions = work.versions.length;
  const format = work.job?.format;
  const seconds = format?.seconds ?? null;
  const facts = [group === "video" ? (item.kind === "clip" ? "Clip" : "Video") : "Poster", format ? ratioWord(format.width, format.height) : "", `v${item.version}${versions > 1 ? ` of ${versions}` : ""}`, ago(item.updatedAt)];
  const canDownload = !!item.file && !making && !failed;
  return (
    <article className="dsg-card mdb-card" data-index={index} data-state={item.state} data-group={group} data-archived={isArchived || undefined} aria-current={current || undefined} onMouseEnter={onPick}>
      <button
        type="button"
        className="dsg-card-hit"
        tabIndex={-1}
        title={item.brief}
        aria-label={isArchived ? `Open ${title}, archived` : `Open ${title}`}
        onClick={() => {
          onPick();
          onOpen();
        }}
      />
      <div className="dsg-cover mdb-cover" data-group={group} data-state={isArchived ? "archived" : item.state}>
        <Thumb item={item} group={group} title={title} progress={progress} />
        <span className="dsg-state" data-state={isArchived ? "archived" : item.state}>
          {state}
        </span>
        {group === "video" && seconds ? <span className="mdb-time">{clock(seconds)}</span> : null}
        {group === "video" && !making && !failed && (
          <span className="mdb-play" aria-hidden>
            <Glyph name="play" />
          </span>
        )}
        {making && (progress !== null ? <span className="mdb-progress" style={{ ["--p" as string]: progress }} aria-hidden /> : <span className="dsg-making-bar" aria-hidden />)}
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
          <span className="dsg-meta-rest">{facts.filter(Boolean).join(" · ")}</span>
        </div>
        {failed && !isArchived && (
          <div className="dsg-failed">
            <p>{item.reason || "This piece was not finished."}</p>
            <div className="dsg-failed-actions">
              {onAsk && (
                <button type="button" className="dsg-btn is-small is-ink" tabIndex={-1} onClick={onAsk}>
                  <Glyph name="chat" /> Ask {maker || "the maker"} again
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
              {canDownload && <MenuItem icon="download" word={group === "video" ? "Download MP4" : "Download"} onClick={() => (onMenu(false), void downloadPart(item, "main"))} />}
              <MenuItem icon="archive" word="Archive" disabled={busy || making} hint={making ? "Ready first" : undefined} onClick={() => (onMenu(false), onArchive())} />
            </>
          )}
        </div>
      )}
    </article>
  );
}

/** A video's still, filling its frame; a poster, whole on the well with a soft shadow. */
function Thumb({ item, group, title, progress }: { item: Item; group: MediaGroup; title: string; progress: number | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const part = group === "video" ? "cover" : "main";
  const has = item.state !== "making" && (group === "video" ? !!item.cover : !!item.file);
  useEffect(() => {
    setUrl(null);
    setBroken(false);
    setLoaded(false);
    const pending = has ? fileUrl(item, part) : null;
    if (!pending) return;
    let live = true;
    pending.then(
      (u) => live && setUrl(u),
      () => live && setBroken(true),
    );
    return () => {
      live = false;
    };
  }, [item.id, item.file, item.cover, has, part]);

  if (has && !broken) {
    return (
      <span className="mdb-thumb" data-group={group} data-loaded={loaded || undefined}>
        {url && <img src={url} alt={title} draggable={false} decoding="async" onLoad={() => setLoaded(true)} />}
      </span>
    );
  }
  const word = item.state === "making" ? (progress !== null ? "Rendering" : group === "video" ? "Writing the scenes" : "Laying it out") : item.state === "failed" ? "" : broken ? "Preview could not load" : "No preview yet";
  return (
    <span className="mdb-thumb is-blank" data-group={group} data-state={item.state} role="img" aria-label={`${title}: ${word || "not finished"}`}>
      <svg viewBox="0 0 120 80" aria-hidden className="dsg-blank-art">
        {group === "video" ? (
          <>
            <rect x="18" y="14" width="84" height="48" rx="5" className="b-frame" />
            <path d="M54 30v16l13-8-13-8Z" className="b-fill" />
            <rect x="18" y="67" width="84" height="5" rx="2.5" className="b-line" />
            <rect x="18" y="67" width="30" height="5" rx="2.5" className="b-fill" />
          </>
        ) : (
          <>
            <rect x="42" y="6" width="36" height="66" rx="3.5" className="b-frame" />
            <rect x="48" y="14" width="20" height="4" rx="2" className="b-fill" />
            <rect x="48" y="21" width="14" height="3" rx="1.5" className="b-line" />
            <circle cx="66" cy="38" r="6" className="b-fill" />
            <rect x="48" y="60" width="14" height="5" rx="2.5" className="b-fill" />
          </>
        )}
      </svg>
      {word && <span className="dsg-blank-word">{word}</span>}
    </span>
  );
}

/** A video frame with its timeline and a poster, drawn in the UI's own lines. */
function EmptyArt() {
  return (
    <svg className="dsg-empty-art" viewBox="0 0 160 96" aria-hidden>
      <rect x="6" y="14" width="96" height="58" rx="6" className="a-panel" />
      <path d="M47 33v20l17-10-17-10Z" className="a-accent" />
      <rect x="6" y="78" width="96" height="6" rx="3" className="a-line" />
      <rect x="6" y="78" width="38" height="6" rx="3" className="a-fill" />
      <rect x="112" y="8" width="42" height="76" rx="5" className="a-panel" />
      <rect x="118" y="16" width="24" height="5" rx="2.5" className="a-line" />
      <circle cx="140" cy="44" r="9" className="a-fill" />
      <rect x="118" y="70" width="18" height="7" rx="3.5" className="a-accent" />
    </svg>
  );
}
