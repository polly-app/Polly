// Saving a studio piece to the Mac: the file through the store (a blob or data URL), handed to the
// page as a download named after the piece ("launch-poster-v2.png"). The demo's drawn videos have
// no file to save, so the studio says so instead.

import { departmentStore, fileUrl } from "../departmentStore";
import type { FilePart } from "../departmentApi";
import type { Item } from "../types";
import { mediaTitle } from "../interior/mediaScreen";

/** The file name for a part of a piece: its title in lower case with dashes, the version and an extension. */
export function exportName(item: Pick<Item, "brief" | "version" | "file">, part: FilePart, type = ""): string {
  const slug =
    mediaTitle(item.brief)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "piece";
  const fromFile = /\.([a-z0-9]{2,4})$/i.exec(item.file)?.[1]?.toLowerCase() ?? "";
  const fromType = /^image\/(png|jpeg|svg)/.exec(type)?.[1]?.replace("jpeg", "jpg").replace("svg", "svg") ?? "";
  const ext = part === "webm" ? "webm" : part === "pdf" ? "pdf" : part === "captions" ? "vtt" : part === "cover" ? fromType || "png" : fromFile || fromType || "mp4";
  return `${slug}-v${item.version}.${ext}`;
}

export async function downloadPart(item: Item, part: FilePart): Promise<boolean> {
  const pending = fileUrl(item, part);
  if (!pending) {
    departmentStore.say("There is no file to save yet.");
    return false;
  }
  let url: string;
  try {
    url = await pending;
  } catch {
    departmentStore.say(part === "webm" || part === "captions" || part === "pdf" ? "This version has no such file." : "The file could not be loaded.");
    return false;
  }
  if (url.startsWith("demo-")) {
    departmentStore.say("The demo's videos are drawn in the page, so there is no file to save.");
    return false;
  }
  const type = /^data:([^;,]+)/.exec(url)?.[1] ?? "";
  const a = document.createElement("a");
  a.href = url;
  a.download = exportName(item, part, type);
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

/** Saves a data URL the page made (a frame of the video) under the piece's name. */
export function downloadDataUrl(item: Pick<Item, "brief" | "version" | "file">, url: string, suffix: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = exportName(item, "cover", "image/png").replace(/(-v\d+)\./, `$1-${suffix}.`);
  document.body.appendChild(a);
  a.click();
  a.remove();
}
