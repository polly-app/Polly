// The office setup's companion step: Polly in the notch. A small notch that plays a question and
// its answer (with the guide's ring drawing itself on a pretend app), what the companion can do,
// the switch with its first-run consent, and what macOS must allow. Turning it on and allowing
// permissions take effect at once, like the harness; everything stays changeable in Settings.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PixelCanvas } from "../../overlay/notch/PixelCanvas";
import { drawGlyph, drawMascot, GLYPH, MASCOT } from "../../overlay/notch/pixels";
import type { Phase } from "../../overlay/notch/reducer";
import { hubStore } from "../hub/hubStore";
import { PermissionList } from "../settings/PermissionList";
import { acceptAndEnable, CONSENT_COPY, type CompanionWire, companionApi, needsConsent } from "../settings/companion";

// --- The notch, playing one ask --------------------------------------------------------------

type Beat = { phase: Phase; word: string; ms: number };
const BEATS: Beat[] = [
  { phase: "listening", word: "Listening", ms: 2600 },
  { phase: "thinking", word: "Thinking", ms: 1500 },
  { phase: "speaking", word: "Speaking", ms: 4200 },
];
const ASK = "Where do I add reverb to this track?";
const ANSWER = "Open the mixer, pick an empty slot, and choose Reverb. I've circled it for you.";

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function useBeat(): number {
  const [i, setI] = useState(() => (reducedMotion() ? 2 : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    const t = setTimeout(() => setI((n) => (n + 1) % BEATS.length), BEATS[i].ms);
    return () => clearTimeout(t);
  }, [i]);
  return i;
}

