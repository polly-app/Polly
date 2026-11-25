// A space, full size over the tablet: who keeps it, its title, version and when it changed, the
// live page, and a line to ask its keeper for a change (an agent itself, a team's Lead, a
// department's first resident), sent to their chat. An owner may keep several spaces: tabs under
// the header switch between them (the main one, which screens show automatically, first), "New
// space" asks the keeper for another, and the menu renames, makes main or deletes the open one.
// An owner with no space yet shows ideas to ask for. Opened from a space screen it also says what
// the screen shows and opens the picker; from a screen that shows nothing it opens as the picker.
// Esc closes the innermost thing first.

import { teamsApi } from "../teams/connect";
import { teamsUi } from "../teams/teamsUi";
import { type FormEvent, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useEscape } from "../hub/escape";
import { hubStore, useHub } from "../hub/hubStore";
import { hubUi, useHubUi } from "../hub/hubUi";
import { mainSpace, SPACES_PER_OWNER, spacesOf } from "./byOwner";
import { ago, type Owner } from "./owners";
import { PickerPanel, ScreenChoice, ScreenIcon } from "./SpacePicker";
import { useScreens } from "./screens/useScreens";
import { SpaceFrame } from "./SpaceFrame";
import { spacesStore, useSpaceDoc, useSpaces } from "./spacesStore";
import type { SpaceMeta } from "./types";
import { type ScreenRef, spaceUi, useSpaceUi } from "./spaceUi";
import { OwnerMark, useOwners } from "./useOwners";
import "./spaces.css";

export function SpacePageLayer() {
  const hub = useHubUi();
  const ui = useSpaceUi();
  const active = hub.open && (!!ui.spaceId || !!ui.ownerId || !!ui.screen);
  const host = useHubScreen(active);
  // Closing the tablet closes the page with it.
  useEffect(() => {
    if (!hub.open) spaceUi.close();
  }, [hub.open]);
  if (!active || !host) return null;
  return createPortal(<SpacePage key={`${ui.spaceId ?? ""}|${ui.ownerId ?? ""}|${ui.screen?.key ?? ""}`} spaceId={ui.spaceId} ownerId={ui.ownerId} screen={ui.screen} />, host);
}

/** The tablet's screen element, found after it is in the page. Opening the tablet and a space at
 *  once (F at a wall screen) mounts both in one commit, so it is looked up after the commit, again
 *  each frame until the screen is there, and again when the screen changes (the talk layout). */
function useHubScreen(active: boolean): Element | null {
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      setHost(null);
      return;
    }
    let frame = 0;
    const find = () => {
      const el = document.querySelector(".hub-root .hub-screen");
      if (el) setHost(el);
      else frame = requestAnimationFrame(find);
    };
    find();
    return () => cancelAnimationFrame(frame);
  });
  return active && host?.isConnected ? host : null;
}

/** What to ask for, from the uses people make of such pages: a kind, and the request. */
const IDEAS_AGENT: [string, string][] = [
  ["Tracker", "Keep a tracker of my open tasks, with owners and due dates"],
  ["Report", "Make me a weekly report of what you did and what is next"],
  ["Dashboard", "Build a dashboard of the numbers you watch for me"],
  ["Deadlines", "Count down to my deadlines and flag anything due this week"],
  ["Watch", "Watch what changes on the pages I care about, and show it"],
  ["Brief", "Each morning, a page of what matters today"],
];
const IDEAS_GROUP: [string, string][] = [
  ["Tracker", "Make a tracker of the team's tasks and who owns each"],
  ["Status", "Keep a status page for this week: done, doing, blocked"],
  ["Dashboard", "Build a dashboard of what we ship and how it does"],
  ["Deadlines", "Count down to our launch and every deadline before it"],
  ["Decisions", "Keep a log of what we decided and why"],
  ["Board", "Show who is busy, blocked or done today"],
];

