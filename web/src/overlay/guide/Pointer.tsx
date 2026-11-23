import { createElement as h, type ReactNode } from "react";
import type { Resolved } from "./anchors";
import { POINTER_PATH, type Page } from "./geometry";
import type { Shape } from "./guards";
import { clampToPage } from "./placement";

/** The pointer: a small cursor that flies to its spot (a CSS transition on transform, so it needs
 * no frame loop). The user's own cursor is untouched. */
export function Pointer({ shape, resolved, page }: { shape: Shape; resolved: Resolved; page: Page }): ReactNode {
  if (shape.kind !== "pointer" || resolved.gone) return null;
  const p = clampToPage(resolved.at, page);
  return h(
    "g",
    { className: "cp-pointer", style: { transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)` } },
    h("path", { className: "cp-pointer-body", d: POINTER_PATH }),
  );
}
