// The flat screens of the agents feature, as one DOM layer over the office: the desk chat and the
// hint for the desk tablet nearby. While the chat is open the keyboard and the mouse belong to it:
// the player does not walk, mouse look is released, and Esc closes it.

import { useEffect } from "react";
import { armMouseLook, exploreInput, onShortcut, releaseMouse } from "../explore/input";
import { useTheme } from "../interior/themeStore";
import { agentStore, useAgentStore } from "./agentStore";
import { DeskChat } from "./DeskChat";
import { connectRoster } from "./rosterSync";
import { useNearTablet } from "./tabletAnchors";
import { tabletFocus, useTabletFocus } from "./tabletFocus";
import "../ui/puffy.css";
import "./agentsUi.css";
import { syncAvatar } from "../onboarding/avatarSync";

const isEditable = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null;
  return !!e && !!e.tagName && (e.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName));
};

export function AgentsLayer() {
  const theme = useTheme();
  const focus = useTabletFocus();
  const { agents } = useAgentStore();
  const chatOpen = focus.phase !== "closed";
  const open = chatOpen;
  // The desk tablet the walking player stands next to: E opens it.
  const near = useNearTablet();
  const nearAgent = agents.find((a) => a.id === near);
  useEffect(() => {
    if (!near || open) return;
    // Opened a moment later, so the "e" of this key press is not typed into the chat's text box.
    return onShortcut("KeyE", () => void setTimeout(() => tabletFocus.open(near, { fromTablet: true }), 0));
  }, [near, open]);

  // The store follows the backend for as long as the office is open.
  useEffect(() => {
    const offStore = agentStore.connect();
    const offAvatar = syncAvatar();
    const offRoster = connectRoster();
    return () => {
      offRoster();
      offAvatar();
      offStore();
    };
  }, []);

  // While the chat is open, the world gets no keys and no mouse look.
  useEffect(() => {
    if (!open) return;
    exploreInput.suspended = true;
    exploreInput.reset();
    releaseMouse(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        tabletFocus.close();
        return;
      }
      // Keys typed outside a text field must not reach the world's shortcuts (C, H, WASD).
      if (!isEditable(e.target)) e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      exploreInput.suspended = false;
      armMouseLook();
    };
  }, [open]);

  return (
    <div className="agents-layer pf" data-theme={theme}>
      {!open && nearAgent && (
        <div className="tablet-hint">
          <kbd>E</kbd> Open {nearAgent.name}'s tablet
        </div>
      )}
      {chatOpen && focus.agentId && (
        <div className="chat-screen" data-phase={focus.phase} data-zoom={focus.zoom || undefined}>
          {/* Mounted once the camera is in, so the key that opened it is not typed into the chat. */}
          {focus.phase === "open" && <DeskChat agentId={focus.agentId} onClose={() => tabletFocus.close()} />}
        </div>
      )}
    </div>
  );
}