function SpacePage({ spaceId: named, ownerId, screen }: { spaceId: string | null; ownerId: string | null; screen: ScreenRef | null }) {
  const { spaces, status } = useSpaces();
  const ownerOf = useOwners();
  const rows = useScreens();
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // "new": the ask line asks for another space rather than a change to this one.
  const [asking, setAsking] = useState<"change" | "new">("change");
  useEscape(() => {
    if (confirm) setConfirm(false);
    else if (menu) setMenu(false);
    else if (renaming) setRenaming(false);
    else if (asking === "new") setAsking("change");
    else spaceUi.close();
  });
  // The space named, else (opened for an owner, or the one named is gone) the owner's main one,
  // which may be made while the page is open.
  const spaceId = (named && spaces[named] ? named : null) ?? mainSpace(spaces, ownerId)?.id ?? named;
  const meta = spaceId ? spaces[spaceId] : undefined;
  const doc = useSpaceDoc(meta ? spaceId : null);
  const keeper = meta?.ownerId ?? ownerId;
  const owner = keeper ? ownerOf(keeper) : null;
  const mine = keeper ? spacesOf(spaces, keeper) : [];
  const shownOn = spaceId ? rows.filter((r) => r.pick.spaceId === spaceId).map((r) => (r.place === "Polly HQ" ? r.label : `${r.place}, ${r.label.toLowerCase()}`)) : [];

  const title = meta?.title ?? (owner ? owner.label : `What should ${screen?.label.toLowerCase() ?? "this screen"} show?`);
  const line = meta && owner ? [owner.name, `Version ${meta.version}`, `Updated ${ago(meta.updatedAt)}`, shownOn.length ? `On ${shownOn.join(", ")}` : ""].filter(Boolean).join(" · ") : owner ? "No space yet" : "It shows from across the floor, and runs live when you walk up to it.";
  const picking = !spaceId && !!screen;

  return (
    <div className="sp-wrap">
      <div className="sp" role="dialog" aria-label={title}>
        <header className="sp-head">
          <button type="button" className="sp-icon-btn" tabIndex={-1} onClick={() => spaceUi.close()} aria-label="Back">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
              <path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {owner ? <OwnerMark owner={owner} size="md" /> : <ScreenGlyph />}
          <div className="sp-who">
            {renaming && meta ? (
              <Rename meta={meta} onDone={() => setRenaming(false)} />
            ) : (
              <h2>
                {title}
                {meta?.main && mine.length > 1 && (
                  <span className="sp-main-tag" title="The space that shows on screens automatically">
                    Main
                  </span>
                )}
              </h2>
            )}
            <p>{line}</p>
          </div>
          <div className="sp-tools">
            {screen && !picking && <ScreenChoice screen={screen} />}
            {meta && (
              <span className="sp-menu-wrap">
                <button type="button" className="sp-icon-btn" data-on={menu || undefined} tabIndex={-1} onClick={() => setMenu(!menu)} aria-label="More" aria-expanded={menu}>
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
                    <circle cx="6" cy="12" r="1.6" fill="currentColor" />
                    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
                    <circle cx="18" cy="12" r="1.6" fill="currentColor" />
                  </svg>
                </button>
                {menu && (
                  <div className="sp-menu" role="menu" onMouseLeave={() => setMenu(false)}>
                    <button type="button" role="menuitem" tabIndex={-1} onClick={() => (setMenu(false), setRenaming(true))}>
                      Rename
                    </button>
                    {!meta.main && (
                      <button type="button" role="menuitem" tabIndex={-1} onClick={() => (setMenu(false), void spacesStore.makeMain(meta.id))} title="The main space is the one screens show automatically">
                        Make it the main space
                      </button>
                    )}
                    {owner?.askId && (
                      <button type="button" role="menuitem" tabIndex={-1} onClick={() => (setMenu(false), setAsking("new"))}>
                        Ask for a new space
                      </button>
                    )}
                    <hr />
                    <button type="button" role="menuitem" data-danger="" tabIndex={-1} onClick={() => (setMenu(false), setConfirm(true))}>
                      Delete space…
                    </button>
                  </div>
                )}
              </span>
            )}
            <button type="button" className="hub-close" tabIndex={-1} onClick={() => spaceUi.close()} aria-label="Close the space">
              Close <kbd className="hub-kbd">Esc</kbd>
            </button>
          </div>
        </header>
        {owner && mine.length > 0 && !picking && (
          <nav className="sp-tabs" aria-label={`${owner.name}'s spaces`}>
            {mine.map((s) => (
              <button key={s.id} type="button" className="sp-tab-btn" aria-current={s.id === spaceId || undefined} tabIndex={-1} onClick={() => (setAsking("change"), spaceUi.openSpace(s.id, screen))} title={s.summary || s.title}>
                <span>{s.title}</span>
                {s.main && <i className="sp-tab-main" aria-label="Main" />}
              </button>
            ))}
            {owner.askId && mine.length < SPACES_PER_OWNER && (
              <button type="button" className="sp-tab-new" data-on={asking === "new" || undefined} tabIndex={-1} onClick={() => setAsking(asking === "new" ? "change" : "new")}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                New space
              </button>
            )}
          </nav>
        )}
        <div className="sp-body">
          {picking && screen ? (
            <div className="sp-pick-inline">
              <PickerPanel bare screen={screen} onPicked={(id) => (id ? spaceUi.openSpace(id, screen) : spaceUi.close())} />
            </div>
          ) : meta && doc && spaceId ? (
            <SpaceFrame className="sp-frame" spaceId={spaceId} doc={doc} title={meta.title} />
          ) : meta || status === "loading" || status === "idle" ? (
            <p className="sp-quiet">Opening…</p>
          ) : owner ? (
            <Empty owner={owner} />
          ) : null}
          {confirm && meta && owner && <ConfirmDelete meta={meta} owner={owner} onClose={() => setConfirm(false)} />}
        </div>
        {owner && meta && <Ask key={`${meta.id}:${asking}`} owner={owner} space={meta} asking={asking} onCancelNew={() => setAsking("change")} />}
      </div>
    </div>
  );
}

