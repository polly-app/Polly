// Choosing what a space screen shows: Automatic (and what that is now), Nothing, or any space in
// the office, grouped by who keeps it (an agent, a team, a studio), each owner's main space first.
// A search narrows the list. The choice is kept by the backend and every screen follows it.
//
// `ScreenChoice` is the button that says what a screen shows and opens the picker as a sheet over
// the tablet; `PickerPanel` is the picker itself, also shown in place when F is pressed at a
// screen that shows nothing.

import { type ReactNode, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useEscape } from "../hub/escape";
import { spacesOf } from "./byOwner";
import { ago, type Owner } from "./owners";
import {
  automatic,
  type ScreenContext,
  type ScreenPick,
} from "./screens/screenChoice";
import { spacesStore, useSpaces } from "./spacesStore";
import type { SpaceMeta } from "./types";
import { OwnerMark, useOwners } from "./useOwners";

const AUTO = "auto";
const NONE = "none";

type Screen = { key: string; label: string; ctx: ScreenContext };

/** What the screen is set to: AUTO, NONE or a space id. */
function useChoice(screenKey: string): string {
  const { spaces, screens } = useSpaces();
  const chosen = screens[screenKey];
  return chosen === undefined
    ? AUTO
    : chosen === ""
      ? NONE
      : spaces[chosen]
        ? chosen
        : AUTO;
}

/** The button that says what a screen shows; it opens the picker. */
export function ScreenChoice({
  screen,
  compact = false,
}: {
  screen: Screen;
  compact?: boolean;
}) {
  const { spaces } = useSpaces();
  const ownerOf = useOwners();
  const [open, setOpen] = useState(false);
  const value = useChoice(screen.key);
  const auto = automatic(screen.ctx, spaces);
  const shownId = value === AUTO ? auto.spaceId : value === NONE ? null : value;
  const shown = shownId ? spaces[shownId] : undefined;
  const what = shown
    ? `${ownerOf(shown.ownerId).name} · ${shown.title}`
    : "Nothing";
  return (
    <>
      <button
        type="button"
        className="spk-trigger"
        data-compact={compact || undefined}
        tabIndex={-1}
        onClick={() => setOpen(true)}
        title={`Choose what ${screen.label.toLowerCase()} shows`}
      >
        <ScreenIcon />
        <span className="spk-trigger-text">
          {!compact && <small>{screen.label}</small>}
          <b>
            {value === AUTO && <span className="spk-auto-word">Auto</span>}
            {what}
          </b>
        </span>
        <Chevron />
      </button>
      {open && <PickerSheet screen={screen} onClose={() => setOpen(false)} />}
    </>
  );
}

function PickerSheet({ screen, onClose }: { screen: Screen; onClose(): void }) {
  useEscape(onClose);
  const host = document.querySelector(".hub-root .hub-screen") ?? document.body;
  return createPortal(
    <div
      className="spk-veil"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="spk-sheet"
        role="dialog"
        aria-label={`What ${screen.label.toLowerCase()} shows`}
      >
        <PickerPanel screen={screen} onPicked={onClose} onClose={onClose} />
      </div>
    </div>,
    host,
  );
}

/** The picker: Automatic, Nothing, then everyone's spaces. `onPicked` runs once a choice is kept.
 *  `bare`: no heading of its own (the space page's header already says which screen). */
