// The Games editor's stage: the game playing in a sandboxed frame (`sandboxFrame.ts`), Restart, the
// agent's short controls help, and Note: it pauses the game and takes a picture of it (the page's
// own snapshot, or the cover when the page does not answer in a second), on which the user clicks
// what felt wrong. While the game has the focus it gets every key; a click outside it gives
// Polly's keys back.

import { useEffect, useRef, useState } from "react";
import { signedUrl, useDepartments } from "../departmentStore";
import type { Note } from "../types";
import type { StageProps } from "./EditorShell";
import { Icon } from "./icons";
import { NotesLayer } from "./NotesLayer";
import { ask, frameSrcAllowed, pauseAndSnapshot, SANDBOX } from "./sandboxFrame";
import { useFileUrl } from "./Screen";

export function GameStage({ item, notes, pending, canNote, onPick, onPickNote, register }: StageProps) {
  const { data } = useDepartments();
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState("");
  const [round, setRound] = useState(0);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);
  const cover = useFileUrl(item, item.cover ? "cover" : "main");
  const format = data.jobs[item.jobId]?.format;
  const size = { width: format?.width || 1280, height: format?.height || 720 };

  useEffect(() => {
    setSrc(null);
    setFailed("");
    const pending = signedUrl(item.id);
    if (!pending) return setFailed("Polly's backend is not running.");
    let live = true;
    pending.then(
      (url) => {
        if (!live) return;
        if (frameSrcAllowed(url)) setSrc(url);
        else setFailed("This game's address is not one Polly opens.");
      },
      () => live && setFailed("The game could not be opened."),
    );
    return () => {
      live = false;
    };
  }, [item.id, item.file]);

  const note = async () => {
    if (!canNote || taking) return;
    setTaking(true);
    const image = await pauseAndSnapshot(frame.current);
    setTaking(false);
    setSnapshot(image ?? (cover.url && !cover.url.startsWith("data:text/html") ? cover.url : null) ?? "");
  };
  const back = () => {
    setSnapshot(null);
    ask(frame.current, { type: "polly.resume" });
    frame.current?.focus();
  };
  const restart = () => {
    setSnapshot(null);
    ask(frame.current, { type: "polly.restart" });
    // Pages that do not listen are loaded again.
    setRound((r) => r + 1);
  };

  useEffect(() => {
    register({
      jump(n: Note) {
        onPickNote(n);
      },
      keys(e) {
        if (e.code === "KeyC" && !e.repeat) void note();
        else if (e.code === "Enter" && !snapshot) frame.current?.focus();
        else return false;
        return true;
      },
    });
    return () => register(null);
  });

  // After the note is written (or dropped), back to the game.
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending && snapshot !== null) back();
    wasPending.current = !!pending;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  return (
    <section className="med-card med-preview" aria-label="Preview">
      {failed ? (
        <p className="med-quiet med-screen-msg">{failed}</p>
      ) : (
        <div className="med-screens">
          <div className="med-screen-box">
            {src && (
              <iframe
                key={`${src}#${round}`}
                ref={frame}
                className="med-game-frame"
                src={src}
                sandbox={SANDBOX}
                referrerPolicy="no-referrer"
                allow=""
                title={`Game: ${item.brief}`}
                data-hidden={snapshot !== null || undefined}
              />
            )}
            {snapshot !== null && (
              <div className="med-game-still">
                <NotesLayer media={size} all={notes} shown={notes.filter((n) => n.at === null)} pending={pending} enabled={canNote} onPick={(s) => onPick({ at: null, x: s.x, y: s.y, element: null, still: snapshot?.startsWith("data:image/") ? snapshot : undefined })} onPickNote={onPickNote}>
                  {snapshot ? <img className="med-screen-media" src={snapshot} alt="The game, paused" draggable={false} /> : <span className="med-quiet med-screen-msg">The game did not send a picture. Click where it went wrong.</span>}
                </NotesLayer>
                <span className="med-caption">Paused · click on what felt wrong</span>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="med-transport">
        <span className="med-timecode">{item.help ? <span className="med-game-help">{item.help}</span> : "Click the game to play"}</span>
        <div className="med-transport-mid">
          {snapshot === null ? (
            <button type="button" tabIndex={-1} className="med-btn" disabled={!canNote || taking || !src} onClick={() => void note()} title="Pause and leave a note (C)">
              <Icon name="note" /> {taking ? "Pausing…" : "Note"}
            </button>
          ) : (
            <button type="button" tabIndex={-1} className="med-btn" onClick={back}>
              <Icon name="play" /> Back to the game
            </button>
          )}
        </div>
        <div className="med-transport-end">
          <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Restart" title="Restart" onClick={restart} disabled={!src}>
            <Icon name="restart" />
          </button>
        </div>
      </div>
    </section>
  );
}
