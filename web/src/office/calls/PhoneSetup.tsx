// Setting up phone calls: the user's ElevenLabs key (the voice), their Twilio number (the line),
// and their own phone (test calls, taking a call over). Both services bill the user's own
// accounts. Shown in Settings › Phone, and inside a call card that waits for setup (`compact`).
// Keys go to the backend, which keeps them in the Keychain; they never come back to this page.

import { useEffect, useRef, useState } from "react";
import { callsStore, useCalls } from "./callsStore";
import { CallLive } from "./CallCard";
import { GLYPH, Glyph, sayNumber } from "./look";
import type { PhoneSetup as Setup, SetupUpdate, Voice } from "./types";
import "./calls.css";

const ELEVEN_KEYS = "https://elevenlabs.io/app/settings/api-keys";
const TWILIO_CONSOLE = "https://console.twilio.com/";

type Draft = {
  key: string;
  sid: string;
  token: string;
  from: string;
  mine: string;
  name: string;
  language: string;
};

const draftOf = (s: Setup | null): Draft => ({
  key: "",
  sid: s?.twilioSid ?? "",
  token: "",
  from: sayNumber(s?.fromNumber ?? ""),
  mine: sayNumber(s?.myNumber ?? ""),
  name: s?.callerName ?? "",
  language: s?.language ?? "en",
});

/** What changed against the saved setup: only that is sent. */
function changes(d: Draft, s: Setup | null): SetupUpdate {
  const out: SetupUpdate = {};
  if (d.key.trim()) out.elevenlabsKey = d.key.trim();
  if (d.token.trim()) out.twilioToken = d.token.trim();
  if (d.sid.trim() !== (s?.twilioSid ?? "")) out.twilioSid = d.sid.trim();
  if (d.from.trim() !== (s?.fromNumber ?? "") && d.from.trim() !== sayNumber(s?.fromNumber ?? "")) out.fromNumber = d.from.trim();
  if (d.mine.trim() !== (s?.myNumber ?? "") && d.mine.trim() !== sayNumber(s?.myNumber ?? "")) out.myNumber = d.mine.trim();
  if (d.name.trim() !== (s?.callerName ?? "")) out.callerName = d.name.trim();
  if (d.language !== (s?.language ?? "en")) out.language = d.language;
  return out;
}

export function setupStatus(s: Setup | null): { word: string; tone: "good" | "warn" | "muted"; ready: boolean } {
  if (!s) return { word: "Checking", tone: "muted", ready: false };
  if (s.ready) return { word: s.source === "fake" ? "Stand-in" : "Ready", tone: "good", ready: true };
  if (s.problem) return { word: "Needs attention", tone: "warn", ready: false };
  if (!s.hasKey) return { word: "Needs a key", tone: "warn", ready: false };
  return { word: "Needs a number", tone: "warn", ready: false };
}

/** One step of the setup: a number, what it is, and whether it is done. */
function Step({ n, title, done, about, children }: { n: number; title: string; done: boolean; about: string; children: React.ReactNode }) {
  return (
    <section className="ps-step" data-done={done || undefined}>
      <header className="ps-step-head">
        <span className="ps-step-n" aria-hidden>
          {done ? <Glyph d={GLYPH.check} size={12} /> : n}
        </span>
        <span>
          <b>{title}</b>
          <small>{about}</small>
        </span>
      </header>
      <div className="ps-step-body">{children}</div>
    </section>
  );
}

