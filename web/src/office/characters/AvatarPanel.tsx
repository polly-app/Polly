// "Your avatar" customizer, overlaid on the 3D view. Plain colour choices: pick a person, then a
// colour for top, bottom and shoes (or keep the original), plus accessories. Agents are
// generated, so the only agent control here is reshuffling the demo team's looks.

import { useEffect, useState } from "react";
import { type Garment, ORIGINAL_OUTFIT, PALETTES } from "./appearance";
import { type GarmentMeta, INSTALLED_AVATARS, maskMetaUrl, thumbUrl } from "./catalog";
import { characterStore, focusCharacters, useCharacterState } from "./store";
import "./panel.css";

const metaCache = new Map<string, Promise<GarmentMeta>>();
function useGarmentMeta(id: string): GarmentMeta | null {
  const [meta, setMeta] = useState<GarmentMeta | null>(null);
  useEffect(() => {
    let live = true;
    if (!metaCache.has(id)) metaCache.set(id, fetch(maskMetaUrl(id)).then((r) => r.json()));
    metaCache.get(id)!.then((m) => live && setMeta(m)).catch(() => live && setMeta(null));
    return () => {
      live = false;
    };
  }, [id]);
  return meta;
}

const GARMENTS: { key: Garment; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "bottom", label: "Bottom" },
  { key: "shoes", label: "Shoes" },
];

function Swatches(props: {
  options: { label: string; value: string | null }[];
  value: string | null;
  original?: string;
  onPick: (v: string | null) => void;
}) {
  return (
    <div className="ap-swatches">
      {props.options.map((o) => (
        <button
          key={o.label}
          className={`ap-swatch${o.value === props.value ? " is-on" : ""}${o.value === null ? " is-original" : ""}`}
          style={{ background: o.value ?? props.original ?? "#888" }}
          title={o.label}
          aria-label={o.label}
          onClick={() => props.onPick(o.value)}
        />
      ))}
    </div>
  );
}

export function AvatarPanel() {
  const { user, agentSalt } = useCharacterState();
  const [open, setOpen] = useState(true);
  const meta = useGarmentMeta(user.avatar);
  const setGarment = (g: Garment, value: string | null) => characterStore.updateUser({ outfit: { ...user.outfit, [g]: value } });

  if (!open) {
    return (
      <button className="ap-fab" onClick={() => setOpen(true)}>
        Your avatar
      </button>
    );
  }

  return (
    <aside className="ap-panel" aria-label="Avatar customizer">
      <header>
        <h2>Your avatar</h2>
        <button className="ap-icon" onClick={() => setOpen(false)} aria-label="Close customizer">×</button>
      </header>

      <section>
        <h3>Person</h3>
        <div className="ap-grid">
          {INSTALLED_AVATARS.map((a) => (
            <button
              key={a.id}
              className={`ap-thumb${a.id === user.avatar ? " is-on" : ""}`}
              onClick={() => characterStore.updateUser({ avatar: a.id, outfit: ORIGINAL_OUTFIT })}
              title={a.label}
            >
              <img src={thumbUrl(a.id)} alt={a.label} />
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      </section>

      {GARMENTS.map(({ key, label }) => (
        <section key={key}>
          <h3>{label}</h3>
          <Swatches
            options={[{ label: "Original", value: null }, ...PALETTES[key]]}
            value={user.outfit[key]}
            original={meta?.[key].color}
            onPick={(v) => setGarment(key, v)}
          />
        </section>
      ))}


      <section>
        <h3>Accessories</h3>
        <div className="ap-toggles">
          <label><input type="checkbox" checked={user.glasses} onChange={(e) => characterStore.updateUser({ glasses: e.target.checked })} /> Glasses</label>
          <label><input type="checkbox" checked={user.headset} onChange={(e) => characterStore.updateUser({ headset: e.target.checked })} /> Headset</label>
        </div>
      </section>

      <footer>
        <button className="ap-primary" onClick={focusCharacters}>Meet your team</button>
        <button onClick={() => characterStore.update({ agentSalt: agentSalt + 1 })}>Reshuffle agents</button>
      </footer>
    </aside>
  );
}
