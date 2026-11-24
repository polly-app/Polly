// Links in an agent's reply open outside the office page: in the app, through the native side
// (the user's browser or mail app); in a browser, in a new tab. The office page never navigates.

import { isNative, send } from "../../../../shared/bridge";

const OPENABLE = /^(https?:|mailto:)/i;

/** True for a link the chat can open (web and mail links). */
export const canOpen = (href: string | undefined): href is string => !!href && OPENABLE.test(href.trim());

export function openLink(href: string): void {
  if (!canOpen(href)) return;
  if (isNative()) send({ type: "link.open", url: href.trim() });
  else window.open(href.trim(), "_blank", "noopener,noreferrer");
}
