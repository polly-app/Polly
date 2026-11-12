import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";

// Video canvas. Compositions will be HyperFrames HTML rendered to MP4 by a Node worker.
function CanvasApp() {
  return (
    <div style={{ display: "grid", placeItems: "center", height: "100%", color: "#9aa0aa" }}>
      Canvas: video compositions will be authored and previewed here.
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CanvasApp />
  </StrictMode>,
);
