// A space, full size over the tablet: who keeps it, its title, version and when it changed, the
// live page, and a line to ask its keeper for a change (an agent itself, a team's Lead, a
// department's first resident), sent to their chat. A space not made yet shows three ideas to ask
// for. Opened from a space screen it also offers "Show on this screen"; from a screen that shows
// nothing it opens as the choice of what to show. Esc closes it first.

import { type FormEvent, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useEscape } from "../hub/escape";
import { hubStore, useHub } from "../hub/hubStore";
import { hubUi, useHubUi } from "../hub/hubUi";
import { ago, type Owner } from "./owners";
import { ScreenChoice } from "./ScreenChoice";
import { automatic } from "./screens/screenChoice";
import { useScreens } from "./screens/useScreens";
import { SpaceFrame } from "./SpaceFrame";
import { spacesStore, useSpaceDoc, useSpaces } from "./spacesStore";
import { type ScreenRef, spaceUi, useSpaceUi } from "./spaceUi";
import { OwnerMark, useOwners } from "./useOwners";
import "./spaces.css";

export function SpacePageLayer() {
  const hub = useHubUi();
  const ui = useSpaceUi();
  const active = hub.open && (!!ui.spaceId || !!ui.screen);
  const host = useHubScreen(active);
  // Closing the tablet closes the page with it.
  useEffect(() => {
    if (!hub.open) spaceUi.close();
  }, [hub.open]);
  if (!active || !host) return null;
  return createPortal(<SpacePage key={`${ui.spaceId ?? ""}|${ui.screen?.key ?? ""}`} spaceId={ui.spaceId} screen={ui.screen} />, host);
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

const IDEAS_AGENT = ["Make me a weekly report of what you did", "Keep a tracker of my open tasks", "Build a dashboard of the numbers you watch"];
const IDEAS_GROUP = ["Make our shared space a tracker of the team's tasks and who owns them", "Make our shared space a status page for this week", "Make our shared space a dashboard of what we ship"];

function SpacePage({ spaceId, screen }: { spaceId: string | null; screen: ScreenRef | null }) {
  useEscape(() => spaceUi.close());
  const { spaces, status } = useSpaces();
  const ownerOf = useOwners();
  const rows = useScreens();
  const meta = spaceId ? spaces[spaceId] : undefined;
  const doc = useSpaceDoc(meta ? spaceId : null);
  const owner = spaceId ? ownerOf(spaceId) : null;
  const auto = screen ? automatic(screen.ctx, spaces) : null;
  const shownOn = spaceId ? rows.filter((r) => r.pick.spaceId === spaceId).map((r) => (r.place === "Polly HQ" ? r.label : `${r.place}, ${r.label.toLowerCase()}`)) : [];

  const title = meta?.title ?? (owner ? owner.label : `What ${screen?.label ?? "this screen"} shows`);
  const line = meta && owner ? [owner.label, `Version ${meta.version}`, `Updated ${ago(meta.updatedAt)}`, shownOn.length ? `On ${shownOn.join(", ")}` : ""].filter(Boolean).join(" · ") : owner ? "No space yet" : "Pick a space for it";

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
            <h2>{title}</h2>
            <p>{line}</p>
          </div>
          <div className="sp-tools">
            {screen && auto && (
              <label className="sp-on-screen">
                <span>Show on {screen.label.toLowerCase()}</span>
                <ScreenChoice screenKey={screen.key} auto={auto} label={screen.label} />
              </label>
            )}
            <button type="button" className="hub-close" tabIndex={-1} onClick={() => spaceUi.close()} aria-label="Close the space">
              Close <kbd className="hub-kbd">Esc</kbd>
            </button>
          </div>
        </header>
        <div className="sp-body">
          {!spaceId && screen ? (
            <Picker screen={screen} />
          ) : meta && doc && spaceId ? (
            <SpaceFrame className="sp-frame" spaceId={spaceId} doc={doc} title={meta.title} />
          ) : meta || status === "loading" || status === "idle" ? (
            <p className="sp-quiet">Opening…</p>
          ) : owner ? (
            <Empty owner={owner} />
          ) : null}
        </div>
        {owner && <Ask owner={owner} made={!!meta} />}
      </div>
    </div>
  );
}

