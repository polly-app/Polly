// The user's tablet: a flat screen over the 3D office, opened with Tab from anywhere and closed
// with Esc. The world is for seeing; this is where the user reads, answers and talks.
//
// `HubOverlay` is always mounted (it owns the keys, the HUD button and the voice pill) and draws
// the screen only while the tablet is open. Keys are handled in a capture-phase listener, so while
// the tablet is open nothing reaches the world (no walking, no camera switch).

import { useEffect, useRef, useState } from "react";
import { appsKey } from "../apps/appsKeys";
import { armMouseLook, exploreInput, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { ComputerLayer } from "../computers/ComputerEntry";
import { computerKeys } from "../computers/computerUi";
import { DepartmentLayer } from "../departments/DepartmentLayer";
import { departmentKey, designKey } from "../departments/deptUi";
import { useTheme } from "../interior/themeStore";
import { perform } from "./actions";
import { ChatPane } from "./ChatPane";
import { takeEscape } from "./escape";
import { DeviceStage } from "./device/DeviceStage";
import { HomeTab } from "./HomeTab";
import { MarketplaceView } from "../marketplace/MarketplaceView";
import { AgentProfileLayer } from "../agents/profile/AgentProfile";
import { SpacePageLayer } from "../spaces/SpacePage";
import { spaceScreenKey } from "../spaces/screens/spaceScreenUi";
import { SpacesTab } from "../spaces/SpacesTab";
import { TeamScreen } from "../teams/TeamsView";
import { hubKey } from "./hubKeys";
import { chiefOf } from "./hubState";
import { hubStore, useHub } from "./hubStore";
import { hubUi, useHubUi } from "./hubUi";
import { mapKeyDown } from "../map/mapKeyDown";
import { talkKey } from "../talk/talkKeys";
import { officeKey } from "../interior/officeUi";
import { talkStore } from "../talk/talkStore";
import { NeedsYouTab } from "./NeedsYouTab";
import { PeopleTab } from "./PeopleTab";
import { ScreenTitle, Sidebar } from "./ScreenChrome";
import { SettingsTab } from "./SettingsTab";
import { SlotTab } from "./SlotTab";
import { VoicePill } from "./voice/VoicePill";
import { meetingStore } from "../meeting/meetingStore";
import "../ui/puffy.css";
import "./hub.css";
import "./shell.css";

const isEditable = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && !!el.tagName && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

const NARROW = "(max-width: 900px)";
/** True while the window is too narrow for the open sidebar. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== "undefined" && matchMedia(NARROW).matches);
  useEffect(() => {
    const q = matchMedia(NARROW);
    const on = () => setNarrow(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return narrow;
}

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
      // A sheet or page over the tablet (hire sheet, profile) closes first.
      if (e.code === "Escape" && hubUi.get().open && takeEscape()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // A design open in the design editor takes every key (office/departments/deptUi.ts).
      if (designKey(e)) return;
      // An open computer pane takes its own keys first (all of them while the user drives it).
      if (computerKeys.handle(e)) return;
      const now = hubUi.get();
      // The apps screens (Settings) move focus with the arrows; they take their keys first.
      if (appsKey(e, now.open, now.tab)) return;
      const editable = isEditable(e.target) || isEditable(document.activeElement);
      // "/" finds someone: it focuses the sidebar's search.
      if (now.open && !editable && e.code === "Slash" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // On the Map tab, the map's own search (places and people).
        const search = document.querySelector<HTMLInputElement>(".map-search input") ?? document.querySelector<HTMLInputElement>(".hub-search input");
        if (search) {
          e.preventDefault();
          e.stopImmediatePropagation();
          search.focus({ preventScroll: true });
          return;
        }
      }
      // The agents dashboard (CEO office wall): F at the wall, and every key while it is open.
      if (officeKey(e, editable)) return;
      // Sitting with someone (office/talk): E, and Esc or Tab to end the conversation.
      if (talkKey(e, editable)) return;
      // The map's keys (office/map): G, M, and on the Map tab the arrows and Enter.
      if (mapKeyDown(e, editable)) return;
      // The Buildings layer (office/departments): B, E at a plot, and its own views' keys.
      if (departmentKey(e, editable)) return;
      // A space screen on the floors (office/spaces): F opens its space.
      if (spaceScreenKey(e, editable)) return;
      const result = hubKey({
        code: e.code,
        modified: e.metaKey || e.ctrlKey,
        alt: e.altKey,
        editable,
        open: now.open,
        tab: now.tab,
        chatOpen: now.tab === "people" && (now.chatAgentId !== null || now.chatTeamId !== null),
        nearDesk: now.nearDesk,
        inMeetingSeat: meetingStore.get().phase === "seated",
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

  const narrow = useNarrow();
  // A narrow window always shows the folded rail.
  const folded = ui.sideCollapsed || narrow;

  const chief = chiefOf(data.agents);
  // The chat screens (the Chief's tab, or someone opened from People) bring their own header.
  const chatId = ui.tab === "chief" ? (chief?.id ?? null) : ui.tab === "people" ? ui.chatAgentId : null;
  const teamId = ui.tab === "people" && !chatId ? ui.chatTeamId : null;
  // Sitting with someone: the tablet beside them holds only their chat.
  const talking = ui.layout === "talk" && chatId !== null;
  const closeButton = (
    <button type="button" className="hub-close" tabIndex={-1} onClick={() => hubUi.close()} aria-label="Close the tablet">
      Close <kbd className="hub-kbd">Esc</kbd>
    </button>
  );

  return (
    <div className="hub-root" data-theme={theme}>
      <div className="hub-hud pf">
        {/* The tablet's button lives in the HUD's dock (explore/Hud.tsx). E at the desk sits the
            user down there (office/talk shows that hint). */}
        <VoicePill />
      </div>

      <DeviceStage open={ui.open} layout={ui.layout} onDismiss={() => hubUi.close()}>
          {talking ? (
            <div className="hub-screen pf" ref={screen} tabIndex={-1} data-layout="talk">
              <section className="hub-main" data-chat="">
                <main className="hub-body" data-tab={ui.tab}>
                  <ChatPane
                    key={chatId}
                    agentId={chatId}
                    beside
                    actions={
                      <button type="button" className="hub-close hub-end-talk" tabIndex={-1} onClick={() => talkStore.end()} aria-label="End the conversation">
                        End <kbd className="hub-kbd">Esc</kbd>
                      </button>
                    }
                  />
                </main>
              </section>
            </div>
          ) : (
            <div className="hub-screen pf" ref={screen} tabIndex={-1} data-side={folded ? "folded" : undefined}>
              <Sidebar status={status} collapsed={folded} narrow={narrow} />
              <section className="hub-main" data-chat={chatId ? "" : undefined} data-home={!chatId && ui.tab === "home" ? "" : undefined} data-teams={teamId ? "" : undefined}>
                {!chatId && !teamId && (
                  <header className="hub-bar" data-home={ui.tab === "home" || undefined}>
                    {ui.tab === "home" ? <span /> : <ScreenTitle />}
                    {closeButton}
                  </header>
                )}
                <main className="hub-body" data-tab={ui.tab}>
                  {status.source === "connecting" ? (
                    <p className="hub-empty">Connecting…</p>
                  ) : chatId ? (
                    <ChatPane key={chatId} agentId={chatId} onBack={ui.tab === "people" ? () => hubUi.back() : undefined} actions={closeButton} />
                  ) : teamId ? (
                    <TeamScreen key={teamId} id={teamId} onBack={() => hubUi.back()} actions={closeButton} />
                  ) : ui.tab === "home" ? (
                    <HomeTab />
                  ) : ui.tab === "people" ? (
                    <PeopleTab />
                  ) : ui.tab === "needs" ? (
                    <NeedsYouTab />
                  ) : ui.tab === "chief" ? (
                    <p className="hub-empty">The Chief of Staff is not here yet.</p>
                  ) : ui.tab === "spaces" ? (
                    <SpacesTab />
                  ) : ui.tab === "market" ? (
                    <MarketplaceView />
                  ) : ui.tab === "settings" ? (
                    <SettingsTab />
                  ) : (
                    <SlotTab slot={ui.tab} />
                  )}
                </main>
              </section>
              <ComputerLayer />
              <DepartmentLayer />
            </div>
          )}
        <AgentProfileLayer />
        <SpacePageLayer />
      </DeviceStage>
    </div>
  );
}

