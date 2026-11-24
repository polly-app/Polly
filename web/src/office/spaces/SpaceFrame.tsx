// A space shown in a sandboxed frame: scripts run, but with an opaque origin (no `allow-same-origin`)
// so the page cannot read Polly's storage, the bridge or the backend token, and its document
// carries a policy that blocks the network (spaceDoc.ts). The only thing it may say is its saved
// state, from its own window (frameMessages.ts).
//
// The document is built from the page's HTML once per version, and again when what was saved in it
// changes elsewhere (the tablet, for a wall screen showing the same page; another window). What this
// frame saved itself is already on its page, so the page the user is typing in never reloads.

import { useEffect, useMemo, useRef } from "react";
import { readStateMessage } from "./frameMessages";
import { spaceDocument, type Surface } from "./spaceDoc";
import type { SpaceDoc } from "./spacesStore";
import { spacesStore } from "./spacesStore";

/** Scripts only: no same origin, no forms, no popups, no top navigation. */
export const SPACE_SANDBOX = "allow-scripts";

type Props = {
  spaceId: string;
  doc: SpaceDoc;
  title: string;
  surface?: Surface;
  className?: string;
  /** Wall screens show a page; only the tablet keeps what is changed in it. */
  saves?: boolean;
};

export function SpaceFrame({ spaceId, doc, title, surface = "tablet", className, saves = true }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  // The state the frame's page has now: what it was built with, then what it saved itself.
  const shown = useRef<string | null>(null);
  const changes = useRef(0);
  const stateJson = JSON.stringify(doc.state ?? {});
  if (shown.current !== null && shown.current !== stateJson) changes.current += 1;
  shown.current = stateJson;
  const changed = changes.current;
  const srcDoc = useMemo(
    () => spaceDocument(doc.html, doc.state, surface),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.version, doc.html, surface, changed],
  );
  useEffect(() => {
    if (!saves) return;
    const onMessage = (e: MessageEvent) => {
      const state = readStateMessage(e, frame.current);
      if (!state) return;
      shown.current = JSON.stringify(state);
      spacesStore.saveState(spaceId, state);
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [spaceId, saves]);
  return <iframe ref={frame} className={className} title={title} sandbox={SPACE_SANDBOX} srcDoc={srcDoc} referrerPolicy="no-referrer" tabIndex={surface === "screen" ? -1 : 0} />;
}
