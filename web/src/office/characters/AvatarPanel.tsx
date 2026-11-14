// "Your character" picker, overlaid on the 3D view: choose who you are. Agents get random
// characters (never yours), so the only agent control here is reshuffling the demo team.

import { useState } from "react";
import { INSTALLED_AVATARS, thumbUrl } from "./catalog";
import { characterStore, focusCharacters, useCharacterState } from "./store";
import "./panel.css";

export function AvatarPanel() {
  const { user, agentSalt } = useCharacterState();
  const [open, setOpen] = useState(true);

  if (!open) {
    return (
      <button className="ap-fab" onClick={() => setOpen(true)}>
        Your character
      </button>
    );
  }

  return (
    <aside className="ap-panel" aria-label="Character picker">
      <header>
        <h2>Your character</h2>
        <button className="ap-icon" onClick={() => setOpen(false)} aria-label="Close character picker">×</button>
      </header>

      <section>
        <div className="ap-grid">
          {INSTALLED_AVATARS.map((a) => (
            <button
              key={a.id}
              className={`ap-thumb${a.id === user.avatar ? " is-on" : ""}`}
              onClick={() => characterStore.updateUser({ avatar: a.id })}
              title={a.label}
            >
              <img src={thumbUrl(a.id)} alt={a.label} />
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      </section>

      <footer>
        <button className="ap-primary" onClick={focusCharacters}>Meet your team</button>
        <button onClick={() => characterStore.update({ agentSalt: agentSalt + 1 })}>Reshuffle agents</button>
      </footer>
    </aside>
  );
}
