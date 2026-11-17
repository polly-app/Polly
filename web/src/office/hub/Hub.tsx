// The user's tablet: a flat screen over the 3D office, opened with Tab from anywhere and closed
// with Esc. The world is for seeing; this is where the user reads, answers and talks.
//
// `HubOverlay` is always mounted (it owns the keys, the HUD button and the voice pill) and draws
// the screen only while the tablet is open. Keys are handled in a capture-phase listener, so while
// the tablet is open nothing reaches the world (no walking, no camera switch).

import { useEffect, useRef } from "react";
import { appsKey } from "../apps/appsKeys";
import { armMouseLook, exploreInput, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { ComputerLayer } from "../computers/ComputerEntry";
import { computerKeys } from "../computers/computerUi";
import { DepartmentLayer } from "../departments/DepartmentLayer";
import { departmentKey } from "../departments/deptUi";
import { useTheme } from "../interior/themeStore";
import { perform } from "./actions";
import { ChatPane } from "./ChatPane";
import { DeviceStage } from "./device/DeviceStage";
import { hubKey } from "./hubKeys";
import { chiefOf } from "./hubState";
import { hubStore, useHub } from "./hubStore";
import { hubUi, useHubUi } from "./hubUi";
import { mapKeyDown } from "../map/mapKeyDown";
import { NeedsYouTab } from "./NeedsYouTab";
import { PeopleTab } from "./PeopleTab";
import { ScreenTitle, TabDock } from "./ScreenChrome";
import { SettingsTab } from "./SettingsTab";
import { SlotTab } from "./SlotTab";
import { VoicePill } from "./voice/VoicePill";
import "../ui/puffy.css";
import "./hub.css";

const isEditable = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && !!el.tagName && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

export function HubOverlay() {
  const ui = useHubUi();
  const { data, status } = useHub();
  const theme = useTheme();
  const screen = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => void hubStore.start(), []);

  // Keys: Tab opens from anywhere; while open, everything stays in the tablet.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // An open computer pane takes its own keys first (all of them while the user drives it).
      if (computerKeys.handle(e)) return;
      const now = hubUi.get();
      // The apps screens (Settings) move focus with the arrows; they take their keys first.
      if (appsKey(e, now.open, now.tab)) return;
      const editable = isEditable(e.target) || isEditable(document.activeElement);
      // The map's keys (office/map): G, M, and on the Map tab the arrows and Enter.
      if (mapKeyDown(e, editable)) return;
      // The Buildings layer (office/departments): B, E at a plot, and its own views' keys.
      if (departmentKey(e, editable)) return;
      const result = hubKey({
        code: e.code,
        modified: e.metaKey || e.ctrlKey,
        alt: e.altKey,
        editable,
        open: now.open,
        tab: now.tab,
        chatOpen: now.tab === "people" && now.chatAgentId !== null,
        nearDesk: now.nearDesk,
      });
      // Typing in one of the tablet's text fields goes on to that field (and stops at the tablet,
      // see `onKeyDown` below). Every other key ends here, so the world never hears it.
      const typing = editable && e.target instanceof Element && !!e.target.closest(".hub-root");
      if (now.open && !(typing && !result.handled)) e.stopImmediatePropagation();
      if (!result.handled || !result.action) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // Holding a key repeats only for moving through a list.
      if (e.repeat && result.action.kind !== "need") return;
      perform(result.action);
    };
    window.addEventListener("keydown", down, true);
    return () => window.removeEventListener("keydown", down, true);
  }, []);

  // Open: free the mouse and stop the player. Close: back to looking around.
  useEffect(() => {
    if (ui.open && !wasOpen.current) {
      exploreInput.reset();
      releaseMouse(true);
      screen.current?.focus({ preventScroll: true });
    } else if (!ui.open && wasOpen.current && modeStore.get() === "explore") {
      armMouseLook();
    }
    wasOpen.current = ui.open;
  }, [ui.open]);

  const chief = chiefOf(data.agents);
  const needs = data.approvals.length;

  return (
    <div className="hub-root" data-theme={theme}>
      <div className="hub-hud pf">
        {!ui.open && (
          <button
            type="button"
            className="hub-button"
            tabIndex={-1}
            aria-label={needs ? `Open your tablet, ${needs} waiting for you` : "Open your tablet"}
            onClick={(e) => {
              hubUi.open(needs ? "needs" : undefined);
              e.currentTarget.blur();
            }}
          >
            <TabletGlyph />
            Tablet <kbd className="hub-kbd">Tab</kbd>
            {needs > 0 && <span className="hub-badge">{needs}</span>}
          </button>
        )}
        {!ui.open && ui.nearDesk && (
          <div className="hub-hint" aria-live="polite">
            <kbd className="hub-kbd">E</kbd> Open your tablet
          </div>
        )}
        <VoicePill />
      </div>

      <DeviceStage open={ui.open} onDismiss={() => hubUi.close()}>
            <div className="hub-screen pf" ref={screen} tabIndex={-1}>
              <header className="hub-bar">
                <ScreenTitle />
                <div className="hub-bar-end">
                  {status.source === "fake" && <span className="hub-chip" title="No backend answered, so this is built-in sample data.">Demo data</span>}
                  {status.source === "backend" && !status.online && <span className="hub-chip is-warn">Reconnecting</span>}
                  <button type="button" className="hub-close" tabIndex={-1} onClick={() => hubUi.close()}>
                    Close <kbd className="hub-kbd">Esc</kbd>
                  </button>
                </div>
              </header>
              <main className="hub-body">
                {status.source === "connecting" ? (
                  <p className="hub-empty">Connecting…</p>
                ) : ui.tab === "people" ? (
                  ui.chatAgentId ? (
                    <ChatPane key={ui.chatAgentId} agentId={ui.chatAgentId} onBack={() => hubUi.back()} />
                  ) : (
                    <PeopleTab />
                  )
                ) : ui.tab === "needs" ? (
                  <NeedsYouTab />
                ) : ui.tab === "chief" ? (
                  chief ? (
                    <ChatPane key={chief.id} agentId={chief.id} />
                  ) : (
                    <p className="hub-empty">The Chief of Staff is not here yet.</p>
                  )
                ) : ui.tab === "settings" ? (
                  <SettingsTab />
                ) : (
                  <SlotTab slot={ui.tab} />
                )}
              </main>
              <TabDock />
              <ComputerLayer />
              <DepartmentLayer />
            </div>
      </DeviceStage>
    </div>
  );
}

function TabletGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M7 10h6M7 14h9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