function ScreenGlyph() {
  return (
    <span className="sp-tile" data-size="md" data-kind="screen" aria-hidden>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <rect x="3" y="4.5" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16.5V20" />
      </svg>
    </span>
  );
}

/** The ideas a space not made yet offers; each one asks its keeper. */
function Empty({ owner }: { owner: Owner }) {
  const group = owner.kind === "team" || owner.kind === "department";
  const [sent, setSent] = useState("");
  const ideas = group ? IDEAS_GROUP : IDEAS_AGENT;
  return (
    <div className="sp-empty">
      <OwnerMark owner={owner} size="xl" />
      <h3>{group ? `${owner.name} has no shared space yet` : `${owner.name} has no space yet`}</h3>
      <p>A space is a page {group ? "the team keeps" : `${owner.name} keeps`} for you: a weekly report, a tracker, a dashboard or a calculator. It stays up to date, and gets better each time you ask for a change.</p>
      {owner.askId ? (
        <div className="sp-ideas">
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              className="sp-idea"
              tabIndex={-1}
              disabled={!!sent}
              onClick={() => {
                setSent(idea);
                void hubStore.send(owner.askId!, idea);
              }}
            >
              <span>{idea}</span>
              <small>Ask {owner.askName}</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="sp-quiet">Ask {owner.askName || "its keeper"} for one in their chat.</p>
      )}
      {sent && <p className="sp-sent">Sent to {owner.askName}. The space shows here as soon as it is made.</p>}
    </div>
  );
}

/** The line at the foot: ask the keeper for a change. */
function Ask({ owner, made }: { owner: Owner; made: boolean }) {
  const { data } = useHub();
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const asked = owner.askId ? data.agents.find((a) => a.id === owner.askId) : undefined;
  if (!asked || !made) return null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setProblem("");
    const prefix = owner.kind === "agent" ? "About your space: " : `About ${owner.name}'s shared space: `;
    hubStore.send(asked.id, prefix + t).then(
      () => {
        setText("");
        setSent(true);
      },
      (err) => setProblem(err instanceof Error ? err.message : "It did not send."),
    );
  };
  return (
    <form className="sp-ask" onSubmit={submit}>
      <input
        value={text}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setSent(false);
        }}
        placeholder={`Ask ${asked.name} to change this space`}
        aria-label={`Ask ${asked.name} to change this space`}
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
              Sent to {asked.name}. This page changes here when they update it.{" "}
              <button type="button" className="sp-link" tabIndex={-1} onClick={() => (spaceUi.close(), hubUi.openChat(asked.id, asked.role === "chief"))}>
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

/** A screen showing nothing yet: pick what it shows. */
function Picker({ screen }: { screen: ScreenRef }) {
  const { spaces } = useSpaces();
  const ownerOf = useOwners();
  const [problem, setProblem] = useState("");
  const list = useMemo(() => Object.values(spaces).sort((a, b) => (a.kind === b.kind ? b.updatedAt - a.updatedAt : a.kind === "group" ? -1 : 1)), [spaces]);
  const pick = (id: string) => {
    setProblem("");
    spacesStore.choose(screen.key, id).then(
      () => spaceUi.open(id, screen),
      (err) => setProblem(err instanceof Error ? err.message : "Could not change it."),
    );
  };
  return (
    <div className="sp-picker">
      <h3>Choose a space for {screen.label.toLowerCase()}</h3>
      <p className="sp-quiet">It shows on the screen from afar, and live when you walk up to it.</p>
      {problem && <p className="sp-problem">{problem}</p>}
      {list.length === 0 ? (
        <p className="sp-quiet">No one has made a space yet. Ask anyone in the office for one in their chat.</p>
      ) : (
        <div className="sp-cards">
          {list.map((s) => (
            <SpaceCard key={s.id} id={s.id} owner={ownerOf(s.id)} onOpen={() => pick(s.id)} action="Show here" />
          ))}
        </div>
      )}
    </div>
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
