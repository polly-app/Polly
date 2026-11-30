// The intro store goes first: its key guard must be on the window before any other listener.
import "./intro/introStore";
// The meeting's seat keys (1 to 4, 0, Esc, E at the table) go next, ahead of the tablet's and the world's.
import { installMeetingKeys } from "./meeting/seatKeys";
// The Game Room's keys (E at a station, Esc to leave, Enter to guess) right after.
import { installGameKeys } from "./games/gameKeys";
import { devHookEnabled } from "./dev/enabled";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";
import { isNative, subscribe } from "../shared/bridge";
import { OfficeScene } from "./OfficeScene";
// Share links the Mac app hands over (`share.open`): listened for from the start.
import "./sharing/shareUi";
// Chats the notch's office cards ask to open (`office.openChat`).
import "./hub/openFromApp";

installMeetingKeys();
installGameKeys();

// The dev tools' page hook (`window.__polly`, spec dev-mcp): only with ?dev in a dev build or a
// VITE_POLLY_DEV_HOOK=1 build, and in its own chunk.
if (devHookEnabled()) void import("./dev/install");

// Inside the Mac app the page sits under a see-through toolbar: keep the HUD's top edge clear of
// it. `?native` previews the same spacing in a browser.
if (isNative() || new URLSearchParams(location.search).has("native")) {
  document.documentElement.style.setProperty("--hud-top", "62px");
}
// The app says how much the toolbar takes: less in full screen, where it only slides in on hover.
subscribe((msg) => {
  if (msg.type === "office.chrome" && typeof msg.top === "number") {
    document.documentElement.style.setProperty("--hud-top", `${Math.max(0, msg.top)}px`);
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <OfficeScene />
  </StrictMode>,
);
