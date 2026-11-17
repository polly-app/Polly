// An agent's face as a sticker: a head crop of the character's thumbnail in a rounded tile with a
// white sticker edge. The thumbnails are full-body renders, so the tile zooms in on the head.

import { thumbUrl } from "../characters/catalog";

export function Face({ avatar, size = "md" }: { avatar: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span className="hub-face" data-size={size} aria-hidden>
      <img src={thumbUrl(avatar)} alt="" draggable={false} />
    </span>
  );
}
