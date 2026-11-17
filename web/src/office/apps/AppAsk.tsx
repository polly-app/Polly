// An app ask in Needs you: which app, what kind of thing, exactly what (for a send or a delete,
// the content itself), and the answers. The answers are the approval's own options, so the
// tablet's keys work as for every other ask: A allows once, D denies, the arrows and Enter reach
// the rest. Until the ask's structure has loaded, the approval's plain text is shown.

import type { Approval } from "../hub/contract";
import { hubStore } from "../hub/hubStore";
import { AppIcon } from "./appIcons";
import { useApps } from "./appsStore";
import { CLASS_LABEL, explain, optionHint } from "./askText";
import { SignInLinks } from "./ConnectedApps";
import "./apps.css";

export function AppAskBody({ need, selected, optionIndex }: { need: Approval; selected: boolean; optionIndex: number }) {
  const apps = useApps();
  const ask = apps.asks[need.id];
  const app = ask ? apps.apps.find((a) => a.slug === ask.app) : undefined;
  const firstAllow = need.options.findIndex((o) => o.kind === "allow");
  const firstDeny = need.options.findIndex((o) => o.kind === "deny");
  const focused = need.options[Math.min(optionIndex, need.options.length - 1)];
  const waiting = !!ask && ask.kind === "connect" && (ask.connecting || app?.state === "linking");

  return (
    <div className="apps-ask">
      {ask ? (
        <>
          <p className="apps-ask-kind">
            <AppIcon slug={ask.app} name={ask.appName} size="sm" />
            <span className="apps-ask-app">{ask.appName}</span>
            <span className="apps-class" data-class={ask.kind === "connect" ? "connect" : ask.actionClass}>
              {ask.kind === "connect" ? "Not connected" : CLASS_LABEL[ask.actionClass]}
            </span>
            <span className="apps-ask-explain">{explain(ask)}</span>
          </p>
          {ask.fields.length > 0 && (
            <dl className="apps-fields">
              {ask.fields.map((f, i) => (
                <div key={i}>
                  <dt>{f.label}</dt>
                  <dd>{f.text}</dd>
                </div>
              ))}
            </dl>
          )}
          {waiting && (
            <p className="apps-ask-wait" role="status">
              <span className="apps-pulse" aria-hidden />
              <span>{app?.opened === false ? `Open the ${ask.appName} sign-in page to go on.` : `Waiting for you to finish signing in to ${ask.appName}. This goes on by itself.`}</span>
              {app && <SignInLinks app={app} />}
            </p>
          )}
          {ask.linkError && !waiting && (
            <p className="apps-note is-bad" role="alert">
              {ask.linkError} You can try again.
            </p>
          )}
        </>
      ) : (
        need.detail && <p className="apps-ask-plain">{need.detail}</p>
      )}

      <div className="hub-options">
        {need.options.map((o, k) => (
          <button
            key={o.id}
            type="button"
            tabIndex={-1}
            // One glossy button per card: the first yes (or "Connect now"). The wider yeses are quiet.
            className={`hub-option is-${o.kind}${o.kind === "other" ? " is-allow" : ""}${o.kind === "allow" && k !== firstAllow ? " apps-quiet" : ""}`}
            data-focused={selected && k === optionIndex}
            onClick={() => void hubStore.resolve(need.id, o.id)}
          >
            {o.kind === "other" && ask?.linkError && !waiting ? "Try again" : o.label}
            {selected && k === firstAllow && <kbd className="hub-kbd">A</kbd>}
            {selected && k === firstDeny && <kbd className="hub-kbd">D</kbd>}
            {selected && k === optionIndex && k !== firstAllow && k !== firstDeny && <kbd className="hub-kbd">↵</kbd>}
          </button>
        ))}
      </div>
      {ask && selected && focused && <p className="apps-ask-hint">{optionHint(ask, focused.id)}</p>}
    </div>
  );
}
