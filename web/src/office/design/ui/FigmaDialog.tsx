// Import from Figma: a Figma link (a file, or one frame by its node-id), a personal access token
// when none is saved on this Mac, and whether to remember it. The backend reads the file through
// Figma's API and adds it as layers; its notes show here afterwards.

import { useEffect, useRef, useState } from "react";
import { useCtl } from "../store";
import { useDismiss } from "./fields";
import { FigmaLogo, Icon } from "./icons";

const FIGMA_LINK = /^https:\/\/([\w-]+\.)?figma\.com\/(file|design|proto|board)\/[A-Za-z0-9]+/;

export function FigmaDialog() {
  const ctl = useCtl();
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(true);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<string[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => ctl.store.set({ figmaOpen: false });
  useDismiss(ref, () => !busy && close());

  useEffect(() => {
    let live = true;
    ctl.api
      .figmaStatus()
      .then((s) => live && setSaved(s.tokenSaved))
      .catch(() => live && setSaved(false));
    return () => {
      live = false;
    };
  }, [ctl]);

  const linkOk = FIGMA_LINK.test(url.trim());
  const needToken = saved === false;
  const ready = linkOk && (!needToken || token.trim().length > 10) && !busy && saved !== null;

  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const warnings = await ctl.importFigma({ url: url.trim(), token: needToken ? token.trim() : undefined, remember: needToken ? remember : undefined });
      if (warnings.length) setNotes(warnings);
      else {
        close();
        ctl.notice("Imported from Figma.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The import did not work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="de-modal-back">
      <div ref={ref} className="de-pop de-modal" role="dialog" aria-label="Import from Figma">
        <h3 className="de-modal-title">
          <span className="de-modal-mark">
            <FigmaLogo size={20} />
          </span>
          Import from Figma
        </h3>
        {notes ? (
          <>
            <p className="de-quiet">The layers are in. Some things came across differently:</p>
            <ul className="de-notes">
              {notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
            <div className="de-modal-foot">
              <span className="de-spacer" />
              <button type="button" className="de-btn is-dark" onClick={close}>
                <Icon name="check" size={14} />
                Done
              </button>
            </div>
          </>
        ) : (
          <form
            className="de-form"
            onSubmit={(e) => {
              e.preventDefault();
              void go();
            }}
          >
            <label className="de-field">
              <span className="de-field-label">
                <FigmaLogo size={13} /> Figma link
              </span>
              <input className="de-input" autoFocus placeholder="https://www.figma.com/design/…" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
              <small className="de-quiet">A link to a file, or to one frame (right-click it in Figma, Copy link to selection).</small>
            </label>
            {needToken && (
              <>
                <label className="de-field">
                  <span className="de-field-label">
                    <Icon name="lock" size={13} /> Personal access token
                  </span>
                  <input className="de-input" type="password" autoComplete="off" placeholder="figd_…" value={token} onChange={(e) => setToken(e.target.value)} spellCheck={false} />
                  <small className="de-quiet">Make one at figma.com → Settings → Security → Personal access tokens, with read-only access to file content.</small>
                </label>
                <label className="de-check">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Remember on this Mac
                </label>
              </>
            )}
            {saved && (
              <p className="de-quiet">
                A token is saved on this Mac.{" "}
                <button
                  type="button"
                  className="de-link"
                  onClick={() =>
                    void ctl.api
                      .forgetFigmaToken()
                      .then(() => setSaved(false))
                      .catch((e: unknown) => setError(e instanceof Error ? e.message : "It could not be forgotten."))
                  }
                >
                  <Icon name="trash" size={12} /> Forget it
                </button>
              </p>
            )}
            {error && (
              <p className="de-error" role="alert">
                {error}
              </p>
            )}
            <div className="de-modal-foot">
              <span className="de-quiet">
                <Icon name="layers" size={14} /> Frames come in as layers on this page
              </span>
              <span className="de-spacer" />
              <button type="button" className="de-btn" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="de-btn is-dark" disabled={!ready}>
                <Icon name="upload" size={14} />
                {busy ? "Importing…" : "Import"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
