// Voice settings: where Gemini Live runs (a Gemini API key, or the user's Google Cloud project),
// the model and the voice. A key goes to the backend, which stores it in the user's app-support
// folder; it is never sent back to this page.

import { useCallback, useEffect, useState } from "react";
import type { VoiceProvider, VoiceSettings, VoiceSettingsUpdate } from "../hub/contract";
import { hubStore } from "../hub/hubStore";

const PROVIDER_LABEL: Record<VoiceProvider, string> = { gemini: "Gemini API key", vertex: "Google Cloud" };

export type VoiceState = {
  voice: VoiceSettings | null;
  /** Could not be read. */
  failed: boolean;
  note: string;
  save(update: VoiceSettingsUpdate, done?: string): Promise<boolean>;
};

/** The voice settings, read once from the backend, and a way to save them. */
export function useVoiceSettings(): VoiceState {
  const source = hubStore.source();
  const [voice, setVoice] = useState<VoiceSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    source?.voiceSettings().then(setVoice, () => setFailed(true));
  }, [source]);
  const save = useCallback(
    async (update: VoiceSettingsUpdate, done = "Saved.") => {
      if (!source) return false;
      try {
        setVoice(await source.saveVoiceSettings(update));
        setNote(done);
        return true;
      } catch {
        setNote("Could not save. Is the backend running?");
        return false;
      }
    },
    [source],
  );
  return { voice, failed, note, save };
}

/** Whether voice can be used, in a word, and in a sentence. */
export function voiceStatus(voice: VoiceSettings | null): { ready: boolean; word: string; line: string } {
  if (voice === null) return { ready: false, word: "Checking", line: "" };
  if (voice.provider === "vertex") {
    if (!voice.project) return { ready: false, word: "Set up", line: "No project yet. The microphone buttons stay off until one is set." };
    if (!voice.signedIn) return { ready: false, word: "Sign in", line: "Not signed in to Google Cloud on this Mac. Run the command above in Terminal, then come back." };
    return { ready: true, word: "Ready", line: `Ready. Voice is billed to ${voice.project}.` };
  }
  if (!voice.hasKey) return { ready: false, word: "Needs a key", line: "No key yet. The microphone buttons stay off until one is set." };
  return { ready: true, word: "Ready", line: voice.source === "env" ? "A key is set in the environment. It wins over a key saved here." : "A key is set." };
}

export function VoiceForm({ state, demo }: { state: VoiceState; demo: boolean }) {
  const { voice, save, note } = state;
  const provider: VoiceProvider = voice?.provider ?? "gemini";
  const [key, setKey] = useState("");
  const [project, setProject] = useState("");
  const [location, setLocation] = useState("");
  const [model, setModel] = useState("");
  const [voiceName, setVoiceName] = useState("");
  useEffect(() => {
    if (!voice) return;
    setModel(voice.model);
    setVoiceName(voice.voiceName);
    setProject(voice.project ?? "");
    setLocation(voice.location ?? "");
  }, [voice]);

  const unchanged =
    model === voice?.model &&
    voiceName === voice?.voiceName &&
    (provider === "vertex" ? project === (voice?.project ?? "") && location === (voice?.location ?? "") : !key.trim());

  return (
    <>
      {demo && <p className="hub-error">This is the built-in demo: there is no backend to keep a key or carry a voice call.</p>}
      <div className="set-seg" role="radiogroup" aria-label="Where voice runs">
        {(Object.keys(PROVIDER_LABEL) as VoiceProvider[]).map((p) => (
          <button key={p} type="button" role="radio" aria-checked={provider === p} disabled={demo} onClick={() => provider !== p && void save({ provider: p }, "")}>
            {PROVIDER_LABEL[p]}
          </button>
        ))}
      </div>
      <form
        className="hub-field"
        onSubmit={(e) => {
          e.preventDefault();
          const common = { model: model.trim(), voiceName: voiceName.trim() };
          void save(provider === "vertex" ? { ...common, project: project.trim(), location: location.trim() } : { ...common, apiKey: key.trim() || undefined }).then(
            (ok) => ok && setKey(""),
          );
        }}
      >
        {provider === "vertex" ? (
          <>
            <p className="set-help">
              Uses your Google Cloud credits. Sign in once in Terminal with <code>gcloud auth application-default login</code>, using the account that owns the
              project. No key is stored.
            </p>
            <label>
              Project id
              <input value={project} spellCheck={false} disabled={demo} placeholder="my-project-123456" onChange={(e) => setProject(e.target.value)} />
            </label>
            <label>
              Location
              <input value={location} spellCheck={false} disabled={demo} placeholder="us-central1" onChange={(e) => setLocation(e.target.value)} />
            </label>
          </>
        ) : (
          <label>
            Gemini API key
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              disabled={demo}
              value={key}
              placeholder={voice?.hasKey ? "A key is set. Paste a new one to replace it." : "Paste your key"}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
        )}
        <div className="set-two">
          <label>
            Live model
            <input value={model} spellCheck={false} disabled={demo} onChange={(e) => setModel(e.target.value)} />
          </label>
          <label>
            Voice
            <input value={voiceName} spellCheck={false} disabled={demo} onChange={(e) => setVoiceName(e.target.value)} />
          </label>
        </div>
        <div className="set-actions">
          <button type="submit" className="apps-btn is-go" disabled={demo || unchanged}>
            Save
          </button>
          {provider === "gemini" && voice?.hasKey && voice.source === "file" && (
            <button type="button" className="apps-btn is-danger" onClick={() => void save({ apiKey: "" }, "Forgotten.")}>
              Forget the key
            </button>
          )}
        </div>
      </form>
      <p className="set-state" role="status">
        {voiceStatus(voice).line} {note}
      </p>
    </>
  );
}
