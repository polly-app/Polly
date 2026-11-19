// An agent's face as a sticker: the head-and-shoulders portrait (characters/portraits) cut out on
// a clear background, with a white sticker edge and a soft shadow, sitting in a round tile it
// pops out of at the top. Centred on the face. Falls back to the old thumbnail crop when an
// avatar has no portrait yet.

import { useState } from "react";
import { portraitUrl, thumbUrl } from "../characters/catalog";

export type FaceSize = "xs" | "sm" | "md" | "lg" | "xl";

export function Face({ avatar, size = "md" }: { avatar: string; size?: FaceSize }) {
  const [fallback, setFallback] = useState(false);
  return (
    <span className="hub-face" data-size={size} data-fallback={fallback || undefined} aria-hidden>
      <img src={fallback ? thumbUrl(avatar) : portraitUrl(avatar)} alt="" draggable={false} onError={() => setFallback(true)} />
    </span>
  );
}
