// Heads-up display over the 3D office: the camera mode switch, a controls card whose keys light up
// as you press them, and a hint for capturing the mouse.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import "./hud.css";
import { AvatarPanel } from "../characters/AvatarPanel";
import { avatarById, thumbUrl } from "../characters/catalog";
import { useCharacterState } from "../characters/store";
import { type HudKey, onShortcut, releaseMouse, useHeldKeys, useLook } from "./input";
import { useInterior } from "../interior/interiorStore";
import { type Mode, modeStore, useAvailability, useFlying, useMode } from "./mode";

const PREF_KEY = "polly.hud.controls";
type Pref = "open" | "closed" | null;

function readPref(): Pref {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v === "open" || v === "closed" ? v : null;
  } catch {
    return null;
  }
}
function writePref(v: "open" | "closed") {
  try {
    localStorage.setItem(PREF_KEY, v);
  } catch {
    // Not persisted; the in-memory state still applies.
  }
}

export function Hud() {
  const mode = useMode();
  const availability = useAvailability();
  const flying = useFlying();
  if (availability === "failed") return null;
  return (
    <div className={`hud${flying ? " is-flying" : ""}`}>
      {availability === "ready" && <ControlsCard mode={mode} />}
      {availability === "ready" && mode === "explore" && !flying && <MouseHint />}
      {availability === "ready" && <CharacterPicker />}
      <ModeSwitch mode={mode} disabled={availability !== "ready"} />
    </div>
  );
}

// --- Mode switch ---------------------------------------------------------------------------------

function ModeSwitch({ mode, disabled }: { mode: Mode; disabled: boolean }) {
  // Inside the HQ the World option means the Dollhouse. Only a lift ride turns it off.
  const ride = useInterior().ride !== null;
  const pick = (m: Mode) => (e: React.MouseEvent<HTMLButtonElement>) => {
    modeStore.set(m);
    e.currentTarget.blur();
  };
  return (
    <div className="hud-switch" role="radiogroup" aria-label="Camera">
      <div className="hud-switch-track" data-mode={mode}>
        <span className="hud-switch-thumb" aria-hidden />
        <button
          type="button"
          role="radio"
          aria-checked={mode === "explore"}
          tabIndex={-1}
          disabled={disabled}
          onClick={pick("explore")}
        >
          <WalkIcon /> Explore
        </button>
        <button type="button" role="radio" aria-checked={mode === "world"} tabIndex={-1} disabled={ride} onClick={pick("world")}>
          <GlobeIcon /> World
        </button>
      </div>
      <span className="hud-switch-key">
        <Key>C</Key> to switch
      </span>
    </div>
  );
}

// --- Character picker ----------------------------------------------------------------------------

function CharacterPicker() {
  const { user } = useCharacterState();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((was) => !was), []);
  useEffect(() => onShortcut("KeyP", toggle), [toggle]);
  // Open: give the cursor back so it can pick (mouse look would hide it and turn the camera).
  useEffect(() => {
    if (open) releaseMouse(true);
  }, [open]);
  const avatar = avatarById(user.avatar);
  return (
    <>
      {open && <AvatarPanel onClose={close} />}
      <button
        type="button"
        className={`hud-character${open ? " is-open" : ""}`}
        tabIndex={-1}
        aria-expanded={open}
        onClick={(e) => {
          toggle();
          e.currentTarget.blur();
        }}
        title={`Playing as: ${avatar.label}`}
      >
        <img src={thumbUrl(avatar.id)} alt="" />
        Character <Key>P</Key>
      </button>
    </>
  );
}

// --- Controls card -------------------------------------------------------------------------------

