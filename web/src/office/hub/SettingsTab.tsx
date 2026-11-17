// Settings: where voice runs, its key or project, and the model. A key goes to the backend, which
// stores it in the user's app-support folder; it is never sent back to this page.

import { useEffect, useState } from "react";
import { DaytonaKeyField } from "../computers/DaytonaKeyField";
import { ConnectedApps } from "../apps/ConnectedApps";
import { TogetherSection } from "../multiplayer/InvitePane";
import type { VoiceProvider, VoiceSettings, VoiceSettingsUpdate } from "./contract";
import { hubStore, useHub } from "./hubStore";

const PROVIDER_LABEL: Record<VoiceProvider, string> = { gemini: "Gemini API key", vertex: "Google Cloud" };

function stateLine(voice: VoiceSettings | null, provider: VoiceProvider): string {
  if (voice === null) return "";
  if (provider === "vertex") {
    if (!voice.project) return "No project yet. The microphone buttons stay off until one is set.";
    if (!voice.signedIn) return "Not signed in to Google Cloud on this Mac. Run the command above in Terminal, then come back.";
    return `Ready. Voice is billed to ${voice.project}.`;
  }
  if (!voice.hasKey) return "No key yet. The microphone buttons stay off until one is set.";
  return voice.source === "env" ? "A key is set in the environment. It wins over a key saved here." : "A key is set.";
}

export function SettingsTab() {
  const { status } = useHub();
  const [voice, setVoice] = useState<VoiceSettings | null>(null);
  const [key, setKey] = useState("");
  const [project, setProject] = useState("");
  const [location, setLocation] = useState("");
  const [model, setModel] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [note, setNote] = useState("");
  const source = hubStore.source();
  const provider: VoiceProvider = voice?.provider ?? "gemini";

  const show = (v: VoiceSettings) => {
    setVoice(v);
    setModel(v.model);
    setVoiceName(v.voiceName);
    setProject(v.project ?? "");
    setLocation(v.location ?? "");
  };

  useEffect(() => {
    source?.voiceSettings().then(show, () => setNote("Could not read the voice settings."));
  }, [source]);

  const save = async (update: VoiceSettingsUpdate, done = "Saved.") => {
    if (!source) return;
    try {
      show(await source.saveVoiceSettings(update));
      setKey("");
      setNote(done);
    } catch {
      setNote("Could not save. Is the backend running?");
    }
  };

  const unchanged =
    model === voice?.model &&
    voiceName === voice?.voiceName &&
    (provider === "vertex" ? project === (voice?.project ?? "") && location === (voice?.location ?? "") : !key.trim());

  return (
    <div className="hub-settings">
      <TogetherSection />
      <section>
        <h3>Voice</h3>
        <p>Talking with your agents uses Google's Gemini Live. Run it with a Gemini API key, or on your own Google Cloud project.</p>
        {status.source === "fake" && <p className="hub-error">This is the built-in demo: there is no backend to keep a key or carry a voice call.</p>}
        <div className="hub-options" role="radiogroup" aria-label="Where voice runs">
          {(Object.keys(PROVIDER_LABEL) as VoiceProvider[]).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={provider === p}
              className={`hub-option${provider === p ? " is-allow" : ""}`}
              onClick={() => provider !== p && void save({ provider: p }, "")}
            >
              {PROVIDER_LABEL[p]}
            </button>
          ))}
        </div>
        <form
          className="hub-field"
          onSubmit={(e) => {
            e.preventDefault();
            const common = { model: model.trim(), voiceName: voiceName.trim() };
            void save(provider === "vertex" ? { ...common, project: project.trim(), location: location.trim() } : { ...common, apiKey: key.trim() || undefined });
          }}
        >
          {provider === "vertex" ? (
            <>
              <p>
                Uses your Google Cloud credits. Sign in once in Terminal with <code>gcloud auth application-default login</code>, using the account
                that owns the project. No key is stored.
              </p>
              <label>
                Project id
                <input value={project} spellCheck={false} placeholder="my-project-123456" onChange={(e) => setProject(e.target.value)} />
              </label>
              <label>
                Location
                <input value={location} spellCheck={false} placeholder="us-central1" onChange={(e) => setLocation(e.target.value)} />
              </label>
            </>
          ) : (
            <label>
              Gemini API key
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                placeholder={voice?.hasKey ? "A key is set. Paste a new one to replace it." : "Paste your key"}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
          )}
          <label>
            Live model
            <input value={model} spellCheck={false} onChange={(e) => setModel(e.target.value)} />
          </label>
          <label>
            Voice
            <input value={voiceName} spellCheck={false} onChange={(e) => setVoiceName(e.target.value)} />
          </label>
          <div className="hub-options">
            <button type="submit" className="hub-option is-allow" disabled={unchanged}>
              Save
            </button>
            {provider === "gemini" && voice?.hasKey && voice.source === "file" && (
              <button type="button" className="hub-option is-deny" onClick={() => void save({ apiKey: "" })}>
                Forget the key
              </button>
            )}
          </div>
        </form>
        <p className="hub-settings-state">
          {stateLine(voice, provider)} {note}
        </p>
      </section>
      <DaytonaKeyField />
      <ConnectedApps />
      <section>
        <h3>Keys</h3>
        <p className="hub-keys">
          <span>
            <kbd className="hub-kbd">Tab</kbd> tablet
          </span>
          <span>
            <kbd className="hub-kbd">Esc</kbd> close
          </span>
          <span>
            <kbd className="hub-kbd">1</kbd>–<kbd className="hub-kbd">6</kbd> tabs
          </span>
          <span>
            <kbd className="hub-kbd">⌥</kbd>
            <kbd className="hub-kbd">1</kbd>–<kbd className="hub-kbd">6</kbd> tabs while typing
          </span>
          <span>
            <kbd className="hub-kbd">T</kbd> talk
          </span>
          <span>
            <kbd className="hub-kbd">G</kbd> go to who needs you next
          </span>
          <span>
            <kbd className="hub-kbd">M</kbd> map
          </span>
        </p>
      </section>
    </div>
  );
}