export function PhoneSetup({ compact = false, demo = false }: { compact?: boolean; demo?: boolean }) {
  const { setup, link, voices, voicesError, calls } = useCalls();
  const [draft, setDraft] = useState<Draft>(() => draftOf(setup));
  const [busy, setBusy] = useState<"" | "save" | "test" | "forget" | "voice">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [testId, setTestId] = useState("");
  const synced = useRef("");
  useEffect(() => callsStore.start(), []);
  // The saved setup fills the form when it first arrives and after each save.
  useEffect(() => {
    const stamp = JSON.stringify(setup);
    if (setup && stamp !== synced.current) {
      synced.current = stamp;
      setDraft(draftOf(setup));
    }
  }, [setup]);
  useEffect(() => {
    if (setup?.hasKey && voices === null) void callsStore.loadVoices();
  }, [setup?.hasKey, voices]);

  if (demo || link === "demo") {
    return <p className="set-help">This is the built-in demo: there is no backend here to make calls. Open Polly's app to set up calling.</p>;
  }
  if (!setup) return <p className="set-help">Checking the setup…</p>;

  const pending = changes(draft, setup);
  const dirty = Object.keys(pending).length > 0;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const save = async (body: SetupUpdate = pending, done = "Saved.") => {
    setBusy("save");
    setError("");
    setNote("");
    const why = await callsStore.saveSetup(body);
    setBusy("");
    if (why) setError(why);
    else {
      setNote(done);
      setDraft((d) => ({ ...d, key: "", token: "" }));
    }
  };
  const pickVoice = async (v: Voice) => {
    setBusy("voice");
    setError("");
    const why = await callsStore.saveSetup({ voiceId: v.id, voiceName: v.name });
    setBusy("");
    if (why) setError(why);
  };
  const test = async () => {
    setBusy("test");
    setError("");
    const why = await callsStore.test();
    setBusy("");
    if (why) setError(why);
    else {
      const latest = Object.values(callsStore.get().calls)
        .filter((c) => c.test)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest) setTestId(latest.id);
    }
  };
  const testCall = testId ? calls[testId] : undefined;
  const fake = setup.source === "fake";

  return (
    <form
      className="ps"
      data-compact={compact || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) void save();
      }}
    >
      {fake && <p className="ps-note">Stand-in phone: calls are played from a script on this Mac. Nothing is dialled and nothing is billed.</p>}

      <Step n={1} title="Voice" done={setup.agentReady} about="ElevenLabs speaks and listens on the call. Billed to your ElevenLabs account, per minute.">
        <label className="ps-field">
          <span>
            ElevenLabs API key
            <a href={ELEVEN_KEYS} target="_blank" rel="noreferrer">
              Get a key
            </a>
          </span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft.key}
            placeholder={setup.hasKey ? "Saved. Paste a new one to replace it." : "sk_…"}
            onChange={(e) => set({ key: e.target.value })}
          />
        </label>
        {setup.hasKey && (
          <>
            <div className="ps-two">
              <label className="ps-field">
                <span>Calls are made for</span>
                <input value={draft.name} placeholder="Your name" onChange={(e) => set({ name: e.target.value })} />
              </label>
              <label className="ps-field">
                <span>Usual language</span>
                <select value={draft.language} onChange={(e) => set({ language: e.target.value })}>
                  {Object.entries(setup.languages).map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <VoicePicker voices={voices} error={voicesError} chosen={setup.voiceId} busy={busy === "voice"} onPick={(v) => void pickVoice(v)} compact={compact} />
          </>
        )}
      </Step>

      <Step
        n={2}
        title="Phone line"
        done={setup.numberReady}
        about="A Twilio number to call from. Polly adds it to your ElevenLabs account. Twilio bills the minutes."
      >
        <div className="ps-two">
          <label className="ps-field">
            <span>
              Account SID
              <a href={TWILIO_CONSOLE} target="_blank" rel="noreferrer">
                Console
              </a>
            </span>
            <input value={draft.sid} spellCheck={false} placeholder="AC…" onChange={(e) => set({ sid: e.target.value })} />
          </label>
          <label className="ps-field">
            <span>Auth token</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft.token}
              placeholder={setup.hasTwilioToken ? "Saved. Paste a new one to replace it." : "From the console's home page"}
              onChange={(e) => set({ token: e.target.value })}
            />
          </label>
        </div>
        <label className="ps-field">
          <span>Number to call from</span>
          <input value={draft.from} spellCheck={false} placeholder="+1 415 555 0100" onChange={(e) => set({ from: e.target.value })} />
        </label>
        {!compact && (
          <p className="ps-hint">
            Calling numbers in India: an Indian Twilio number needs a registered Indian business. A number from another country works for calls to India; people
            will see that country's code.
          </p>
        )}
      </Step>

      <Step n={3} title="Your phone" done={!!setup.myNumber} about="For a test call, for taking a call over, and as the callback number when you allow it.">
        <label className="ps-field">
          <span>Your number</span>
          <input value={draft.mine} spellCheck={false} placeholder="+91 98765 43210" onChange={(e) => set({ mine: e.target.value })} />
        </label>
      </Step>

      {(error || setup.problem) && (
        <p className="ps-error" role="alert">
          {error || setup.problem}
        </p>
      )}

      <footer className="ps-foot">
        <span className="ps-said" role="status">
          {busy === "save" ? "Setting up your ElevenLabs account…" : note && !dirty ? note : setup.ready ? `Calls go out from ${sayNumber(setup.fromNumber)}.` : ""}
        </span>
        {!compact && setup.hasKey && (
          <button
            type="button"
            className="ps-btn"
            data-kind="quiet"
            disabled={busy !== ""}
            onClick={() => {
              setBusy("forget");
              void callsStore.forgetSetup().then((why) => {
                setBusy("");
                setError(why);
                setNote(why ? "" : "Forgotten.");
              });
            }}
          >
            Forget all
          </button>
        )}
        {setup.ready && setup.myNumber && !compact && (
          <button type="button" className="ps-btn" disabled={busy !== "" || dirty} onClick={() => void test()}>
            {busy === "test" ? "Calling…" : "Call my phone"}
          </button>
        )}
        <button type="submit" className="ps-btn" data-kind="primary" disabled={!dirty || busy !== ""}>
          {busy === "save" ? "Saving…" : compact ? "Save and continue" : "Save"}
        </button>
      </footer>

      {testCall && (
        <div className="ps-test">
          <CallLive call={testCall} compact />
        </div>
      )}
      {!compact && (
        <p className="ps-foot-note">
          <Glyph d={GLYPH.lock} />
          Keys stay in your Mac's Keychain. Every call an agent wants to make waits for you to approve it.
        </p>
      )}
    </form>
  );
}

