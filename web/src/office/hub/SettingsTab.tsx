// Settings: the voice key and model. The key goes to the backend, which stores it in the user's
// app-support folder; it is never sent back to this page.

import { useEffect, useState } from "react";
import { AccessScreen } from "../apps/AccessScreen";
import { useAccessOpen } from "../apps/appsUi";
import { ConnectedApps } from "../apps/ConnectedApps";
import type { VoiceSettings } from "./contract";
import { hubStore, useHub } from "./hubStore";

export function SettingsTab() {
  const { status } = useHub();
  const [voice, setVoice] = useState<VoiceSettings | null>(null);
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [note, setNote] = useState("");
  const source = hubStore.source();
  const accessOpen = useAccessOpen();

  useEffect(() => {
    source?.voiceSettings().then(
      (v) => {
        setVoice(v);
        setModel(v.model);
        setVoiceName(v.voiceName);
      },
      () => setNote("Could not read the voice settings."),
    );
  }, [source]);

  const save = async (update: { apiKey?: string; model?: string; voiceName?: string }) => {
    if (!source) return;
    try {
      setVoice(await source.saveVoiceSettings(update));
      setKey("");
      setNote("Saved.");
    } catch {
      setNote("Could not save. Is the backend running?");
    }
  };

  if (accessOpen) return <AccessScreen />;
  return (
    <div className="hub-settings">
      <section>
        <h3>Voice</h3>
        <p>
          Talking with your agents uses Google's Gemini Live API. Paste a Gemini API key here. It is stored on this Mac in your Polly
          app-support folder and is never shown again.
        </p>
        {status.source === "fake" && <p className="hub-error">This is the built-in demo: there is no backend to keep a key or carry a voice call.</p>}
        <form
          className="hub-field"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ apiKey: key.trim(), model: model.trim(), voiceName: voiceName.trim() });
          }}
        >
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
          <label>
            Live model
            <input value={model} spellCheck={false} onChange={(e) => setModel(e.target.value)} />
          </label>
          <label>
            Voice
            <input value={voiceName} spellCheck={false} onChange={(e) => setVoiceName(e.target.value)} />
          </label>
          <div className="hub-options">
            <button type="submit" className="hub-option is-allow" disabled={!key.trim() && model === voice?.model && voiceName === voice?.voiceName}>
              Save
            </button>
            {voice?.hasKey && voice.source === "file" && (
              <button type="button" className="hub-option is-deny" onClick={() => void save({ apiKey: "" })}>
                Forget the key
              </button>
            )}
          </div>
        </form>
        <p className="hub-settings-state">
          {voice === null
            ? ""
            : voice.hasKey
              ? voice.source === "env"
                ? "A key is set in the environment. It wins over a key saved here."
                : "A key is set."
              : "No key yet. The microphone buttons stay off until one is set."}{" "}
          {note}
        </p>
      </section>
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
        </p>
      </section>
    </div>
  );
}
