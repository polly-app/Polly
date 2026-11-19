// Folders on this Mac that agents work in: the system folder picker and the Finder, through the
// native app, and short ways to show a path. In a browser there is no picker: the folder field
// takes a typed path instead.

import { isNative, send, subscribe } from "../../shared/bridge";

let next = 0;

/** True when the system folder picker is there (inside Polly's app). */
export const canPickFolder = (): boolean => isNative();

/**
 * Asks the user for a folder with the system picker. Resolves to its path, or null when the user
 * cancelled (or there is no picker: in a browser).
 */
export function pickFolder(start?: string, prompt?: string): Promise<string | null> {
  if (!isNative()) return Promise.resolve(null);
  const requestId = `folder-${++next}`;
  return new Promise((resolve) => {
    const off = subscribe((msg) => {
      if (msg.type !== "folder.picked" || msg.requestId !== requestId) return;
      off();
      resolve(typeof msg.path === "string" && msg.path ? msg.path : null);
    });
    send({ type: "folder.pick", requestId, start: start ?? "", prompt: prompt ?? "" });
  });
}

/** Opens the folder in the Finder (inside Polly's app only). */
export function revealFolder(path: string): void {
  if (path) send({ type: "folder.reveal", path });
}

/** The path with the home folder written as `~`. */
export const shortPath = (path: string): string => path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");

/** The folder's own name: the last part of the path. */
export const folderName = (path: string): string => path.replace(/\/+$/, "").split("/").pop() || path;