function ScreenGlyph() {
  return (
    <span className="sp-tile" data-size="md" data-kind="screen" aria-hidden>
      <ScreenIcon size={20} />
    </span>
  );
}

/** The title, edited in place: Enter keeps it, Esc leaves it. */
function Rename({ meta, onDone }: { meta: SpaceMeta; onDone(): void }) {
  const [title, setTitle] = useState(meta.title);
  const [problem, setProblem] = useState("");
  const keep = () => {
    const t = title.trim();
    if (!t || t === meta.title) return onDone();
    spacesStore.rename(meta.id, t).then(onDone, (err) => setProblem(err instanceof Error ? err.message : "Could not rename it."));
  };
  return (
    <form
      className="sp-rename"
      onSubmit={(e) => {
        e.preventDefault();
        keep();
      }}
    >
      <input autoFocus value={title} maxLength={80} onChange={(e) => setTitle(e.currentTarget.value)} onBlur={keep} aria-label="Space name" tabIndex={-1} />
      {problem && <span className="sp-problem">{problem}</span>}
    </form>
  );
}

function ConfirmDelete({ meta, owner, onClose }: { meta: SpaceMeta; owner: Owner; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  return (
    <div className="sp-confirm-veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sp-confirm" role="alertdialog" aria-label={`Delete ${meta.title}?`}>
        <h3>Delete “{meta.title}”?</h3>
        <p>
          The page, what you saved in it and its past versions go. Screens showing it go back to Automatic.{meta.main ? ` ${owner.name}'s newest other space becomes the main one.` : ""} This cannot be undone.
        </p>
        {problem && <p className="sp-problem">{problem}</p>}
        <div className="sp-confirm-row">
          <button type="button" className="sp-btn" tabIndex={-1} onClick={onClose}>
            Keep it
          </button>
          <button
            type="button"
            className="sp-btn"
            data-danger=""
            tabIndex={-1}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              spacesStore.remove(meta.id).then(
                () => {
                  onClose();
                  const next = mainSpace(spacesStore.get().spaces, meta.ownerId);
                  if (next) spaceUi.openSpace(next.id, spaceUi.get().screen);
                  else spaceUi.open(meta.ownerId, spaceUi.get().screen);
                },
                (err) => {
                  setBusy(false);
                  setProblem(err instanceof Error ? err.message : "Could not delete it.");
                },
              );
            }}
          >
            {busy ? "Deleting…" : "Delete space"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Asks a space's keeper: an agent in its own chat, a team in the team's chat (its Lead routes it). */
function askKeeper(owner: Owner, text: string): Promise<unknown> {
  const api = teamsApi();
  if (owner.kind === "team" && api) return api.post(owner.id, text);
  return hubStore.send(owner.askId!, text);
}

/** An owner with no space yet: what a space is, and requests to send its keeper. */
function Empty({ owner }: { owner: Owner }) {
  const group = owner.kind === "team" || owner.kind === "department";
  const [sent, setSent] = useState("");
  const ideas = group ? IDEAS_GROUP : IDEAS_AGENT;
  return (
    <div className="sp-empty">
      <OwnerMark owner={owner} size="xl" />
      <h3>{group ? `${owner.name} has no shared space yet` : `${owner.name} has no space yet`}</h3>
      <p>
        A space is a live page {group ? "the team keeps" : `${owner.name} keeps`} for you: a tracker, a dashboard, a countdown, a brief. It stays up to date, can show on the office's screens, and gets better each time you ask. Keep as many as you need, one for each purpose.
      </p>
      {owner.askId ? (
        <div className="sp-ideas">
          {ideas.map(([kind, idea]) => (
            <button
              key={idea}
              type="button"
              className="sp-idea"
              tabIndex={-1}
              disabled={!!sent}
              data-sent={sent === idea || undefined}
              onClick={() => {
                setSent(idea);
                void askKeeper(owner, idea);
              }}
            >
              <small className="sp-idea-kind">{kind}</small>
              <span>{idea}</span>
              <small>{sent === idea ? "Sent" : `Ask ${owner.askName}`}</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="sp-quiet">Ask {owner.askName || "its keeper"} for one in their chat.</p>
      )}
      {sent && <p className="sp-sent">Sent to {owner.kind === "team" ? `the ${owner.name} chat` : owner.askName}. The space shows here as soon as it is made.</p>}
    </div>
  );
}

/** The line at the foot: ask the keeper to change this space, or for a new one. */
function Ask({ owner, space, asking, onCancelNew }: { owner: Owner; space: SpaceMeta; asking: "change" | "new"; onCancelNew(): void }) {
  const { data } = useHub();
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const asked = owner.askId ? data.agents.find((a) => a.id === owner.askId) : undefined;
  if (!asked) return null;
  const fresh = asking === "new";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setProblem("");
    const whose = owner.kind === "agent" ? "your" : owner.kind === "team" ? "our team" : `${owner.name}'s`;
    const prefix = fresh ? `Make a new space (keep the others as they are): ` : `About ${whose} space “${space.title}”: `;
    askKeeper(owner, prefix + t).then(
      () => {
        setText("");
        setSent(true);
      },
      (err) => setProblem(err instanceof Error ? err.message : "It did not send."),
    );
  };
  const label = fresh ? `Describe the new space for ${asked.name} to make` : `Ask ${asked.name} to change ${space.title}`;
  return (
    <form className="sp-ask" data-new={fresh || undefined} onSubmit={submit}>
      {fresh && (
        <span className="sp-ask-mode">
          New space
          <button type="button" tabIndex={-1} onClick={onCancelNew} aria-label="Ask about this space instead">
            <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </span>
      )}
      <input
        autoFocus={fresh}
        value={text}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setSent(false);
        }}
        placeholder={fresh ? "A page that tracks… / a dashboard of… / a countdown to…" : label}
        aria-label={label}
        tabIndex={-1}
        // No system writing suggestions (WebKit's `writingsuggestions`), as in the chat's composer.
        {...{ writingsuggestions: "false" }}
      />
      <button type="submit" className="sp-send" tabIndex={-1} disabled={!text.trim()} aria-label="Send">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <span className="sp-ask-note" role="status">
        {problem ||
          (sent ? (
            <>
              Sent to {owner.kind === "team" ? `the ${owner.name} chat` : asked.name}. {fresh ? "The new space shows in the tabs above once it is made." : "This page changes here when they update it."}{" "}
              <button type="button" className="sp-link" tabIndex={-1} onClick={() => (spaceUi.close(), owner.kind === "team" ? teamsUi.open(owner.id) : hubUi.openChat(asked.id, asked.role === "chief"))}>
                Open the chat
              </button>
            </>
          ) : (
            ""
          ))}
      </span>
    </form>
  );
}

/** A space as a card: who keeps it, its title, summary, three highlights and when it changed. */
export function SpaceCard({ id, owner, onOpen, action = "Open" }: { id: string; owner: Owner; onOpen(): void; action?: string }) {
  const { spaces } = useSpaces();
  const s = spaces[id];
  if (!s) return null;
  return (
    <button type="button" className="sp-card" tabIndex={-1} onClick={onOpen} aria-label={`${s.title}, ${owner.label}. ${action}`}>
      <span className="sp-card-who">
        <OwnerMark owner={owner} size="sm" />
        <span className="sp-card-owner">{owner.name}</span>
        {owner.word && <span className="sp-card-word">{owner.word}</span>}
      </span>
      <span className="sp-card-title">{s.title}</span>
      {s.summary && <span className="sp-card-summary">{s.summary}</span>}
      {s.highlights.length > 0 && (
        <span className="sp-card-stats">
          {s.highlights.slice(0, 3).map((h) => (
            <span key={h.label} className="sp-card-stat">
              <b>{h.value}</b>
              <small>{h.label}</small>
            </span>
          ))}
        </span>
      )}
      <span className="sp-card-foot">
        <span>Updated {ago(s.updatedAt)}</span>
        <span className="sp-card-action">{action}</span>
      </span>
    </button>
  );
}
