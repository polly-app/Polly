// Access: who can use what. People down the side with their faces, apps across. One tap gives
// read access, a tap on the level changes it, the cross removes it. Every change is saved at
// once and works from the agent's very next request; a removal can be undone.

import { useEffect, useRef } from "react";
import { useAgentAvatars } from "../hub/avatars";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { type AccessCell, type AccessRow, accessRows, cellLabel, LEVEL_LABEL, SCOPE_LABEL } from "./accessRows";
import { AppIcon } from "./appIcons";
import { appsStore, useApps } from "./appsStore";
import { appsUi } from "./appsUi";
import type { App, Level, Subject } from "./types";
import "./apps.css";

const other = (level: Level): Level => (level === "read" ? "write" : "read");

function Cell({ row, cell, app, busy }: { row: AccessRow; cell: AccessCell; app: App; busy: boolean }) {
  const subject: Subject = { kind: row.kind, id: row.id };
  // A team's default lasts as long as the team; a person's own access is theirs to keep.
  const scope = row.kind === "team" ? "project" : "always";
  const grant = cell.grant;
  const [latest] = cell.once;
  return (
    <td className="apps-cell" data-cell>
      <div className="apps-cell-main">
        {!grant ? (
          <button type="button" className="apps-grant is-none" disabled={busy} aria-label={`Give ${row.name} read access to ${app.name}`} onClick={() => void appsStore.addGrant(subject, app.slug, "read", scope)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        ) : cell.inherited ? (
          <button
            type="button"
            className="apps-grant is-team"
            data-level={grant.level}
            disabled={busy}
            title={`${cellLabel(row, cell, app.name)}. Tap to give ${row.name} access of their own.`}
            aria-label={`${cellLabel(row, cell, app.name)}. Give ${row.name} access of their own.`}
            onClick={() => void appsStore.addGrant(subject, app.slug, grant.level, "always")}
          >
            {LEVEL_LABEL[grant.level]}
            <small>From the team</small>
          </button>
        ) : (
          <>
            <button
              type="button"
              className="apps-grant"
              data-level={grant.level}
              disabled={busy}
              title={`${cellLabel(row, cell, app.name)}. Tap to change to ${LEVEL_LABEL[other(grant.level)].toLowerCase()}.`}
              aria-label={`${cellLabel(row, cell, app.name)}. Change to ${LEVEL_LABEL[other(grant.level)].toLowerCase()}.`}
              onClick={() => void appsStore.addGrant(subject, app.slug, other(grant.level), grant.scope)}
            >
              {LEVEL_LABEL[grant.level]}
              <small>{row.kind === "team" ? "Team default" : SCOPE_LABEL[grant.scope]}</small>
            </button>
            <button type="button" className="apps-remove" data-remove disabled={busy} aria-label={`Remove ${row.name}'s access to ${app.name}`} title="Remove" onClick={() => void appsStore.removeGrant(grant)}>
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </button>
          </>
        )}
      </div>
      {latest && (
        <span className="apps-once" title={latest.summary}>
          {latest.usedAt ? "Once, used" : "Once, waiting"}
          {cell.once.length > 1 && ` +${cell.once.length - 1}`}
          {!latest.usedAt && (
            <button type="button" className="apps-once-remove" aria-label={`Take back the one-time yes for ${row.name} in ${app.name}`} onClick={() => void appsStore.removeOnce(latest)}>
              <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </span>
      )}
    </td>
  );
}

export function AccessScreen() {
  const apps = useApps();
  const { data, status } = useHub();
  const avatarOf = useAgentAvatars();
  const back = useRef<HTMLButtonElement>(null);
  const offline = status.source === "fake" || apps.status === "offline";
  const groups = accessRows(data.agents, apps.teams, apps.apps, apps.grants, apps.once);
  const nameOf = (subject: Subject) => groups.flatMap((g) => g.rows).find((r) => r.kind === subject.kind && r.id === subject.id)?.name ?? "them";
  const appName = (slug: string) => apps.apps.find((a) => a.slug === slug)?.name ?? slug;

  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    // Leaving the screen also leaves the offer to undo behind.
    return () => void appsStore.forgetRemoved();
  }, []);

  return (
    <div className="apps-access" data-apps-keys="access">
      <header className="apps-access-head">
        <button ref={back} type="button" className="apps-btn" onClick={() => appsUi.closeAccess()}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Settings <kbd className="hub-kbd">Esc</kbd>
        </button>
        <div>
          <h2 className="apps-access-title">Who can use what</h2>
          <p>A change here works from that agent's very next request. Sending and deleting always ask you first, whatever is set here.</p>
        </div>
      </header>

      {offline ? (
        <p className="hub-empty">Polly's backend is not running here, so there is no access to show.</p>
      ) : apps.status === "error" ? (
        <div className="apps-note is-bad" role="alert">
          <span>{apps.error}</span>
          <button type="button" className="apps-btn" onClick={() => appsStore.retry()}>
            Try again
          </button>
        </div>
      ) : apps.status !== "ready" ? (
        <p className="hub-empty" aria-busy="true">
          Reading who can use what…
        </p>
      ) : groups.length === 0 ? (
        <p className="hub-empty">Nobody works here yet. Ask the Chief of Staff to hire someone, then come back to say what they may use.</p>
      ) : (
        <div className="apps-table-wrap">
          <table className="apps-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="apps-sr">Person or team</span>
                </th>
                {apps.apps.map((app) => (
                  <th key={app.slug} scope="col" data-linked={app.state === "linked"}>
                    <span className="apps-col">
                      <AppIcon slug={app.slug} name={app.name} size="sm" />
                      {app.name}
                    </span>
                    {app.state !== "linked" && <span className="apps-col-off">Not connected</span>}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.id || "alone"}>
                {group.title && (
                  <tr className="apps-group">
                    <th colSpan={apps.apps.length + 1} scope="colgroup">
                      {group.title}
                    </th>
                  </tr>
                )}
                {group.rows.map((row) => (
                  <tr key={`${row.kind}:${row.id}`} className="apps-person" data-kind={row.kind}>
                    <th scope="row">
                      <span className="apps-who">
                        {row.agent ? <Face avatar={avatarOf(row.agent)} size="md" /> : <TeamMark />}
                        <span className="apps-who-text">
                          <span className="apps-who-name">{row.name}</span>
                          {row.note && <span className="apps-who-note">{row.note}</span>}
                        </span>
                      </span>
                    </th>
                    {row.cells.map((cell, i) => (
                      <Cell key={cell.app} row={row} cell={cell} app={apps.apps[i]} busy={!!apps.busy[`${row.id}:${cell.app}`] || (!!cell.grant && !!apps.busy[cell.grant.id])} />
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <footer className="apps-access-foot">
        <div className="apps-undo" role="status" aria-live="polite">
          {apps.notice ? (
            <span className="apps-undo-bad">{apps.notice}</span>
          ) : apps.removed ? (
            <>
              <span>
                Removed {nameOf(apps.removed.subject)}'s access to {appName(apps.removed.app)}.
              </span>
              <button type="button" className="apps-btn" onClick={() => void appsStore.undoRemove()}>
                Undo
              </button>
            </>
          ) : null}
        </div>
        <p className="hub-keys">
          <span>
            <kbd className="hub-kbd">↑</kbd>
            <kbd className="hub-kbd">↓</kbd>
            <kbd className="hub-kbd">←</kbd>
            <kbd className="hub-kbd">→</kbd> move
          </span>
          <span>
            <kbd className="hub-kbd">↵</kbd> give or change
          </span>
          <span>
            <kbd className="hub-kbd">⌫</kbd> remove
          </span>
        </p>
      </footer>
    </div>
  );
}

function TeamMark() {
  return (
    <span className="apps-team-mark" aria-hidden>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="9" r="3.2" />
        <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M15.5 6.2a3 3 0 010 5.6M17.5 14.8c1.7.6 2.7 2 3 4.2" />
      </svg>
    </span>
  );
}
