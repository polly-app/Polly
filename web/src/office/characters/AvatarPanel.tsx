// "Your character" picker, opened from the HUD: choose who you walk around as. Agents get random
// characters (never yours), so the only agent control here is reshuffling them.

import { useEffect } from "react";
import { type AvatarEntry, INSTALLED_AVATARS, thumbUrl } from "./catalog";
import { characterStore, useCharacterState } from "./store";
import "./panel.css";

const GROUPS: { title: string; avatars: AvatarEntry[] }[] = [
  { title: "Business", avatars: INSTALLED_AVATARS.filter((a) => a.id.startsWith("Business_")) },
  { title: "Casual", avatars: INSTALLED_AVATARS.filter((a) => !a.id.startsWith("Business_")) },
];

export function AvatarPanel({ onClose }: { onClose: () => void }) {
  const { user, agentSalt } = useCharacterState();

  // Esc closes the picker. Capture phase, so it wins over the explore controls' own Esc.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  return (
    <aside className="ap-panel" aria-label="Character picker">
      <header>
        <h2>Your character</h2>
        <button type="button" className="ap-icon" tabIndex={-1} onClick={onClose} aria-label="Close character picker">
          ×
        </button>
      </header>

      {GROUPS.map((g) => (
        <section key={g.title}>
          <h3>{g.title}</h3>
          <div className="ap-grid">
            {g.avatars.map((a) => (
              <button
                key={a.id}
                type="button"
                tabIndex={-1}
                className={`ap-thumb${a.id === user.avatar ? " is-on" : ""}`}
                aria-pressed={a.id === user.avatar}
                onClick={() => characterStore.updateUser({ avatar: a.id })}
                title={a.label}
              >
                <img src={thumbUrl(a.id)} alt="" loading="lazy" />
                <span>{a.label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}

      <footer>
        <button type="button" tabIndex={-1} onClick={() => characterStore.update({ agentSalt: agentSalt + 1 })}>
          Reshuffle agents
        </button>
      </footer>
    </aside>
  );
}
