// The Map tab's sidebar: one search for every place and person, then Places (where you are, quick
// trips, the buildings and, inside one, its floors with the people on each) and People (everyone,
// grouped by building). A row picks what it names (the map shows it); its Go button, a double
// click or Enter goes there. Quick trips go in one click.

import { useMemo, useState } from "react";
import { Face } from "../hub/Face";
import { type BuildingEntry, byAttention, type Directory, type FloorEntry, type Person, personWords, placeText } from "./directory";
import { SpotIcon, type SpotPin } from "./IslandMap";
import { type MapState, type SpotId, STATE_SIGN } from "./mapModel";
import { StateSign } from "./StateSign";

export type Sel =
  | { kind: "island" }
  | { kind: "building"; id: string }
  | { kind: "floor"; building: string; level: number }
  | { kind: "spot"; id: SpotId }
  | { kind: "person"; agentId: string };

type Props = {
  dir: Directory;
  sel: Sel;
  tab: "places" | "people";
  setTab(tab: "places" | "people"): void;
  query: string;
  setQuery(q: string): void;
  pick(sel: Sel): void;
  back(): void;
  spots: readonly SpotPin[];
  /** Where the player is, or null outdoors. */
  here: { building: BuildingEntry; floor: FloorEntry | null } | null;
  chief: Person | null;
  waiting: number;
  offline: boolean;
  face(agentId: string): string;
  goPlace(placeId: string): void;
  goPerson(agentId: string): void;
  nextNeed(): void;
  setLit(agentId: string | null): void;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const WRONG = new Set<MapState>(["needs_you", "stuck", "offline"]);
const FILTERS: readonly (MapState | "all")[] = ["all", "needs_you", "stuck", "working", "idle", "offline"];
const FILTER_LABEL: Record<MapState | "all", string> = { all: "All", needs_you: "Needs you", stuck: "Stuck", working: "Working", idle: "Free", offline: "Offline" };

// --- Small parts -------------------------------------------------------------------------------

/** A building's square tile: the HQ in the brand purple, a studio in its accent, an empty tower grey. */
export function BuildingTile({ b, size = "md" }: { b: BuildingEntry; size?: "md" | "lg" }) {
  return (
    <span className="map-btile" data-kind={b.kind} data-accent={b.accent ?? undefined} data-size={size} aria-hidden>
      <svg viewBox="0 0 16 16" width={size === "lg" ? 20 : 16} height={size === "lg" ? 20 : 16}>
        {b.kind === "hq" ? <path d="M5 14V3.5L8 2l3 1.5V14M2.5 14h11M7 6h2M7 8.5h2M7 11h2" /> : <path d="M4 14V4.5L8 3l4 1.5V14M2.5 14h11M6.5 7h3M6.5 9.5h3M7.2 14v-2h1.6v2" />}
      </svg>
    </span>
  );
}

function GoButton({ label = "Go", onGo, title }: { label?: string; onGo(): void; title: string }) {
  return (
    <button
      type="button"
      className="map-go"
      data-go
      tabIndex={-1}
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onGo();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {label}
      <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
        <path d="M3.5 8h9M9 4.5 12.5 8 9 11.5" />
      </svg>
    </button>
  );
}

type RowProps = {
  selected?: boolean;
  /** Picks the row's thing; called on a click and when the keyboard lands on it (unless `drill`). */
  onPick(): void;
  /** Goes there (the Go button, a double click, Enter). */
  onGo?: (() => void) | null;
  goTitle?: string;
  /** The row opens something (a building): the keyboard's focus does not pick it, Right opens it. */
  drill?: boolean;
  /** The keyboard's focus does not pick it (a pick would change the list it is in). */
  quiet?: boolean;
  disabled?: boolean;
  className?: string;
  lead: React.ReactNode;
  title: React.ReactNode;
  sub?: React.ReactNode;
  trail?: React.ReactNode;
  onHover?(on: boolean): void;
};

function Row({ selected, onPick, onGo, goTitle, drill, quiet, disabled, className, lead, title, sub, trail, onHover }: RowProps) {
  return (
    <div
      className={`map-row${className ? ` ${className}` : ""}`}
      role="button"
      tabIndex={-1}
      data-nav
      data-drill={drill || undefined}
      data-selected={selected || undefined}
      aria-disabled={disabled || undefined}
      aria-current={selected || undefined}
      onClick={onPick}
      onFocus={drill || quiet ? undefined : onPick}
      onDoubleClick={onGo ?? undefined}
      onPointerEnter={onHover ? () => onHover(true) : undefined}
      onPointerLeave={onHover ? () => onHover(false) : undefined}
    >
      {lead}
      <span className="map-row-main">
        <span className="map-row-title">{title}</span>
        {sub && <span className="map-row-sub">{sub}</span>}
      </span>
      {trail}
      {onGo && <GoButton onGo={onGo} title={goTitle ?? "Go there"} />}
      {drill && (
        <svg className="map-row-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <path d="M6 3.5 10.5 8 6 12.5" />
        </svg>
      )}
    </div>
  );
}

function Faces({ people, face, max = 3 }: { people: readonly Person[]; face(id: string): string; max?: number }) {
  if (people.length === 0) return null;
  return (
    <span className="map-faces" aria-hidden>
      {people.slice(0, max).map((p) => (
        <Face key={p.agentId} avatar={face(p.agentId)} size="xs" />
      ))}
      {people.length > max && <span className="map-faces-more">+{people.length - max}</span>}
    </span>
  );
}

function PersonFace({ p, face }: { p: Person; face(id: string): string }) {
  return (
    <span className="map-person-face">
      <Face avatar={face(p.agentId)} size="sm" />
      {WRONG.has(p.state) && (
        <span className="map-person-sign">
          <StateSign state={p.state} size={11} />
        </span>
      )}
    </span>
  );
}

/** A state in words, only when something is wrong or waiting. */
function StateWord({ state }: { state: MapState }) {
  if (!WRONG.has(state)) return null;
  return (
    <span className="map-state" data-state={state}>
      {STATE_SIGN[state].label}
    </span>
  );
}

function personSub(p: Person, withPlace: boolean): string {
  const doing = p.ask ? `Asks: ${p.ask}` : p.state === "working" && p.task ? p.task : p.state === "idle" ? "Free" : p.dimmed && p.reason && !p.building ? "No desk yet" : p.task;
  return [withPlace ? placeText(p) : p.role === p.name ? "" : p.role, doing].filter(Boolean).join(" · ");
}

function PersonRow({ p, selected, face, withPlace, pick, goPerson, setLit }: { p: Person; selected: boolean; face(id: string): string; withPlace: boolean; pick(sel: Sel): void; goPerson(id: string): void; setLit(id: string | null): void }) {
  return (
    <Row
      className="map-row-person"
      selected={selected}
      onPick={() => pick({ kind: "person", agentId: p.agentId })}
      onGo={p.dimmed ? null : () => goPerson(p.agentId)}
      goTitle={`Go to ${p.name}`}
      disabled={p.dimmed}
      onHover={(on) => setLit(on ? p.agentId : null)}
      lead={<PersonFace p={p} face={face} />}
      title={p.name}
      sub={personSub(p, withPlace)}
      trail={<StateWord state={p.state} />}
    />
  );
}

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <h3 className="map-section">
      <span>{children}</span>
      {aside}
    </h3>
  );
}

