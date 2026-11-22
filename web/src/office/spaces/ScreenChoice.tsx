// What one space screen shows: Automatic (and what that is now), a space, or Nothing. The choice is
// kept by the backend and every surface follows it.

import { useState } from "react";
import { useSpaces, spacesStore } from "./spacesStore";
import type { ScreenPick } from "./screens/screenChoice";
import { useOwners } from "./useOwners";

const AUTO = "auto";
const NONE = "none";

export function ScreenChoice({ screenKey, auto, label }: { screenKey: string; auto: ScreenPick; label: string }) {
  const { spaces, screens } = useSpaces();
  const owner = useOwners();
  const [problem, setProblem] = useState("");
  const chosen = screens[screenKey];
  const value = chosen === undefined ? AUTO : chosen === "" ? NONE : spaces[chosen] ? chosen : AUTO;
  const name = (id: string) => `${owner(id).name}: ${spaces[id]?.title ?? "Space"}`;
  const autoText = auto.spaceId ? `Automatic · ${name(auto.spaceId)}` : "Automatic · nothing yet";
  const list = Object.values(spaces).sort((a, b) => (a.kind === b.kind ? b.updatedAt - a.updatedAt : a.kind === "group" ? -1 : 1));
  return (
    <span className="sp-choice">
      <select
        aria-label={`What ${label} shows`}
        tabIndex={-1}
        value={value}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setProblem("");
          spacesStore.choose(screenKey, v === AUTO ? null : v === NONE ? "" : v).catch((err) => setProblem(err instanceof Error ? err.message : "Could not change it."));
        }}
      >
        <option value={AUTO}>{autoText}</option>
        <option value={NONE}>Nothing</option>
        <optgroup label="Spaces">
          {list.map((s) => (
            <option key={s.id} value={s.id}>
              {name(s.id)}
            </option>
          ))}
        </optgroup>
      </select>
      {problem && <span className="sp-choice-problem">{problem}</span>}
    </span>
  );
}
