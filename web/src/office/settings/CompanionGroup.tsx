// Settings > Companion: what macOS must allow (PermissionList), the on switch with the first-run consent, the hotkeys, the harness for the
// brain, "Keep the brain ready", "Read browser windows", the deny list, and "Delete my companion
// data". It talks to the backend only (`/companion/*`); the Mac app reads the same settings and
// starts or stops the listening (the keys, the mic, the panel).

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAgentStore } from "../agents/agentStore";
import { hubStore } from "../hub/hubStore";
import {
  type BrainOptions,
  brainEffortChoices,
  brainModelChoices,
  acceptAndEnable,
  addDeny,
  CONSENT_COPY,
  type CompanionPatch,
  type CompanionWire,
  companionApi,
  HOTKEY_NOTE,
  HOTKEY2_CHOICES,
  isDefaultDeny,
  needsConsent,
  PROACTIVE_APPS,
  removeDeny,
  setEnabled,
  setComputerUse,
  toggleProactive,
} from "./companion";
import { send, subscribe } from "../../shared/bridge";
import { PermissionList } from "./PermissionList";
import "./settings.css";

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </div>
  );
}

function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange(next: boolean): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="set-switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function Consent({ onAccept, onDecline, busy }: { onAccept(): void; onDecline(): void; busy: boolean }) {
  const c = CONSENT_COPY;
  return (
    <section className="set-panel" role="dialog" aria-label={c.title}>
      <header>
        <h4>{c.title}</h4>
      </header>
      <p>{c.reads}</p>
      <p>{c.when}</p>
      <p>{c.leaves}</p>
      <ol>
        {c.calls.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <p>{c.terms}</p>
      <p>{c.never}</p>
      <p>{c.off}</p>
      <div className="set-actions">
        <button type="button" className="apps-btn is-go" disabled={busy} onClick={onAccept}>
          {c.accept}
        </button>
        <button type="button" className="apps-btn" disabled={busy} onClick={onDecline}>
          {c.decline}
        </button>
      </div>
    </section>
  );
}

