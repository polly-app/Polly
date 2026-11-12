import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";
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
    <div
      style={{
        position: "absolute",
        right: 32,
        top: 48,
        width: 320,
        padding: 16,
        borderRadius: 16,
        background: "rgba(20, 22, 28, 0.82)",
        color: "white",
        boxShadow: "0 12px 40px rgba(0,0,0,.35)",
        backdropFilter: "blur(20px)",
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: 6 }}>{card.title}</div>
      <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.4 }}>{card.body}</div>
    </div>
  );
}

document.documentElement.style.background = "transparent";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
);