/** The voices in the user's ElevenLabs account: pick one, hear its sample. */
function VoicePicker({
  voices,
  error,
  chosen,
  busy,
  onPick,
  compact,
}: {
  voices: Voice[] | null;
  error: string;
  chosen: string;
  busy: boolean;
  onPick(v: Voice): void;
  compact: boolean;
}) {
  const [playing, setPlaying] = useState("");
  const [open, setOpen] = useState(!chosen);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const play = (v: Voice) => {
    audio.current?.pause();
    if (playing === v.id || !v.preview) {
      setPlaying("");
      return;
    }
    const a = new Audio(v.preview);
    audio.current = a;
    a.onended = () => setPlaying("");
    void a.play().then(
      () => setPlaying(v.id),
      () => setPlaying(""),
    );
  };
  if (error) return <p className="ps-error">{error}</p>;
  if (!voices) return <p className="ps-hint">Loading your voices…</p>;
  const current = voices.find((v) => v.id === chosen);
  return (
    <div className="ps-voices">
      <button type="button" className="ps-voice-current" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>
          <small>Voice</small>
          <b>{current?.name ?? (chosen ? "Chosen voice" : "ElevenLabs' default")}</b>
          {current?.about && <em>{current.about}</em>}
        </span>
        <span className="ps-chevron" data-open={open || undefined}>
          <Glyph d={GLYPH.chevron} />
        </span>
      </button>
      {open && (
        <ul className="ps-voice-list" data-compact={compact || undefined}>
          {voices.map((v) => (
            <li key={v.id} data-on={v.id === chosen || undefined}>
              <button type="button" className="ps-voice-pick" disabled={busy} onClick={() => onPick(v)}>
                <b>{v.name}</b>
                {v.about && <small>{v.about}</small>}
                {v.id === chosen && (
                  <span className="ps-voice-on">
                    <Glyph d={GLYPH.check} size={12} />
                  </span>
                )}
              </button>
              {v.preview && (
                <button type="button" className="ps-voice-play" aria-label={playing === v.id ? `Stop ${v.name}` : `Hear ${v.name}`} onClick={() => play(v)}>
                  <Glyph d={playing === v.id ? GLYPH.stop : GLYPH.play} size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