// --- Places ------------------------------------------------------------------------------------

function buildingSub(b: BuildingEntry): string {
  if (b.kind === "vacant") return b.detail;
  return [b.kind === "hq" ? "Headquarters" : b.detail, plural(b.floors.length, "floor", "floors"), b.people ? plural(b.people, "person", "people") : "Nobody inside"].join(" · ");
}

function Home(p: Props) {
  const { dir, here, spots, chief, waiting, face, pick, goPlace, goPerson, nextNeed, sel } = p;
  const [showEmpty, setShowEmpty] = useState(false);
  const lived = dir.buildings.filter((b) => b.kind !== "vacant");
  const empty = dir.buildings.filter((b) => b.kind === "vacant");
  const scooter = spots.find((s) => s.id === "scooter");
  const hq = dir.buildings.find((b) => b.kind === "hq");
  type Trip = { key: string; icon: React.ReactNode; label: string; sub: string; run: () => void; tone?: string; disabled?: boolean };
  const trips: Trip[] = [];
  if (chief) trips.push({ key: "chief", icon: <Face avatar={face(chief.agentId)} size="xs" />, label: chief.name === "Chief of Staff" ? "Chief of Staff" : chief.name, sub: chief.name === "Chief of Staff" ? (chief.floorName ?? "CEO Office") : "Chief of Staff", run: () => goPerson(chief.agentId), disabled: chief.dimmed });
  trips.push({ key: "needs", icon: <SpotIcon id="needs" />, label: "Who needs you", sub: waiting ? `${waiting} waiting` : "Nobody waiting", run: nextNeed, tone: waiting ? "warn" : undefined, disabled: waiting === 0 });
  trips.push({ key: "spawn", icon: <SpotIcon id="spawn" />, label: "Start point", sub: "Where you begin", run: () => goPlace("spawn") });
  if (hq) trips.push({ key: "entrance", icon: <SpotIcon id="entrance" />, label: "HQ entrance", sub: "Front doors", run: () => goPlace(hq.entranceId) });
  trips.push({ key: "lobby", icon: <span className="map-trip-badge">L</span>, label: "HQ lobby", sub: "Inside the doors", run: () => goPlace("floor:0") });
  trips.push({ key: "plaza", icon: <SpotIcon id="plaza" />, label: "Plaza", sub: "Main path", run: () => goPlace("plaza") });
  if (scooter) trips.push({ key: "scooter", icon: <SpotIcon id="scooter" />, label: "Your scooter", sub: "Where you left it", run: () => goPlace("scooter") });

  return (
    <>
      <Row
        className="map-row-here"
        quiet
        onPick={() => pick(here?.floor ? { kind: "floor", building: here.building.id, level: here.floor.level } : here ? { kind: "building", id: here.building.id } : { kind: "island" })}
        lead={
          <span className="map-here-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path d="M12 4.6 17 16.4 12 13.9 7 16.4z" />
            </svg>
          </span>
        }
        title={here ? `${here.building.name}${here.floor ? ` · ${here.floor.name}` : ""}` : "Outside on the island"}
        sub="You are here"
        trail={<span className="map-row-hint">Show</span>}
      />

      <SectionTitle>Quick trips</SectionTitle>
      <div className="map-trips">
        {trips.map((t) => (
          <button key={t.key} type="button" className="map-trip" data-nav data-tone={t.tone} tabIndex={-1} disabled={t.disabled} onClick={t.run} title={t.disabled ? t.sub : `Go to ${t.label}`}>
            <span className="map-trip-icon">{t.icon}</span>
            <span className="map-trip-text">
              <span className="map-trip-label">{t.label}</span>
              <span className="map-trip-sub">{t.sub}</span>
            </span>
          </button>
        ))}
      </div>

      <SectionTitle aside={<span className="map-section-n">{lived.length}</span>}>Buildings</SectionTitle>
      <div className="map-list">
        {lived.map((b) => (
          <Row
            key={b.id}
            drill
            onPick={() => pick({ kind: "building", id: b.id })}
            lead={<BuildingTile b={b} />}
            title={
              <>
                {b.name}
                {here?.building.id === b.id && <span className="map-tag">You</span>}
              </>
            }
            sub={
              <>
                {buildingSub(b)}
                {b.needs > 0 && <b className="map-warn"> · {b.needs} need you</b>}
              </>
            }
            trail={<Faces people={b.floors.flatMap((f) => f.people)} face={face} />}
          />
        ))}
        {empty.length > 0 && (
          <Row
            className="map-row-fold"
            drill
            onPick={() => setShowEmpty((s) => !s)}
            lead={<span className="map-btile" data-kind="vacant" aria-hidden />}
            title="Empty towers"
            sub={`${plural(empty.length, "tower", "towers")} with nobody inside · entrances only`}
            trail={<span className="map-row-hint">{showEmpty ? "Hide" : "Show"}</span>}
          />
        )}
        {showEmpty &&
          empty.map((b) => (
            <Row
              key={b.id}
              className="map-row-sub-item"
              quiet
              selected={sel.kind === "building" && sel.id === b.id}
              onPick={() => pick({ kind: "building", id: b.id })}
              onGo={() => goPlace(b.entranceId)}
              goTitle="Go to its entrance"
              lead={<span className="map-dot-bullet" aria-hidden />}
              title={b.detail.split(" · ")[0]}
              sub={b.detail.split(" · ")[1] ?? ""}
            />
          ))}
      </div>
    </>
  );
}

