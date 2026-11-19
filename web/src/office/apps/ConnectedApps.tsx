// Settings, "Connected apps": link and unlink the outside apps agents may work in, and the
// Composio key. Signing in happens on the app's own page in the user's browser; this page only
// starts it and shows when it is done.

import { useState } from "react";
import { createPortal } from "react-dom";
import { isNative } from "../../shared/bridge";
import { useHub } from "../hub/hubStore";
import { peopleWithAccess } from "./accessRows";
import { AppIcon } from "./appIcons";
import { appsStore, type AppsState, useApps } from "./appsStore";
import { AccessScreen } from "./AccessScreen";
import { appsUi, useAccessOpen } from "./appsUi";
import { appLine, keyLine, STATE_LABEL } from "./askText";
import type { App } from "./types";
import "./apps.css";

/** Copies text, in the app's web view and in a browser. Resolves false when neither way works. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  }
}

/** The sign-in page's two ways out: open it, or copy its address. Shown while an app is linking. */
export function SignInLinks({ app }: { app: App }) {
  const [copied, setCopied] = useState(false);
  if (!app.linkUrl) return null;
  const url = app.linkUrl;
  const open = () => {
    // A browser may open a page from a click. Inside the app only the backend can, so ask it again.
    if (isNative()) void appsStore.link(app.slug);
    else window.open(url, "_blank", "noopener");
  };
  return (
    <>
      <button type="button" className="apps-btn" onClick={open}>
        {app.opened ? "Open it again" : "Open the sign-in page"}
      </button>
      <button type="button" className="apps-btn" onClick={() => void copyText(url).then(setCopied)}>
        {copied ? "Copied" : "Copy link"}
      </button>
    </>
  );
}

/** What can be done with an app right now: connect, finish signing in, retry, or disconnect (asked twice). */
export function AppActions({ app, people, canLink, busy }: { app: App; people: number; canLink: boolean; busy: boolean }) {
  const [confirming, setConfirming] = useState(false);
  if (app.state === "linked") {
    return confirming ? (
      <div className="apps-confirm">
        <p>
          Disconnect {app.name}? {people === 0 ? "Nobody has access to it yet." : people === 1 ? "One person loses access to it." : `${people} people lose access to it.`}
        </p>
        <div className="apps-row-actions">
          <button
            type="button"
            className="apps-btn is-danger"
            disabled={busy}
            onClick={() => {
              setConfirming(false);
              void appsStore.unlink(app.slug);
            }}
          >
            Disconnect
          </button>
          <button type="button" className="apps-btn" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </div>
      </div>
    ) : (
      <div className="apps-row-actions">
        <button type="button" className="apps-btn" disabled={busy} aria-label={`Disconnect ${app.name}`} onClick={() => setConfirming(true)}>
          {busy ? "Disconnecting…" : "Disconnect"}
        </button>
      </div>
    );
  }
  return (
    <div className="apps-row-actions">
      {app.state === "not_linked" && (
        <button
          type="button"
          className="apps-btn is-go"
          disabled={busy || !canLink}
          title={canLink ? undefined : "Add a Composio key first"}
          onClick={() => void appsStore.link(app.slug)}
        >
          {busy ? "Starting…" : `Connect ${app.name}`}
        </button>
      )}
      {app.state === "linking" && (
        <>
          <SignInLinks app={app} />
          <button type="button" className="apps-btn" disabled={busy} aria-label={`Cancel connecting ${app.name}`} onClick={() => void appsStore.cancelLink(app.slug)}>
            Cancel
          </button>
        </>
      )}
      {app.state === "error" && (
        <>
          <button type="button" className="apps-btn is-go" disabled={busy || !canLink} onClick={() => void appsStore.link(app.slug)}>
            {busy ? "Starting…" : "Try again"}
          </button>
          <button type="button" className="apps-btn" disabled={busy} aria-label={`Dismiss the ${app.name} error`} onClick={() => void appsStore.cancelLink(app.slug)}>
            Dismiss
          </button>
        </>
      )}
    </div>
  );
}

function AppRow({ app, people, canLink, busy }: { app: App; people: number; canLink: boolean; busy: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="apps-row" data-state={app.state}>
      <AppIcon slug={app.slug} name={app.name} />
      <div className="apps-row-text">
        <span className="apps-row-name">
          {app.name}
          <span className="apps-pill" data-state={app.state}>
            {STATE_LABEL[app.state]}
          </span>
        </span>
        <span className="apps-row-line">
          {confirming ? `Disconnect ${app.name}? ${people === 0 ? "Nobody has access to it yet." : people === 1 ? "One person loses access to it." : `${people} people lose access to it.`}` : appLine(app)}
        </span>
      </div>
      <div className="apps-row-actions">
        {app.state === "linked" &&
          (confirming ? (
            <>
              <button
                type="button"
                className="apps-btn is-danger"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  void appsStore.unlink(app.slug);
                }}
              >
                Disconnect
              </button>
              <button type="button" className="apps-btn" onClick={() => setConfirming(false)}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" className="apps-btn" disabled={busy} aria-label={`Disconnect ${app.name}`} onClick={() => setConfirming(true)}>
              {busy ? "Disconnecting…" : "Disconnect"}
            </button>
          ))}
        {app.state === "not_linked" && (
          <button
            type="button"
            className="apps-btn is-go"
            disabled={busy || !canLink}
            aria-label={`Connect ${app.name}`}
            title={canLink ? undefined : "Add a Composio key first"}
            onClick={() => void appsStore.link(app.slug)}
          >
            {busy ? "Starting…" : "Connect"}
          </button>
        )}
        {app.state === "linking" && (
          <>
            <SignInLinks app={app} />
            <button type="button" className="apps-btn" disabled={busy} aria-label={`Cancel connecting ${app.name}`} onClick={() => void appsStore.cancelLink(app.slug)}>
              Cancel
            </button>
          </>
        )}
        {app.state === "error" && (
          <>
            <button type="button" className="apps-btn is-go" disabled={busy || !canLink} aria-label={`Try connecting ${app.name} again`} onClick={() => void appsStore.link(app.slug)}>
              {busy ? "Starting…" : "Try again"}
            </button>
            <button type="button" className="apps-btn" disabled={busy} aria-label={`Dismiss the ${app.name} error`} onClick={() => void appsStore.cancelLink(app.slug)}>
              Dismiss
            </button>
          </>
        )}
      </div>
    </li>
  );
}

