// One item's picture, loaded through the store (a blob URL from the backend, or the demo's
// drawing), with its making and failed states drawn in the same frame so a card never jumps in
// size. Posters show themselves; videos, sounds and games show their cover still (a video with no
// cover plays muted; a sound or game with none shows its kind).

import { useEffect, useState } from "react";
import { fileUrl } from "./departmentStore";
import type { Item } from "./types";
import { groupOf, KIND_WORD } from "./work";

export function ItemPicture({ item, size = "md", label }: { item: Item; size?: "sm" | "md" | "lg"; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const group = groupOf(item.kind);
  const part = group === "posters" || !item.cover ? "main" : "cover";
  // Only posters and videos can be shown from the main file itself.
  const showsMain = part === "cover" || group === "posters" || group === "video";
  useEffect(() => {
    setUrl(null);
    setBroken(false);
    const pending = item.state === "making" || !showsMain ? null : fileUrl(item, part);
    if (!pending) return;
    let live = true;
    pending.then(
      (u) => live && setUrl(u),
      () => live && setBroken(true),
    );
    return () => {
      live = false;
    };
  }, [item.id, item.file, item.state, part, showsMain]);

  if (item.state === "making") {
    return (
      <span className="dpt-pic is-making" data-size={size} role="img" aria-label={label ?? "Being made"}>
        <span className="dpt-shimmer" aria-hidden />
        <span className="dpt-pic-word">Making…</span>
      </span>
    );
  }
  if (item.state === "failed" && !item.file) {
    return (
      <span className="dpt-pic is-failed" data-size={size} role="img" aria-label={label ?? "Failed"}>
        <svg viewBox="0 0 24 24" width={size === "sm" ? 16 : 28} height={size === "sm" ? 16 : 28} aria-hidden>
          <path d="M12 3 2 21h20L12 3Zm0 6v5m0 3v.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (!showsMain || (url && part === "main" && group === "video" && url.startsWith("demo-"))) {
    return (
      <span className="dpt-pic is-kind" data-size={size} role="img" aria-label={label ?? KIND_WORD[item.kind]}>
        <span className="dpt-pic-word">{KIND_WORD[item.kind]}</span>
      </span>
    );
  }
  if (broken) {
    return (
      <span className="dpt-pic is-failed" data-size={size} role="img" aria-label="The file could not be loaded">
        <span className="dpt-pic-word">Could not load</span>
      </span>
    );
  }
  return (
    <span className="dpt-pic" data-size={size} data-loaded={url !== null}>
      {url &&
        (part === "main" && group === "video" ? (
          <video src={url} muted loop playsInline autoPlay={size !== "sm"} aria-label={label ?? item.brief} />
        ) : (
          <img src={url} alt={label ?? item.brief} draggable={false} decoding="async" />
        ))}
    </span>
  );
}