export function PickerPanel({
  screen,
  onPicked,
  onClose,
  bare = false,
}: {
  screen: Screen;
  onPicked?(spaceId: string | null): void;
  onClose?(): void;
  bare?: boolean;
}) {
  const { spaces } = useSpaces();
  const ownerOf = useOwners();
  const value = useChoice(screen.key);
  const auto: ScreenPick = automatic(screen.ctx, spaces);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  // Owners with spaces: teams and studios first, then people; each by their latest change.
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const owners = new Map<string, SpaceMeta[]>();
    for (const s of Object.values(spaces)) {
      if (!owners.has(s.ownerId))
        owners.set(s.ownerId, spacesOf(spaces, s.ownerId));
    }
    return [...owners]
      .map(([id, list]) => {
        const owner = ownerOf(id);
        const hit =
          !q || owner.name.toLowerCase().includes(q)
            ? list
            : list.filter(
                (s) =>
                  s.title.toLowerCase().includes(q) ||
                  s.summary.toLowerCase().includes(q),
              );
        return {
          owner,
          list: hit,
          several: list.length > 1,
          latest: Math.max(...list.map((s) => s.updatedAt)),
        };
      })
      .filter((g) => g.list.length > 0)
      .sort(
        (a, b) =>
          Number(a.owner.kind === "agent") - Number(b.owner.kind === "agent") ||
          b.latest - a.latest,
      );
  }, [spaces, ownerOf, query]);
  const total = Object.keys(spaces).length;

  const choose = (v: string) => {
    if (busy) return;
    setBusy(v);
    setProblem("");
    spacesStore
      .choose(screen.key, v === AUTO ? null : v === NONE ? "" : v)
      .then(
        () => {
          setBusy("");
          onPicked?.(v === AUTO || v === NONE ? null : v);
        },
        (err) => {
          setBusy("");
          setProblem(
            err instanceof Error ? err.message : "Could not change it.",
          );
        },
      );
  };
  const autoSpace = auto.spaceId ? spaces[auto.spaceId] : undefined;

  return (
    <div className="spk" data-bare={bare || undefined}>
      {!bare && (
        <header className="spk-head">
          <span className="spk-head-icon">
            <ScreenIcon size={20} />
          </span>
          <div>
            <h3>What should {screen.label.toLowerCase()} show?</h3>
            <p>
              It shows from across the floor, and runs live when you walk up to
              it.
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              className="spk-x"
              tabIndex={-1}
              onClick={onClose}
              aria-label="Close"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}
        </header>
      )}

      <div className="spk-modes">
        <Mode
          on={value === AUTO}
          busy={busy === AUTO}
          onPick={() => choose(AUTO)}
          title="Automatic"
          icon={<AutoIcon />}
        >
          {autoSpace ? (
            <>
              Now: <b>{autoSpace.title}</b> · {ownerOf(autoSpace.ownerId).name}
            </>
          ) : (
            "The floor's team or the people at the desks beside it. Nothing yet."
          )}
        </Mode>
        <Mode
          on={value === NONE}
          busy={busy === NONE}
          onPick={() => choose(NONE)}
          title="Nothing"
          icon={<NoneIcon />}
        >
          The screen stays empty until you choose.
        </Mode>
      </div>

      {problem && <p className="spk-problem">{problem}</p>}

      {total === 0 ? (
        <div className="spk-none">
          <b>No spaces in the office yet</b>
          <span>
            Ask any agent or team in their chat for a live page: a dashboard, a
            tracker, a plan. It can show here once it is made.
          </span>
        </div>
      ) : (
        <>
          {total > 6 && (
            <label className="spk-search">
              <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden>
                <circle
                  cx="9"
                  cy="9"
                  r="5.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
                <path
                  d="M13.2 13.2 17 17"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
                placeholder="Find a space or who keeps it"
                aria-label="Find a space"
                tabIndex={-1}
              />
            </label>
          )}
          <div className="spk-groups">
            {groups.length === 0 && (
              <p className="spk-quiet">Nothing matches “{query.trim()}”.</p>
            )}
            {groups.map(({ owner, list, several }) => (
              <section
                key={owner.id}
                className="spk-group"
                aria-label={owner.label}
              >
                <h4 className="spk-owner">
                  <OwnerMark owner={owner} size="xs" />
                  {owner.name}
                  {owner.word && (
                    <span className="spk-owner-word">{owner.word}</span>
                  )}
                  <span className="spk-count">
                    {list.length === 1 ? "1 space" : `${list.length} spaces`}
                  </span>
                </h4>
                <div className="spk-tiles">
                  {list.map((s) => (
                    <Tile
                      key={s.id}
                      space={s}
                      owner={owner}
                      on={value === s.id}
                      busy={busy === s.id}
                      onPick={() => choose(s.id)}
                      main={several && s.main}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Mode({
  on,
  busy,
  onPick,
  title,
  icon,
  children,
}: {
  on: boolean;
  busy: boolean;
  onPick(): void;
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="spk-mode"
      aria-pressed={on}
      tabIndex={-1}
      onClick={onPick}
      disabled={busy}
    >
      <span className="spk-mode-icon">{icon}</span>
      <span className="spk-mode-text">
        <b>{title}</b>
        <span>{children}</span>
      </span>
      <Tick on={on} />
    </button>
  );
}

function Tile({
  space: s,
  owner,
  on,
  busy,
  onPick,
  main,
}: {
  space: SpaceMeta;
  owner: Owner;
  on: boolean;
  busy: boolean;
  onPick(): void;
  main: boolean;
}) {
  return (
    <button
      type="button"
      className="spk-tile"
      aria-pressed={on}
      tabIndex={-1}
      onClick={onPick}
      disabled={busy}
      title={`Show ${s.title} (${owner.name})`}
    >
      <span className="spk-tile-top">
        <span className="spk-tile-title">{s.title}</span>
        <Tick on={on} />
      </span>
      {s.summary && <span className="spk-tile-summary">{s.summary}</span>}
      {s.highlights.length > 0 && (
        <span className="spk-tile-stats">
          {s.highlights.slice(0, 2).map((h) => (
            <span key={h.label}>
              <b>{h.value}</b> {h.label}
            </span>
          ))}
        </span>
      )}
      <span className="spk-tile-foot">
        {main && <span className="spk-main">Main</span>}
        Updated {ago(s.updatedAt)}
      </span>
    </button>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span className="spk-tick" data-on={on || undefined} aria-hidden>
      {on && (
        <svg viewBox="0 0 16 16" width="11" height="11">
          <path
            d="M3.5 8.5l3 3 6-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}

export function ScreenIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden
    >
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16.5V20" />
    </svg>
  );
}
function AutoIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" />
    </svg>
  );
}
function NoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden
    >
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M5 6.5l14 8" />
    </svg>
  );
}
function Chevron() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
      <path
        d="M4.5 6.5 8 10l3.5-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