export function KeyField({ apps }: { apps: AppsState }) {
  const [key, setKey] = useState("");
  const [note, setNote] = useState("");
  const settings = apps.settings;
  if (!settings || settings.fake) return <p className="apps-key-line">{keyLine(settings)}</p>;
  const save = async (value: string) => {
    const saved = await appsStore.saveKey(value);
    if (!saved) return setNote("");
    setKey("");
    setNote(value ? "Saved." : "Forgotten.");
  };
  return (
    <form
      className="hub-field apps-key"
      onSubmit={(e) => {
        e.preventDefault();
        if (key.trim()) void save(key.trim());
      }}
    >
      {!settings.hasKey && (
        <ol className="apps-steps">
          <li>
            Make a free account at <b>composio.dev</b> and copy your API key from its dashboard.
          </li>
          <li>Paste it below. It is stored on this Mac in your Polly app-support folder and is never shown again.</li>
        </ol>
      )}
      <label>
        Composio API key
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          placeholder={settings.hasKey ? "A key is set. Paste a new one to replace it." : "Paste your key"}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      <div className="apps-key-actions">
        <button type="submit" className="apps-btn is-go" disabled={!key.trim() || !!apps.busy.key}>
          {apps.busy.key ? "Saving…" : "Save key"}
        </button>
        {settings.hasKey && settings.source === "file" && (
          <button type="button" className="apps-btn is-danger" disabled={!!apps.busy.key} onClick={() => void save("")}>
            Forget the key
          </button>
        )}
        <span className="apps-key-line" role="status">
          {keyLine(settings)} {note}
        </span>
      </div>
    </form>
  );
}

/** The Access screen over the whole Settings tab: put in the tablet's body, next to the settings,
 *  which apps.css hides while it is there. */
export function AccessLayer({ anchor }: { anchor: HTMLElement | null }) {
  const body = anchor?.closest(".hub-body");
  return body ? createPortal(<AccessScreen />, body) : null;
}

export function ConnectedApps() {
  const apps = useApps();
  const accessOpen = useAccessOpen();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { data, status } = useHub();
  const offline = status.source === "fake" || apps.status === "offline";
  const loading = !offline && (apps.status === "idle" || apps.status === "loading");
  const canLink = !!apps.settings?.hasKey;
  const linked = apps.apps.filter((a) => a.state === "linked").length;

  return (
    <section ref={setAnchor} className="apps-section" data-apps-keys="settings" aria-labelledby="apps-title">
      {accessOpen && <AccessLayer anchor={anchor} />}
      <header className="apps-head">
        <h3 id="apps-title">Connected apps</h3>
        {apps.status === "ready" && !offline && (
          <button type="button" className="apps-btn apps-access-open" onClick={() => appsUi.openAccess()}>
            Who can use what
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </header>
      <p>
        Link the apps your agents may work in. You sign in on the app's own page in your browser, so Polly never sees your password. An agent asks before it
        uses an app, and every time before it sends or deletes anything.
      </p>

      {offline ? (
        <p className="apps-note">
          {status.source === "fake"
            ? "This is the built-in demo: there is no backend here to link an app or keep a key. Open Polly's app to connect your apps."
            : "Polly's backend is not answering, so the apps cannot be shown. This fills in by itself when it is back."}
        </p>
      ) : loading ? (
        <ul className="apps-list" aria-busy="true" aria-label="Loading your apps">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="apps-row is-ghost" />
          ))}
        </ul>
      ) : apps.status === "error" ? (
        <div className="apps-note is-bad" role="alert">
          <span>{apps.error}</span>
          <button type="button" className="apps-btn" onClick={() => appsStore.retry()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {!canLink && <p className="apps-note is-warn">Add a Composio key to connect an app. Everything else in Polly works without one.</p>}
          {/* With no key yet, the key comes first: nothing below it can be used until it is set. */}
          {!canLink && <KeyField apps={apps} />}
          <ul className="apps-list" aria-label={`Apps, ${linked} connected`}>
            {apps.apps.map((app) => (
              <AppRow key={app.slug} app={app} people={peopleWithAccess(data.agents, apps.grants, app.slug)} canLink={canLink} busy={!!apps.busy[app.slug]} />
            ))}
          </ul>
          {apps.notice && (
            <p className="apps-note is-bad" role="alert">
              {apps.notice}
            </p>
          )}
          {canLink && <KeyField apps={apps} />}
        </>
      )}
    </section>
  );
}
