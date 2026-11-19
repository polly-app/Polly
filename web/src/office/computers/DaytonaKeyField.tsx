// Settings: the Daytona key that gives agents a computer. Like the voice key, it goes to the
// backend, which stores it in the user's app-support folder; it is never sent back to this page.

import { useEffect, useState } from "react";
import { useHub } from "../hub/hubStore";
import { sayWhy } from "./computerApi";
import { computerStore, useComputers } from "./computerStore";
import type { DaytonaKeyStatus } from "./types";

/** `bare`: just the form and its status line, for a panel that has its own title. */
export function DaytonaKeyField({ bare = false }: { bare?: boolean } = {}) {
  const hub = useHub();
  const { link, online } = useComputers();
  const [status, setStatus] = useState<DaytonaKeyStatus | null>(null);
  const [key, setKey] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const demo = hub.status.source === "fake" || link === "demo";

  useEffect(() => computerStore.start(), []);
  useEffect(() => {
    if (demo || link !== "backend") return;
    computerStore
      .api()
      ?.keyStatus()
      .then(setStatus, () => setNote("Could not read the computer settings."));
  }, [demo, link, online]);

  const save = async (apiKey: string) => {
    const api = computerStore.api();
    if (!api || saving) return;
    setSaving(true);
    try {
      setStatus(await api.saveKey(apiKey));
      setKey("");
      setNote(apiKey ? "Saved." : "Forgotten.");
    } catch (error) {
      setNote(sayWhy(error));
    } finally {
      setSaving(false);
    }
  };

  const Wrap = bare ? "div" : "section";
  return (
    <Wrap className={bare ? "dt-key" : undefined}>
      {!bare && <h3>Computers</h3>}
      <p>
        {bare ? "" : "Each agent can have its own computer: a private Daytona sandbox with a browser you can watch and take over. "}
        Paste a Daytona API key here (from app.daytona.io, under Keys). It is stored on this Mac in your Polly app-support folder and is never shown again.
      </p>
      {demo && <p className="hub-error">This is the built-in demo: there is no backend to keep a key or run a computer.</p>}
      <form
        className="hub-field"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) void save(key.trim());
        }}
      >
        <label>
          Daytona API key
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            disabled={demo}
            placeholder={status?.hasKey && status.source !== "fake" ? "A key is set. Paste a new one to replace it." : "Paste your key"}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <div className="hub-options">
          <button type="submit" className="hub-option is-allow" disabled={demo || saving || !key.trim()}>
            {saving ? "Saving…" : "Save"}
          </button>
          {status?.source === "file" && (
            <button type="button" className="hub-option is-deny" disabled={saving} onClick={() => void save("")}>
              Forget the key
            </button>
          )}
        </div>
      </form>
      <p className="hub-settings-state" role="status">
        {status === null
          ? ""
          : status.source === "fake"
            ? "Polly is using a pretend computer (POLLY_SANDBOX_FAKE), so no key is needed."
            : status.source === "env"
              ? "A key is set in the environment. It wins over a key saved here."
              : status.hasKey
                ? "A key is set."
                : "No key yet. Agents cannot start a computer until one is set."}{" "}
        {note}
      </p>
    </Wrap>
  );
}
