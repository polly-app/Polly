// Sharing the office, in three places:
// - `TogetherSection`: the tablet's Settings tab. Invite people, join with a code, see who is
//   here, leave.
// - `JoinPrompt`: a page opened from an invite link (`?join=<code>`, a browser guest) asks for a
//   name straight away, then joins.
// - `PresenceChip`: a small status line on screen while in an office (and while reconnecting).

import { useEffect, useState } from "react";
import { cleanName, formatCode, parseCode } from "../../shared/net";
import { useCharacterState } from "../characters/store";
import { serverUrl } from "./config";
import { clearError, createOffice, ERROR_TEXT, join, leave, savedName, usePresence } from "./session";
import "./multiplayer.css";

const linkFor = (code: string) => `${serverUrl()}/join/${formatCode(code)}`;

function copy(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="mp-copy">
      <span className="mp-copy-label">{label}</span>
      <code className="mp-copy-value">{value}</code>
      <button
        type="button"
        className="hub-option"
        onClick={() => {
          copy(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function TogetherSection() {
  const p = usePresence();
  const { user } = useCharacterState();
  const [name, setName] = useState(savedName);
  const [codeText, setCodeText] = useState("");
  const [note, setNote] = useState("");
  const look = { avatar: user.avatar };
  const nameOk = cleanName(name) !== null;
  const inOffice = p.status === "connecting" || p.status === "live" || p.status === "reconnecting";

  if (inOffice && p.code) {
    return (
      <section className="mp-section">
        <h3>Together</h3>
        <p>
          {p.status === "live"
            ? p.people.length === 0
              ? "You're in a shared office. Send the link so others can walk in."
              : `You're in a shared office with ${p.people.length} ${p.people.length === 1 ? "other person" : "other people"}.`
            : p.status === "reconnecting"
              ? "Connection lost. Reconnecting…"
              : "Joining…"}
        </p>
        <CopyRow label="Link" value={linkFor(p.code)} />
        <CopyRow label="Code" value={formatCode(p.code)} />
        {p.people.length > 0 && (
          <ul className="mp-people">
            {p.people.map((x) => (
              <li key={x.id}>{x.name}</li>
            ))}
          </ul>
        )}
        {p.error && <p className="hub-error">{p.error}</p>}
        <div className="hub-options">
          <button type="button" className="hub-option is-deny" onClick={leave}>
            Leave
          </button>
        </div>
        <p className="mp-small">Your agents stay yours: nobody else sees them, and nothing about them is sent.</p>
      </section>
    );
  }

  return (
    <section className="mp-section">
      <h3>Together</h3>
      <p>Invite people to walk around this office with you. They can join from the Polly app or from a browser.</p>
      <form className="hub-field" onSubmit={(e) => e.preventDefault()}>
        <label>
          Your name
          <input value={name} maxLength={40} placeholder="What others see over your head" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="hub-options">
          <button type="button" className="hub-option is-allow" disabled={!nameOk || p.status === "creating"} onClick={() => void createOffice(name, look)}>
            {p.status === "creating" ? "Making the office…" : "Invite people"}
          </button>
        </div>
        <label>
          Join with a code or link
          <input value={codeText} spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" onChange={(e) => setCodeText(e.target.value)} />
        </label>
        <div className="hub-options">
          <button
            type="submit"
            className="hub-option"
            disabled={!nameOk || !codeText.trim()}
            onClick={() => {
              const code = parseCode(codeText);
              if (!code) return setNote(ERROR_TEXT["bad-code"]);
              setNote("");
              join(code, name, look);
            }}
          >
            Join
          </button>
        </div>
      </form>
      {(note || p.error) && (
        <p className="hub-error" onClick={clearError}>
          {note || p.error}
        </p>
      )}
    </section>
  );
}

/** The code in the page's own address (`?join=`), once. */
const linkCode = (() => {
  try {
    const raw = new URLSearchParams(location.search).get("join");
    return raw ? parseCode(raw) : null;
  } catch {
    return null;
  }
})();

/** Set once the link's office has been entered (or the prompt waved off): Leave must not bring it back. */
let promptDone = false;

export function JoinPrompt() {
  const p = usePresence();
  const { user } = useCharacterState();
  const [name, setName] = useState(savedName);
  const [, setDismissed] = useState(false);
  if (p.status === "live" && p.code === linkCode) promptDone = true;
  if (!linkCode || promptDone || p.status === "live" || p.status === "reconnecting") return null;
  const busy = p.status === "connecting";
  return (
    <div className="mp-join" role="dialog" aria-label="Join the office">
      <form
        className="mp-join-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (cleanName(name)) join(linkCode, name, { avatar: user.avatar });
        }}
      >
        <h2>Join the office</h2>
        <p>You've been invited to walk around a Polly office. Pick the name others will see.</p>
        <input autoFocus value={name} maxLength={40} placeholder="Your name" onChange={(e) => setName(e.target.value)} />
        {p.error && <p className="mp-join-error">{p.error}</p>}
        <div className="mp-join-actions">
          <button
            type="button"
            onClick={() => {
              promptDone = true;
              setDismissed(true);
            }}
          >
            Just look around
          </button>
          <button type="submit" className="is-primary" disabled={!cleanName(name) || busy}>
            {busy ? "Joining…" : "Join"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function PresenceChip() {
  const p = usePresence();
  const [, tick] = useState(0);
  useEffect(() => {
    if (p.status !== "reconnecting") return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [p.status]);
  if (p.status !== "live" && p.status !== "reconnecting" && p.status !== "connecting") return null;
  const count = p.people.length + 1;
  return (
    <div className="mp-chip" data-status={p.status}>
      <span className="mp-chip-dot" />
      {p.status === "live" ? `Shared office · ${count} here` : p.status === "connecting" ? "Joining…" : "Reconnecting…"}
    </div>
  );
}
