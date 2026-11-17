import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";
import "../office/ui/puffy.css";
import "./canvas.css";

// Video canvas. Compositions will be HyperFrames HTML rendered to MP4 by a Node worker.
function CanvasApp() {
  return (
    <div className="canvas-app pf pf-sky">
      <div className="canvas-card pf-card">
        <h1 className="pf-mega">Canvas</h1>
        <p>Video compositions will be authored and previewed here.</p>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CanvasApp />
  </StrictMode>,
);
