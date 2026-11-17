import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";
import "../office/ui/puffy.css";
import "./overlay.css";
import { subscribe } from "../shared/bridge";

// Rendered in a transparent, click-through panel above all apps. The companion will push
// explanation cards / infographics here.
type Card = { title: string; body: string };

function Overlay() {
  const [card, setCard] = useState<Card | null>({
    title: "Polly companion",
    body: "Overlay is live. Explanations and infographics will appear here.",
  });

  useEffect(
    () =>
      subscribe((msg) => {
        if (msg.type === "overlay.showCard") setCard({ title: String(msg.title), body: String(msg.body) });
        if (msg.type === "overlay.clear") setCard(null);
      }),
    [],
  );

  if (!card) return null;
  return (
    <div className="overlay-card pf">
      <h1>{card.title}</h1>
      <p>{card.body}</p>
    </div>
  );
}

document.documentElement.style.background = "transparent";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
);
