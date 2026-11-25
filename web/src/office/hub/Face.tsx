// An agent's face as a sticker: the head-and-shoulders portrait (characters/portraits) cut out on
// a clear background, with a white sticker edge and a soft shadow, popping out of its tile at the
// top. The tile is a plain round one, or (with `banner`) a rounded square in the agent's colour
// and pattern. `alive` lets the sticker breathe a little and hop on hover. Falls back to the old
// thumbnail crop when an avatar has no portrait yet.

import { useState } from "react";
import { Banner } from "../agents/banner/Banner";
import { portraitUrl, thumbUrl } from "../characters/catalog";
import type { Banner as BannerSpec } from "./contract";

export type FaceSize = "xs" | "sm" | "md" | "lg" | "xl" | "xxl";

type Props = {
  avatar: string;
  size?: FaceSize;
  banner?: BannerSpec;
  /** Varies the tile's pattern (the agent id). */
  seed?: string;
  alive?: boolean;
};

export function Face({ avatar, size = "md", banner, seed, alive = false }: Props) {
  const [fallback, setFallback] = useState(false);
  return (
    <span className="hub-face" data-size={size} data-fallback={fallback || undefined} data-tile={banner ? "banner" : undefined} data-alive={alive || undefined} aria-hidden>
      {banner && <Banner className="hub-face-tile" banner={banner} seed={seed} cell={size === "xxl" || size === "xl" ? 3 : 2} animate={false} />}
      {/* The cut stays put (the tile's bottom edge and the sticker outline); only the portrait
          inside it breathes and hops, so its body never lifts off the tile. */}
      <span className="hub-face-cut">
        <img src={fallback ? thumbUrl(avatar) : portraitUrl(avatar)} alt="" draggable={false} onError={() => setFallback(true)} />
      </span>
    </span>
  );
}