function ControlsCard({ mode }: { mode: Mode }) {
  const keys = useHeldKeys();
  // World view while inside the HQ is the Dollhouse: no panning there.
  const insideHq = useInterior().active;
  const dollhouse = mode === "world" && insideHq;
  const [pref, setPref] = useState<Pref>(readPref);
  const [autoClosed, setAutoClosed] = useState(false);
  const timer = useRef<number | null>(null);
  const open = pref ? pref === "open" : !autoClosed;

  const toggle = () => {
    const next = open ? "closed" : "open";
    writePref(next);
    setPref(next);
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => onShortcut("KeyH", () => toggleRef.current()), []);

  // First time round, tuck the card away a little while after the player starts moving.
  const moving = keys.isHeld("forward") || keys.isHeld("back") || keys.isHeld("left") || keys.isHeld("right");
  useEffect(() => {
    if (pref || autoClosed || !moving || timer.current !== null) return;
    timer.current = window.setTimeout(() => setAutoClosed(true), 9000);
  }, [moving, pref, autoClosed]);
  useEffect(() => () => void (timer.current !== null && window.clearTimeout(timer.current)), []);

  if (!open) {
    return (
      <button type="button" className="hud-card hud-card-mini" tabIndex={-1} onClick={toggle}>
        <span className="hud-dot" /> Controls <Key>H</Key>
      </button>
    );
  }

  const held = (k: HudKey) => mode === "explore" && keys.isHeld(k);
  return (
    <section className="hud-card hud-controls" aria-label="Controls">
      <header>
        <span className="hud-title">
          <span className="hud-dot" /> {mode === "explore" ? "Explore" : "World view"}
        </span>
        <button type="button" className="hud-hide" tabIndex={-1} onClick={toggle} aria-label="Hide controls">
          Hide <Key>H</Key>
        </button>
      </header>
      {mode === "explore" ? (
        <ul>
          <li>
            <span className="hud-wasd">
              <Key on={held("forward")}>W</Key>
              <Key on={held("left")}>A</Key>
              <Key on={held("back")}>S</Key>
              <Key on={held("right")}>D</Key>
            </span>
            <span>Move</span>
          </li>
          <li>
            <Key wide on={held("run")}>⇧ Shift</Key>
            <span>Hold to run</span>
          </li>
          <li>
            <Key wide on={held("jump")}>Space</Key>
            <span>Jump</span>
          </li>
          <li>
            <MouseIcon />
            <span>Move the mouse to look</span>
          </li>
          <li>
            <Key>Esc</Key>
            <span>Free the cursor</span>
          </li>
        </ul>
      ) : (
        <ul>
          <li>
            <MouseIcon />
            <span>Drag to orbit</span>
          </li>
          {!dollhouse && (
            <li>
              <MouseIcon right />
              <span>Right-drag to pan</span>
            </li>
          )}
          <li>
            <ScrollIcon />
            <span>{dollhouse ? "Scroll to zoom" : "Zoom"}</span>
          </li>
          <li>
            <Key>C</Key>
            <span>Walk around as you</span>
          </li>
        </ul>
      )}
    </section>
  );
}

// --- Mouse hint ----------------------------------------------------------------------------------

function MouseHint() {
  const look = useLook();
  if (look.looking) return null;
  return (
    <div className="hud-hint" aria-live="polite">
      <MouseIcon /> {look.armed ? "Move the mouse over the world to look around" : "Click the world to look around again"}
    </div>
  );
}

// --- Bits ----------------------------------------------------------------------------------------

function Key({ children, on = false, wide = false }: { children: ReactNode; on?: boolean; wide?: boolean }) {
  return <kbd className={`hud-key${on ? " is-on" : ""}${wide ? " is-wide" : ""}`}>{children}</kbd>;
}

function WalkIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <circle cx="13" cy="4" r="2" fill="currentColor" />
      <path
        d="M10.5 21l2-6 2.5 2.5V21M8 12l2-4.5 3.5 1 2.5 3.5 2.5 1M10 7.5L7 9.5 6 12.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" />
      </g>
    </svg>
  );
}

function MouseIcon({ right = false }: { right?: boolean }) {
  return (
    <span className="hud-glyph" aria-hidden>
      <svg viewBox="0 0 24 24" width="18" height="18">
        <rect x="6" y="3" width="12" height="18" rx="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d={right ? "M12 3.9v6h5.1V9a5.1 5.1 0 0 0-5.1-5.1z" : "M12 3.9v6H6.9V9A5.1 5.1 0 0 1 12 3.9z"} fill="currentColor" />
      </svg>
    </span>
  );
}

function ScrollIcon() {
  return (
    <span className="hud-glyph" aria-hidden>
      <svg viewBox="0 0 24 24" width="18" height="18">
        <rect x="6" y="3" width="12" height="18" rx="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 7v4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}
