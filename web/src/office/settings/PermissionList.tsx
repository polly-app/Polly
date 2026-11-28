// The companion's macOS permissions as a list: what each lets Polly do, whether it is allowed, and
// a button that shows the system prompt or opens the right pane of System Settings. Used in
// Settings › Companion and in the office setup's companion step. The states come from the Mac app
// (macPermissions.ts); outside it the list explains, with no buttons.

import { askLabel, macPermissions, missing, PERMISSIONS, type PermKind, useMacPermissions } from "./macPermissions";
import "./permissions.css";

const PATHS: Record<PermKind, string> = {
  microphone: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z M5.5 11a6.5 6.5 0 0 0 13 0 M12 17.5V21 M8.5 21h7",
  inputMonitoring: "M3.5 7h17v10h-17z M7 10.5h.01 M10.5 10.5h.01 M14 10.5h.01 M17 10.5h.01 M8 14h8",
  accessibility: "M5 3.5l13 6.5-5.5 1.8L10.7 17.5z M13.5 12.5l4.5 4.5",
  screenRecording: "M3.5 5h17v11h-17z M9 20h6 M12 16v4 M12 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
};

function Glyph({ kind }: { kind: PermKind }) {
  return (
    <svg className="perm-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[kind]} />
    </svg>
  );
}

function Tick() {
  return (
    <svg className="perm-tick" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

export function PermissionList({ compact = false }: { compact?: boolean }) {
  const { native, perms, asking } = useMacPermissions();
  const left = perms ? missing(perms) : [];
  const needed = perms ? missing(perms, "required") : [];

  return (
    <section className={`perm${compact ? " is-compact" : ""}`} aria-label="What macOS needs to allow">
      <header className="perm-head">
        <span>
          <b>What macOS needs to allow</b>
          <small>
            {!native
              ? "Open Polly's Mac app to allow these. It checks them for you."
              : !perms
                ? "Checking…"
                : left.length === 0
                  ? "Everything is allowed. Hold Control + Fn and ask."
                  : needed.length
                    ? `Polly can't hear you until ${needed.map((p) => p.name).join(" and ")} ${needed.length === 1 ? "is" : "are"} allowed.`
                    : "Polly works now. Allow the rest for guides and screenshots."}
          </small>
        </span>
        {native && perms && left.length > 0 && (
          <button type="button" className="perm-again" onClick={macPermissions.refresh}>
            Check again
          </button>
        )}
      </header>
      <ul className="perm-list">
        {PERMISSIONS.map((p) => {
          const state = perms?.[p.kind];
          const ok = state === "granted";
          return (
            <li key={p.kind} className="perm-row" data-state={state ?? "unknown"}>
              <span className="perm-tile">
                <Glyph kind={p.kind} />
              </span>
              <span className="perm-text">
                <b>
                  {p.name}
                  {p.required && !ok && <em>Needed</em>}
                </b>
                <small>{p.does}</small>
                {state && !ok && (
                  <small className="perm-without">
                    {p.without}
                    {p.note && ` ${p.note}`}
                  </small>
                )}
              </span>
              {ok ? (
                <span className="perm-ok">
                  <Tick />
                  Allowed
                </span>
              ) : (
                state && (
                  <button type="button" className={`perm-btn${p.required ? " is-go" : ""}`} disabled={asking === p.kind} onClick={() => macPermissions.request(p.kind)}>
                    {asking === p.kind ? "Waiting…" : askLabel(state)}
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
      {native && perms && left.length > 0 && <p className="perm-fine">Each one opens macOS's own prompt or its pane in System Settings. Turn on Polly there, then come back.</p>}
    </section>
  );
}