export function CompanionGroup() {
  const source = hubStore.source();
  const api = useMemo(() => (source ? companionApi(source.request) : null), [source]);
  const { harnesses } = useAgentStore();
  const [s, setS] = useState<CompanionWire | null>(null);
  const [failed, setFailed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [app, setApp] = useState("");
  const [brain, setBrain] = useState<BrainOptions | null>(null);

  useEffect(() => {
    setFailed(false);
    api?.get().then(setS, () => setFailed(true));
  }, [api]);

  // What the brain's harness offers, again whenever the harness changes.
  const brainHarness = s?.harness;
  useEffect(() => {
    if (!api || brainHarness === undefined) return;
    let live = true;
    api.brainOptions(brainHarness).then((o) => live && setBrain(o), () => live && setBrain(null));
    return () => {
      live = false;
    };
  }, [api, brainHarness]);

  // The Mac app tells the page when its confirm for "Let Polly use my Mac" ends.
  useEffect(
    () => subscribe((m) => m.type === "companion.settings.changed" && void api?.get().then(setS, () => {})),
    [api],
  );
  const run = useCallback(
    async (job: () => Promise<CompanionWire>, done = "") => {
      setBusy(true);
      try {
        setS(await job());
        setNote(done);
      } catch (e) {
        setNote(e instanceof Error && e.message ? e.message : "Could not save. Is the backend running?");
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  if (!api || failed) {
    return (
      <section className="set-group" aria-label="Companion">
        <h3>Companion</h3>
        <p className="set-help is-warn">Companion settings need the Polly app and its backend. They are not available in the demo.</p>
        <PermissionList />
      </section>
    );
  }
  if (!s) return null;

  const patch = (p: CompanionPatch, done = "Saved.") => void run(() => api.patch(p), done);
  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      const r = await setEnabled(api, s, on);
      setS(r.settings);
      setConsent(r.needsConsent);
      setNote("");
    } catch (e) {
      setNote(e instanceof Error && e.message ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };
  const installed = harnesses.filter((h) => h.installed);

  return (
    <section className="set-group" aria-label="Companion">
      <h3>Companion</h3>
      <PermissionList />
      {consent && needsConsent(s) ? (
        <Consent
          busy={busy}
          onDecline={() => setConsent(false)}
          onAccept={() =>
            void run(async () => {
              const next = await acceptAndEnable(api, s);
              setConsent(false);
              return next;
            }, "Polly is on.")
          }
        />
      ) : (
        <section className="set-panel">
          <Row label="Polly in the notch" hint="Hold Control + Fn to talk. Off means nothing is read, heard or sent.">
            <Switch on={s.enabled} label="Companion on" disabled={busy} onChange={(on) => void toggle(on)} />
          </Row>
          <p className="set-help">{HOTKEY_NOTE}</p>
          <Row label="Second hotkey" hint="For keyboards with no Fn key.">
            <select value={s.hotkey2} disabled={busy} aria-label="Second hotkey" onChange={(e) => patch({ hotkey2: e.target.value })}>
              {HOTKEY2_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Hands-free" hint="Press the hotkey once to start and again to stop, instead of holding.">
            <Switch on={s.handsFree} label="Hands-free" disabled={busy} onChange={(on) => patch({ handsFree: on })} />
          </Row>
          <Row label="Harness for the brain" hint="Polly's brain thinks on this coding agent: every question, lesson, look at your screen and task. Polly's voice only carries the words.">
            <select value={s.harness} disabled={busy} aria-label="Harness for the brain" onChange={(e) => patch({ harness: e.target.value })}>
              <option value="">The office's harness</option>
              {installed.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </Row>
          {brain && (
            <>
              <Row label="Brain model" hint={brain.models === null ? `${brain.harnessName} lists its models once it has run. Until then: the recommended pick or its default.` : "A bigger model draws better lessons and answers more carefully, and takes longer."}>
                <select value={s.brainModel} disabled={busy} aria-label="Brain model" onChange={(e) => patch({ brainModel: e.target.value })}>
                  {brainModelChoices(brain, s.brainModel).map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Row>
              {(brain.efforts.length > 0 || s.brainEffort) && (
                <Row label="Brain effort" hint="How long the brain thinks before it answers or draws.">
                  <select value={s.brainEffort} disabled={busy} aria-label="Brain effort" onChange={(e) => patch({ brainEffort: e.target.value })}>
                    {brainEffortChoices(brain, s.brainEffort).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </Row>
              )}
            </>
          )}
          <Row label="Keep the brain ready" hint="Starts the brain ahead of your first ask. Faster, and it uses your harness's quota sooner.">
            <Switch on={s.warmBrain} label="Keep the brain ready" disabled={busy} onChange={(on) => patch({ warmBrain: on })} />
          </Row>
          <Row label="Let Polly use my Mac" hint="Lets Polly open apps, click, type and press keys for you, in the app you are using. It asks before it sends, posts, buys, deletes or signs in, and never types into password fields. Esc stops it.">
            <Switch on={s.computerUse} label="Let Polly use my Mac" disabled={busy} onChange={(on) => void run(() => setComputerUse(api, on, send), on ? "Check the confirm window from Polly." : "Saved.")} />
          </Row>
          <Row label="Read browser windows" hint="Also read browsers other than Safari, Chrome, Edge and Brave. Private windows are not detected in them.">
            <Switch on={s.browsers} label="Read browser windows" disabled={busy} onChange={(on) => patch({ browsers: on })} />
          </Row>

          <header>
            <h4>Suggestions</h4>
          </header>
          {PROACTIVE_APPS.map((a) => (
            <Row key={a.id} label={a.name} hint={`Off until you turn it on. Polly reads: ${a.plain}`}>
              <Switch on={s.proactiveApps.includes(a.id)} label={`Suggestions in ${a.name}`} disabled={busy} onChange={(on) => patch({ proactiveApps: toggleProactive(s.proactiveApps, a.id, on) })} />
            </Row>
          ))}

          <header>
            <h4>Never read these apps</h4>
          </header>
          <ul className="set-deny" aria-label="Apps Polly never reads">
            {s.denyApps.map((name) => (
              <li key={name}>
                <span>{name}</span>
                <button type="button" className="apps-btn" disabled={busy} aria-label={`Remove ${name}`} onClick={() => patch({ denyApps: removeDeny(s.denyApps, name) })}>
                  {isDefaultDeny(name) ? "Allow" : "Remove"}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="hub-field"
            onSubmit={(e) => {
              e.preventDefault();
              const next = addDeny(s.denyApps, app);
              setApp("");
              if (next.length !== s.denyApps.length) patch({ denyApps: next });
            }}
          >
            <label>
              Add an app by its name or bundle id
              <input value={app} spellCheck={false} placeholder="com.apple.Notes" onChange={(e) => setApp(e.target.value)} />
            </label>
            <div className="set-actions">
              <button type="submit" className="apps-btn is-go" disabled={busy || !app.trim()}>
                Add
              </button>
            </div>
          </form>

          <header>
            <h4>Your data</h4>
          </header>
          <p className="set-help">Deletes the companion's settings, conversations and brain. Polly turns off and asks again before it turns on.</p>
          <div className="set-actions">
            {confirmDelete ? (
              <>
                <button
                  type="button"
                  className="apps-btn is-danger"
                  disabled={busy}
                  onClick={() => {
                    setConfirmDelete(false);
                    void run(() => api.deleteData(), "Deleted.");
                  }}
                >
                  Yes, delete it
                </button>
                <button type="button" className="apps-btn" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button type="button" className="apps-btn is-danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
                Delete my companion data
              </button>
            )}
          </div>
        </section>
      )}
      <p className="set-state" role="status">
        {note}
      </p>
    </section>
  );
}
