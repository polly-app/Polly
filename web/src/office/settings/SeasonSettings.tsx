// Settings › Seasonal decor: which look the CEO office wears. Three cards (none, Halloween,
// Christmas) with a picture of the room in each, and a switch that lets the calendar choose
// (Halloween through October, Christmas through December). Saved on this device.

import { resolveSeason, type Season, type SeasonSetting } from "../interior/seasons/season";
import { seasonStore, useSeasonSetting } from "../interior/seasons/seasonStore";

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");

type Card = { id: Season | "off"; name: string; line: string };
const CARDS: Card[] = [
  { id: "off", name: "Everyday", line: "The office as it always is." },
  { id: "halloween", name: "Halloween", line: "Jack-o'-lanterns, candlelit lanterns, bats on the glass and a dusk sky." },
  { id: "christmas", name: "Christmas", line: "A dressed tree, snowy firs, snow underfoot and lights everywhere." },
];

/** The settings list's line for this section. */
export function seasonLine(setting: SeasonSetting): string {
  if (setting !== "auto") return setting === "off" ? "Everyday" : setting === "halloween" ? "Halloween" : "Christmas";
  const now = resolveSeason("auto", new Date());
  return now ? `Calendar · ${now === "halloween" ? "Halloween" : "Christmas"}` : "Calendar";
}

export function SeasonSettings() {
  const setting = useSeasonSetting();
  const auto = setting === "auto";
  const showing: Card["id"] = resolveSeason(setting, new Date()) ?? "off";
  return (
    <section className="set-panel ss-panel">
      <div className="ss-cards" role="radiogroup" aria-label="CEO office decor">
        {CARDS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            className="ss-card"
            aria-checked={showing === c.id}
            data-auto={auto || undefined}
            tabIndex={-1}
            onClick={() => seasonStore.set(c.id)}
          >
            <span className="ss-pic" data-season={c.id}>
              <img src={`${base}seasons/${c.id}.webp`} alt="" loading="lazy" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
            </span>
            <span className="ss-text">
              <b>{c.name}</b>
              <small>{c.line}</small>
            </span>
          </button>
        ))}
      </div>
      <label className="ss-auto">
        <span>
          <b>Change with the calendar</b>
          <small>Halloween from 1 October to 2 November, Christmas from 1 December to 6 January, everyday the rest of the year.</small>
        </span>
        <button type="button" role="switch" aria-checked={auto} aria-label="Change with the calendar" tabIndex={-1} className="hs-switch" onClick={() => seasonStore.set(auto ? (showing === "off" ? "off" : showing) : "auto")} />
      </label>
      <p className="set-help">Only the CEO office on the top floor changes. Saved on this Mac.</p>
    </section>
  );
}
