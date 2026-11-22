// The tablet's Spaces section: every space as a card, shared spaces (teams, departments) first,
// then the office's space screens with what each one shows and the choice of what it should.

import { useMemo } from "react";
import { ScreenChoice } from "./ScreenChoice";
import { SpaceCard } from "./SpacePage";
import { automatic } from "./screens/screenChoice";
import { type ScreenRow, useScreens } from "./screens/useScreens";
import { useSpaces } from "./spacesStore";
import { spaceUi } from "./spaceUi";
import { useOwners } from "./useOwners";
import "./spaces.css";

const WHY: Record<ScreenRow["pick"]["why"], string> = {
  chosen: "Chosen",
  nothing: "Nothing, by choice",
  team: "The team's, automatic",
  department: "The studio's, automatic",
  desk: "From the desks beside it, automatic",
  empty: "Nothing yet",
};

export function SpacesTab() {
  const { spaces, status } = useSpaces();
  const ownerOf = useOwners();
  const rows = useScreens();
  const list = useMemo(() => Object.values(spaces).sort((a, b) => b.updatedAt - a.updatedAt), [spaces]);
  const shared = list.filter((s) => s.kind === "group");
  const people = list.filter((s) => s.kind === "agent");
  const places = useMemo(() => {
    const out = new Map<string, ScreenRow[]>();
    for (const r of rows) out.set(r.place, [...(out.get(r.place) ?? []), r]);
    return [...out];
  }, [rows]);

  if (status !== "ready" && list.length === 0) return <p className="hub-empty">{status === "failed" ? "Spaces could not be loaded. Is Polly's backend running?" : "Loading spaces…"}</p>;

  return (
    <div className="sp-tab">
      {list.length === 0 && (
        <div className="sp-tab-empty">
          <h3>No spaces yet</h3>
          <p>A space is a page an agent keeps for you: a weekly report, a tracker, a dashboard or a calculator. Ask anyone in the office for one in their chat, and it shows here and on the screens of their floor.</p>
        </div>
      )}
      {shared.length > 0 && (
        <section className="sp-section" aria-label="Shared spaces">
          <h2 className="sp-section-title">Shared by teams and studios</h2>
          <div className="sp-cards">
            {shared.map((s) => (
              <SpaceCard key={s.id} id={s.id} owner={ownerOf(s.id)} onOpen={() => spaceUi.open(s.id)} />
            ))}
          </div>
        </section>
      )}
      {people.length > 0 && (
        <section className="sp-section" aria-label="People's spaces">
          <h2 className="sp-section-title">Kept by people</h2>
          <div className="sp-cards">
            {people.map((s) => (
              <SpaceCard key={s.id} id={s.id} owner={ownerOf(s.id)} onOpen={() => spaceUi.open(s.id)} />
            ))}
          </div>
        </section>
      )}
      {places.length > 0 && (
        <section className="sp-section" aria-label="Office screens">
          <h2 className="sp-section-title">Office screens</h2>
          <p className="sp-section-sub">What each floor's big screens show. Automatic shows the team's or the studio's space, else the space of someone at the desks beside it.</p>
          {places.map(([place, screens]) => (
            <div key={place} className="sp-screens">
              <h3>{place}</h3>
              {screens.map((r) => {
                const s = r.pick.spaceId ? spaces[r.pick.spaceId] : undefined;
                return (
                  <div key={r.ctx.key} className="sp-screen-row">
                    <span className="sp-screen-name">{r.label}</span>
                    <span className="sp-screen-shows">
                      {s ? (
                        <button type="button" className="sp-link" tabIndex={-1} onClick={() => spaceUi.open(s.id)}>
                          {s.title}
                        </button>
                      ) : (
                        <span className="sp-quiet">Nothing</span>
                      )}
                      <small>{WHY[r.pick.why]}</small>
                    </span>
                    <ScreenChoice screenKey={r.ctx.key} auto={automatic(r.ctx, spaces)} label={r.label} />
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
