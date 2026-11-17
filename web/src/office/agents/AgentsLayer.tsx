// The flat screens of the agents feature, as one DOM layer over the office: the Staff button and
// panel, and the chat screen. While one is open the keyboard and the mouse belong to it: the
// player does not walk, mouse look is released, and Esc closes it.

import { useEffect, useState } from "react";
import { armMouseLook, exploreInput, onShortcut, releaseMouse } from "../explore/input";
import { useTheme } from "../interior/themeStore";
import { agentStore, useAgentStore, useApprovals } from "./agentStore";
import { ChatScreen } from "./ChatScreen";
import { connectRoster } from "./rosterSync";
import { StaffPanel } from "./StaffPanel";
import { useNearTablet } from "./tabletAnchors";
import { tabletFocus, useTabletFocus } from "./tabletFocus";
import "../ui/puffy.css";
import "./agentsUi.css";

const isEditable = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null;
  return !!e && !!e.tagName && (e.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName));
};

export function AgentsLayer() {
  const theme = useTheme();
  const focus = useTabletFocus();
  const { connection, agents } = useAgentStore();
  const approvals = useApprovals();
  const [staff, setStaff] = useState(false);
  const chatOpen = focus.phase !== "closed";
  const open = staff || chatOpen;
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
    const offRoster = connectRoster();
    return () => {
      offRoster();
      offStore();
    };
  }, []);

  // While a flat screen is open, the world gets no keys and no mouse look.
  useEffect(() => {
    if (!open) return;
    exploreInput.suspended = true;
    exploreInput.reset();
    releaseMouse(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (tabletFocus.get().phase !== "closed") tabletFocus.close();
        else setStaff(false);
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
      {!open && (
        <button type="button" className="staff-button" onClick={() => setStaff(true)} data-needs={approvals.length > 0 || undefined}>
          <span className="staff-button-dot" data-connection={connection} />
          Staff
          {connection === "connected" && <b>{agents.length}</b>}
          {approvals.length > 0 && <em>{approvals.length} need you</em>}
        </button>
      )}
      {!open && nearAgent && (
        <div className="tablet-hint">
          <kbd>E</kbd> Open {nearAgent.name}'s tablet
        </div>
      )}
      {staff && !chatOpen && (
        <div className="agents-scrim" onPointerDown={(e) => e.target === e.currentTarget && setStaff(false)}>
          <StaffPanel onClose={() => setStaff(false)} />
        </div>
      )}
      {chatOpen && focus.agentId && (
        <div className="chat-screen" data-phase={focus.phase} data-zoom={focus.zoom || undefined}>
          <ChatScreen agentId={focus.agentId} onClose={() => tabletFocus.close()} active={focus.phase === "open"} />
        </div>
      )}
    </div>
  );
}