function BuildingPanel(p: Props & { b: BuildingEntry; open: number | null; person: string | null }) {
  const { b, open, person, face, pick, back, goPlace, goPerson, setLit, here } = p;
  return (
    <>
      <button type="button" className="map-back" data-nav tabIndex={-1} onClick={back}>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
          <path d="M10 3.5 5.5 8l4.5 4.5" />
        </svg>
        All places
      </button>

      <header className="map-head">
        <BuildingTile b={b} size="lg" />
        <div className="map-head-text">
          <h2 className="map-head-title">{b.name}</h2>
          <p className="map-head-sub">{b.kind === "vacant" ? b.detail : buildingSub(b)}</p>
        </div>
      </header>
      <div className="map-head-actions">
        {b.kind === "vacant" ? (
          <button type="button" className="map-btn" data-primary data-nav tabIndex={-1} onClick={() => goPlace(b.entranceId)}>
            Go to entrance
          </button>
        ) : (
          <>
            <button type="button" className="map-btn" data-primary data-nav tabIndex={-1} disabled={!b.enterable} onClick={() => goPlace(b.floors[b.floors.length - 1]?.placeId ?? b.entranceId)}>
              {b.enterable ? "Go inside" : "Still moving in"}
            </button>
            <button type="button" className="map-btn" data-nav tabIndex={-1} onClick={() => goPlace(b.entranceId)}>
              Entrance
            </button>
          </>
        )}
      </div>

      {b.kind === "vacant" ? (
        <p className="map-empty">Nobody has moved in yet, so the doors are locked. You can still go to its entrance.</p>
      ) : (
        <>
          <SectionTitle aside={<span className="map-section-n">{b.floors.length}</span>}>Floors</SectionTitle>
          <div className="map-list map-floors">
            {b.floors.map((f) => {
              const isOpen = open === f.level;
              const mine = here?.building.id === b.id && here.floor?.level === f.level;
              const people = [...f.people].sort(byAttention);
              return (
                <div key={f.level} className="map-floor" data-open={isOpen || undefined}>
                  <Row
                    selected={isOpen && person === null}
                    onPick={() => pick({ kind: "floor", building: b.id, level: f.level })}
                    onGo={b.enterable && !mine ? () => goPlace(f.placeId) : null}
                    goTitle={`Go to ${f.name}`}
                    lead={<span className="map-level">{f.badge}</span>}
                    title={
                      <>
                        {f.name}
                        {mine && <span className="map-tag">You</span>}
                      </>
                    }
                    sub={
                      <>
                        {f.people.length ? plural(f.people.length, "person", "people") : "Nobody here"}
                        {f.kind === "team" && " · Team floor"}
                        {f.needs > 0 && <b className="map-warn"> · {f.needs} need you</b>}
                      </>
                    }
                    trail={!isOpen ? <Faces people={people} face={face} /> : null}
                  />
                  {isOpen && people.length > 0 && (
                    <div className="map-floor-people">
                      {people.map((x) => (
                        <PersonRow key={x.agentId} p={x} selected={person === x.agentId} face={face} withPlace={false} pick={pick} goPerson={goPerson} setLit={setLit} />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

function Places(p: Props) {
  const { sel, dir } = p;
  if (sel.kind === "building" || sel.kind === "floor") {
    const b = dir.buildings.find((x) => x.id === (sel.kind === "building" ? sel.id : sel.building));
    if (b) return <BuildingPanel {...p} b={b} open={sel.kind === "floor" ? sel.level : null} person={null} />;
  }
  if (sel.kind === "person") {
    const person = dir.byId.get(sel.agentId);
    const b = person?.building ? dir.buildings.find((x) => x.id === person.building) : undefined;
    if (b && person) return <BuildingPanel {...p} b={b} open={person.floor} person={person.agentId} />;
  }
  return <Home {...p} />;
}

// --- People ------------------------------------------------------------------------------------

function People(p: Props) {
  const { dir, sel, face, pick, goPerson, setLit } = p;
  const [filter, setFilter] = useState<MapState | "all">("all");
  const tally = useMemo(() => {
    const t: Record<MapState, number> = { needs_you: 0, stuck: 0, working: 0, idle: 0, offline: 0 };
    for (const x of dir.people) t[x.state] += 1;
    return t;
  }, [dir]);
  const shown = filter !== "all" && tally[filter] === 0 ? "all" : filter;
  const groups = useMemo(() => {
    const keep = dir.people.filter((x) => shown === "all" || x.state === shown);
    const out: { key: string; title: string; people: Person[] }[] = [];
    for (const b of dir.buildings) {
      const here = keep.filter((x) => x.building === b.id).sort(byAttention);
      if (here.length) out.push({ key: b.id, title: b.name, people: here });
    }
    const none = keep.filter((x) => !x.building).sort(byAttention);
    if (none.length) out.push({ key: "none", title: "Not in a building", people: none });
    return out;
  }, [dir, shown]);

  return (
    <>
      <div className="map-filters" role="radiogroup" aria-label="Show">
        {FILTERS.filter((f) => f === "all" || tally[f] > 0).map((f) => (
          <button key={f} type="button" role="radio" tabIndex={-1} aria-checked={shown === f} data-state={f} onClick={() => setFilter(f)}>
            {FILTER_LABEL[f]}
            <span className="map-filter-n">{f === "all" ? dir.people.length : tally[f]}</span>
          </button>
        ))}
      </div>
      {groups.length === 0 && <p className="map-empty">Nobody works here yet.</p>}
      {groups.map((g) => (
        <section key={g.key} className="map-group">
          <SectionTitle aside={<span className="map-section-n">{g.people.length}</span>}>{g.title}</SectionTitle>
          <div className="map-list">
            {g.people.map((x) => (
              <PersonRow key={x.agentId} p={x} selected={sel.kind === "person" && sel.agentId === x.agentId} face={face} withPlace={g.key !== "none"} pick={pick} goPerson={goPerson} setLit={setLit} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

// --- Search ------------------------------------------------------------------------------------

type PlaceHit = { key: string; lead: React.ReactNode; title: string; sub: string; pick: Sel; go: string | (() => void) | null };

function placeHits(p: Props, q: string): PlaceHit[] {
  const { dir, spots, chief, goPerson } = p;
  const hits: PlaceHit[] = [];
  const has = (...words: string[]) => words.join(" ").toLowerCase().includes(q);
  for (const s of spots) if (has(s.label, s.detail)) hits.push({ key: `s:${s.id}`, lead: <span className="map-bar-icon"><SpotIcon id={s.id} /></span>, title: s.label, sub: s.detail, pick: { kind: "spot", id: s.id }, go: s.id });
  for (const b of dir.buildings) {
    if (b.kind === "vacant") {
      if (has("empty tower", b.detail)) hits.push({ key: `b:${b.id}`, lead: <BuildingTile b={b} />, title: `Empty tower`, sub: b.detail, pick: { kind: "building", id: b.id }, go: b.entranceId });
      continue;
    }
    if (has(b.name, b.detail, "entrance", "building")) {
      hits.push({ key: `b:${b.id}`, lead: <BuildingTile b={b} />, title: b.name, sub: buildingSub(b), pick: { kind: "building", id: b.id }, go: b.enterable ? (b.floors[b.floors.length - 1]?.placeId ?? b.entranceId) : b.entranceId });
      if (has("entrance", "door")) hits.push({ key: `e:${b.id}`, lead: <span className="map-bar-icon"><SpotIcon id="entrance" /></span>, title: `${b.name} entrance`, sub: "Outside the front doors", pick: { kind: "building", id: b.id }, go: b.entranceId });
    }
    for (const f of b.floors) if (has(f.name, f.badge === "L" ? "lobby" : "", b.name === f.name ? "" : `${b.name} ${f.name}`)) hits.push({ key: `f:${b.id}:${f.level}`, lead: <span className="map-level">{f.badge}</span>, title: f.name, sub: `${b.name} · ${f.people.length ? plural(f.people.length, "person", "people") : "Nobody here"}`, pick: { kind: "floor", building: b.id, level: f.level }, go: b.enterable ? f.placeId : null });
  }
  if (chief && has("chief of staff", "boss", "ceo")) hits.unshift({ key: "chief", lead: <span className="map-bar-icon"><SpotIcon id="chief" /></span>, title: "Chief of Staff", sub: chief.floorName ?? "CEO Office", pick: { kind: "person", agentId: chief.agentId }, go: () => goPerson(chief.agentId) });
  return hits.slice(0, 10);
}

function Results(p: Props) {
  const { dir, query, sel, face, pick, goPlace, goPerson, setLit } = p;
  const q = query.trim().toLowerCase();
  const places = placeHits(p, q);
  const people = dir.people.filter((x) => personWords(x).includes(q)).sort(byAttention).slice(0, 24);
  const same = (a: Sel, b: Sel) => JSON.stringify(a) === JSON.stringify(b);
  return (
    <>
      {places.length === 0 && people.length === 0 && <p className="map-empty">Nothing matches “{query.trim()}”.</p>}
      {places.length > 0 && (
        <>
          <SectionTitle>Places</SectionTitle>
          <div className="map-list">
            {places.map((h) => (
              <Row
                key={h.key}
                selected={same(sel, h.pick)}
                onPick={() => pick(h.pick)}
                onGo={h.go === null ? null : typeof h.go === "string" ? () => goPlace(h.go as string) : h.go}
                goTitle={`Go to ${h.title}`}
                lead={h.lead}
                title={h.title}
                sub={h.sub}
              />
            ))}
          </div>
        </>
      )}
      {people.length > 0 && (
        <>
          <SectionTitle aside={<span className="map-section-n">{people.length}</span>}>People</SectionTitle>
          <div className="map-list">
            {people.map((x) => (
              <PersonRow key={x.agentId} p={x} selected={sel.kind === "person" && sel.agentId === x.agentId} face={face} withPlace pick={pick} goPerson={goPerson} setLit={setLit} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

// --- The sidebar -------------------------------------------------------------------------------

export function MapSide(p: Props) {
  const { query, setQuery, tab, setTab, dir, offline } = p;
  const needs = dir.people.filter((x) => x.state === "needs_you" || x.state === "stuck").length;
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const side = e.currentTarget.closest(".map-side");
    if (e.key === "ArrowDown") {
      e.preventDefault();
      side?.querySelector<HTMLElement>(".map-side-body [data-nav]")?.focus({ preventScroll: true });
    } else if (e.key === "Enter" && query.trim()) {
      e.preventDefault();
      side?.querySelector<HTMLElement>(".map-side-body [data-go]")?.click();
    }
  };
  return (
    <aside className="map-side" aria-label="Places and people">
      <label className="map-search">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4 4" />
        </svg>
        <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey} placeholder="Go to a place or person" aria-label="Search places and people" spellCheck={false} />
        {query ? (
          <button type="button" className="map-search-clear" tabIndex={-1} onClick={() => setQuery("")} aria-label="Clear">
            <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        ) : (
          <kbd className="hub-kbd">/</kbd>
        )}
      </label>

      {!query && (
        <div className="map-tabs" role="tablist" aria-label="Show">
          <button type="button" role="tab" tabIndex={-1} aria-selected={tab === "places"} onClick={() => setTab("places")}>
            Places
          </button>
          <button type="button" role="tab" tabIndex={-1} aria-selected={tab === "people"} onClick={() => setTab("people")}>
            People
            <span className="map-tab-n" data-tone={needs ? "warn" : undefined}>
              {needs ? `${needs} need you` : dir.people.length}
            </span>
          </button>
        </div>
      )}

      {offline && <p className="map-offline">Reconnecting. These are the last known places.</p>}

      <div className="map-side-body">{query ? <Results {...p} /> : tab === "places" ? <Places {...p} /> : <People {...p} />}</div>
    </aside>
  );
}