/** The demo: a strip of a Mac's screen with the notch, the island out of it, and an app under it. */
export function NotchDemo() {
  const i = useBeat();
  const { phase, word } = BEATS[i];
  const level = () => 0.35 + 0.3 * Math.abs(Math.sin(performance.now() / 210));
  return (
    <div className="onb-cp-demo" data-phase={phase} aria-hidden="true">
      <div className="onb-cp-screen">
        <div className="onb-cp-island">
          <div className="onb-cp-bar">
            <PixelCanvas className="onb-cp-mascot" w={MASCOT.w} h={MASCOT.h} cell={2} fps={12} running tag={phase} draw={(p, t) => drawMascot(p, phase, t)} />
            <span className="onb-cp-gap" />
            <span className="onb-cp-word" key={word}>
              {word}
            </span>
            <PixelCanvas className="onb-cp-glyph" w={GLYPH.w} h={GLYPH.h} cell={2} fps={16} running tag={phase} draw={(p, t) => drawGlyph(p, phase, t, level())} />
          </div>
          <div className="onb-cp-body">
            <p className="onb-cp-you" key={`a${i === 0}`}>
              {ASK}
            </p>
            {phase === "speaking" && <p className="onb-cp-polly">{ANSWER}</p>}
          </div>
        </div>
        <div className="onb-cp-app">
          <span className="onb-cp-app-top">
            <i />
            <i />
            <i />
          </span>
          <span className="onb-cp-tracks">
            {[0.7, 0.45, 0.85, 0.3].map((w, n) => (
              <span key={n} className="onb-cp-track">
                <b style={{ width: `${w * 100}%` }} />
              </span>
            ))}
          </span>
          <span className="onb-cp-slots">
            {["Slot 1", "Slot 2", "Reverb", "Slot 4"].map((s) => (
              <span key={s} className={s === "Reverb" ? "onb-cp-slot is-target" : "onb-cp-slot"}>
                {s}
                {s === "Reverb" && phase === "speaking" && (
                  <>
                    <svg className="onb-cp-mark" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <ellipse className="onb-cp-ring" cx="50" cy="50" rx="48" ry="46" pathLength={1} />
                    </svg>
                    <span className="onb-cp-chip">Mixer slot</span>
                  </>
                )}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

// --- What it does -----------------------------------------------------------------------------

const CAN: { title: string; line: string; d: string }[] = [
  { title: "Ask about your screen", line: "Hold Control + Fn in any app and just talk.", d: "M4 6.5h16v9H9l-4 3v-3H4z" },
  { title: "Shows you where", line: "Draws rings and arrows on the app you're in.", d: "M5 19L19 5 M19 5h-7 M19 5v7" },
  { title: "Explains in 3D", line: "Builds a model you can turn, step by step.", d: "M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5" },
  { title: "Does it for you", line: "Clicks and types, and asks before it sends.", d: "M6 3.5l12 6-5 1.7-1.7 5z M12.5 11.5l5 5" },
];

// --- The step ---------------------------------------------------------------------------------

/** `onState`: whether the companion is on now (null: unknown, no backend). */
export function CompanionStep({ onState }: { onState(on: boolean | null): void }) {
  useEffect(() => void hubStore.start(), []);
  const kind = useSyncExternalStore(hubStore.subscribe, () => hubStore.get().status.source);
  const source = kind === "backend" ? hubStore.source() : null;
  const api = useMemo(() => (source ? companionApi(source.request) : null), [source]);
  const [s, setS] = useState<CompanionWire | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!api) return;
    api.get().then(setS, () => setS(null));
  }, [api]);
  useEffect(() => onState(s ? s.enabled : null), [s, onState]);

  const turn = async (on: boolean) => {
    if (!api || !s) return;
    if (on && needsConsent(s)) return setConsent(true);
    setBusy(true);
    setProblem("");
    try {
      setS(on ? await acceptAndEnable(api, s) : await api.patch({ enabled: false }));
      setConsent(false);
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : "That was not saved. Is Polly's backend running?");
    } finally {
      setBusy(false);
    }
  };
  const c = CONSENT_COPY;

  return (
    <div className="onb-body">
      <NotchDemo />

      <ul className="onb-cp-can">
        {CAN.map((x) => (
          <li key={x.title}>
            <span className="onb-cp-can-ico">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={x.d} />
              </svg>
            </span>
            <span>
              <b>{x.title}</b>
              <small>{x.line}</small>
            </span>
          </li>
        ))}
      </ul>

      {!s ? (
        <p className="onb-note">{api ? "Asking Polly's backend…" : "Polly in the notch runs in the Mac app. Turn it on there, in Settings › Companion."}</p>
      ) : consent ? (
        <section className="onb-cp-consent" aria-label={c.title}>
          <b>{c.title}</b>
          <p>
            {c.reads} {c.when}
          </p>
          <p>{c.leaves}</p>
          <ol>
            {c.calls.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
          <p>
            {c.never} {c.off}
          </p>
          <span className="onb-cp-consent-go">
            <button type="button" className="onb-btn is-quiet" disabled={busy} onClick={() => setConsent(false)}>
              {c.decline}
            </button>
            <button type="button" className="onb-btn is-go" disabled={busy} onClick={() => void turn(true)}>
              {c.accept}
            </button>
          </span>
        </section>
      ) : (
        <div className="onb-cp-switch" data-on={s.enabled || undefined}>
          <span>
            <b>{s.enabled ? "Polly is on in your notch" : "Turn on Polly in the notch"}</b>
            <small>{s.enabled ? "Hold Control + Fn anywhere and ask. Let go when you're done." : "Off means nothing is read, heard or sent. You can turn it off any time from the menu bar."}</small>
          </span>
          <button type="button" className={s.enabled ? "onb-btn is-soft" : "onb-btn is-go"} disabled={busy} onClick={() => void turn(!s.enabled)}>
            {s.enabled ? "Turn off" : "Turn on"}
          </button>
        </div>
      )}
      {problem && <p className="onb-note is-bad">{problem}</p>}

      <PermissionList compact />

      <p className="onb-fine">Hotkeys, suggestions, the apps Polly never reads and letting it use your Mac are in Settings › Companion.</p>
    </div>
  );
}
