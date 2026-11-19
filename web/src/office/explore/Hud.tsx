// Heads-up display over the 3D office. Kept to two places so the world stays the picture:
//   - bottom left, the minimap (click or M for the full map);
//   - bottom centre, one dock with everything you do from the world: the tablet (the main way
//     to work), staff, the map, your character, the camera view and the keys (H).
// Plus a short hint at the top when mouse look is lost. Panels opened from the dock (keys, the
// character picker) sit just above it, one at a time.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import "../ui/puffy.css";
import "./hud.css";
import { useAgentStore } from "../agents/agentStore";
import { staffUi } from "../agents/staffUi";
import { AvatarPanel } from "../characters/AvatarPanel";
import { avatarById } from "../characters/catalog";
import { Face } from "../hub/Face";
import { useCharacterState } from "../characters/store";
import { useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { Minimap } from "../map/Minimap";
import { mapUi } from "../map/mapUi";
import { type HudKey, onShortcut, releaseMouse, useHeldKeys, useLook } from "./input";
import { useInterior } from "../interior/interiorStore";
import { useTheme } from "../interior/themeStore";
import { type Mode, modeStore, useAvailability, useFlying, useMode } from "./mode";

type Popover = "keys" | "character" | null;

export function Hud() {
  const mode = useMode();
  const availability = useAvailability();
  const flying = useFlying();
  const theme = useTheme();
  const [popover, setPopover] = useState<Popover>(null);
  const toggle = useCallback((p: Exclude<Popover, null>) => setPopover((was) => (was === p ? null : p)), []);
  const close = useCallback(() => setPopover(null), []);
  useEffect(() => onShortcut("KeyH", () => toggle("keys")), [toggle]);
  useEffect(() => onShortcut("KeyP", () => toggle("character")), [toggle]);
  // The character picker needs the cursor (mouse look would hide it and turn the camera).
  useEffect(() => {
    if (popover === "character") releaseMouse(true);
  }, [popover]);

  if (availability === "failed") return null;
  const ready = availability === "ready";
  return (
    <div className={`hud pf${flying ? " is-flying" : ""}`} data-theme={theme}>
      {ready && <Minimap />}
      {ready && mode === "explore" && !flying && <MouseHint />}
      {popover === "keys" && <KeysPanel mode={mode} onClose={close} />}
      {popover === "character" && <AvatarPanel onClose={close} />}
      <Dock mode={mode} ready={ready} popover={popover} toggle={toggle} />
    </div>
  );
}

// --- Dock ----------------------------------------------------------------------------------------

function Dock({ mode, ready, popover, toggle }: { mode: Mode; ready: boolean; popover: Popover; toggle(p: Exclude<Popover, null>): void }) {
  const { data } = useHub();
  const { connection, agents } = useAgentStore();
  const { user } = useCharacterState();
  const needs = data.approvals.length;
  const avatar = avatarById(user.avatar);
  const blur = (e: React.MouseEvent<HTMLButtonElement>) => e.currentTarget.blur();
  return (
    <nav className="hud-dock" aria-label="Office">
      <button
        type="button"
        className="hud-dock-btn is-primary"
        tabIndex={-1}
        title="Open your tablet (Tab)"
        aria-label={needs ? `Open your tablet, ${needs} waiting for you` : "Open your tablet"}
        onClick={(e) => {
          hubUi.open(needs ? "needs" : undefined);
          blur(e);
        }}
      >
        <TabletIcon />
        <span className="hud-dock-label">Tablet</span>
        {needs > 0 && <span className="hud-badge">{needs}</span>}
        <Key>Tab</Key>
      </button>
      <button
        type="button"
        className="hud-dock-btn"
        tabIndex={-1}
        title="Who works here"
        onClick={(e) => {
          staffUi.open();
          blur(e);
        }}
      >
        <PeopleIcon />
        <span className="hud-dock-label">Staff</span>
        {connection === "connected" && <span className="hud-dock-count">{agents.length}</span>}
      </button>
      <button
        type="button"
        className="hud-dock-btn"
        tabIndex={-1}
        title="Map (M)"
        disabled={!ready}
        onClick={(e) => {
          mapUi.warmUp();
          hubUi.open("map");
          blur(e);
        }}
      >
        <MapIcon />
        <span className="hud-dock-label">Map</span>
        <Key>M</Key>
      </button>
      <button
        type="button"
        className={`hud-dock-btn hud-dock-me${popover === "character" ? " is-open" : ""}`}
        tabIndex={-1}
        title={`Your character: ${avatar.label} (P)`}
        aria-expanded={popover === "character"}
        disabled={!ready}
        onClick={(e) => {
          toggle("character");
          blur(e);
        }}
      >
        <Face avatar={avatar.id} size="xs" />
        <span className="hud-dock-label">You</span>
        <Key>P</Key>
      </button>
      <span className="hud-dock-sep" aria-hidden />
      <ViewToggle mode={mode} disabled={!ready} />
      <button
        type="button"
        className={`hud-dock-btn hud-dock-icon${popover === "keys" ? " is-open" : ""}`}
        tabIndex={-1}
        title="Keyboard shortcuts (H)"
        aria-label="Keyboard shortcuts"
        aria-expanded={popover === "keys"}
        onClick={(e) => {
          toggle("keys");
          blur(e);
        }}
      >
        <KeyboardIcon />
      </button>
    </nav>
  );
}

/** Walk (explore) or look over the whole island (world view). C switches. */
function ViewToggle({ mode, disabled }: { mode: Mode; disabled: boolean }) {
  // Inside the HQ the world view means the Dollhouse. Only a lift ride turns it off.
  const ride = useInterior().ride !== null;
  const pick = (m: Mode) => (e: React.MouseEvent<HTMLButtonElement>) => {
    modeStore.set(m);
    e.currentTarget.blur();
  };
  return (
    <div className="hud-view" role="radiogroup" aria-label="Camera">
      <button type="button" role="radio" aria-checked={mode === "explore"} tabIndex={-1} disabled={disabled} onClick={pick("explore")} title="Walk around (C)">
        <WalkIcon />
      </button>
      <button type="button" role="radio" aria-checked={mode === "world"} tabIndex={-1} disabled={disabled || ride} onClick={pick("world")} title="World view (C)">
        <GlobeIcon />
      </button>
    </div>
  );
}

// --- Keys panel ----------------------------------------------------------------------------------

function KeysPanel({ mode, onClose }: { mode: Mode; onClose(): void }) {
  const keys = useHeldKeys();
  // World view while inside the HQ is the Dollhouse: no panning there.
  const inside = useInterior().active;
  const dollhouse = mode === "world" && inside;
  const held = (k: HudKey) => mode === "explore" && keys.isHeld(k);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <section className="hud-pop hud-keys" aria-label="Keyboard shortcuts">
      <header>
        <h2>{mode === "explore" ? "Walking" : "World view"}</h2>
        <button type="button" className="hud-pop-close" tabIndex={-1} onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      {mode === "explore" ? (
        <dl>
          <Row label="Move">
            <span className="hud-wasd">
              <Key on={held("forward")}>W</Key>
              <Key on={held("left")}>A</Key>
              <Key on={held("back")}>S</Key>
              <Key on={held("right")}>D</Key>
            </span>
          </Row>
          <Row label="Run">
            <Key on={held("run")}>⇧ Shift</Key>
          </Row>
          <Row label="Jump">
            <Key on={held("jump")}>Space</Key>
          </Row>
          <Row label="Look around">
            <span className="hud-keys-text">Mouse</span>
          </Row>
          <Row label="Free the cursor">
            <Key>Esc</Key>
          </Row>
        </dl>
      ) : (
        <dl>
          <Row label="Orbit">
            <span className="hud-keys-text">Drag</span>
          </Row>
          {!dollhouse && (
            <Row label="Pan">
              <span className="hud-keys-text">Right-drag</span>
            </Row>
          )}
          <Row label="Zoom">
            <span className="hud-keys-text">Scroll</span>
          </Row>
        </dl>
      )}
      <h3>Anywhere</h3>
      <dl>
        <Row label="Tablet">
          <Key>Tab</Key>
        </Row>
        <Row label={mode === "explore" ? "World view" : "Walk around"}>
          <Key>C</Key>
        </Row>
        <Row label="Go to who needs you">
          <Key>G</Key>
        </Row>
        <Row label="Map">
          <Key>M</Key>
        </Row>
        <Row label="Character">
          <Key>P</Key>
        </Row>
        <Row label="These keys">
          <Key>H</Key>
        </Row>
      </dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="hud-keys-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// --- Mouse hint ----------------------------------------------------------------------------------

function MouseHint() {
  const look = useLook();
  // Shown for a few seconds each time look is lost, then it gets out of the way.
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (look.looking) return;
    setShown(true);
    const t = window.setTimeout(() => setShown(false), 3500);
    return () => window.clearTimeout(t);
  }, [look.looking, look.armed]);
  if (look.looking || !shown) return null;
  return (
    <div className="hud-hint" aria-live="polite">
      {look.armed ? "Move the mouse over the world to look around" : "Click the world to look around again"}
    </div>
  );
}

// --- Bits ----------------------------------------------------------------------------------------

function Key({ children, on = false }: { children: ReactNode; on?: boolean }) {
  return <kbd className={`hud-key${on ? " is-on" : ""}`}>{children}</kbd>;
}

const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="hud-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

function TabletIcon() {
  return (
    <Icon>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M10 18h4" />
    </Icon>
  );
}
function PeopleIcon() {
  return (
    <Icon>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5" />
      <path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.6.7 2.7 2.3 3 4.7" />
    </Icon>
  );
}
function MapIcon() {
  return (
    <Icon>
      <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z" />
      <path d="M9 4v14M15 6v14" />
    </Icon>
  );
}
function WalkIcon() {
  return (
    <Icon>
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="M10.5 21l2-6 2.5 2.5V21M8 12l2-4.5 3.5 1 2.5 3.5 2.5 1M10 7.5L7 9.5 6 12.5" />
    </Icon>
  );
}
function GlobeIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.6 2.9 2.6 14.1 0 17M12 3.5c-2.6 2.9-2.6 14.1 0 17" />
    </Icon>
  );
}
function KeyboardIcon() {
  return (
    <Icon>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10" />
    </Icon>
  );
}
function CloseIcon() {
  return (
    <Icon>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}
