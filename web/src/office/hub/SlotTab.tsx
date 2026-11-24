// Map and Teams: empty slots for later stages. A stage fills one with `registerHubSlot`.

import { type HubSlot, useHubSlot } from "./slots";

const COPY: Record<HubSlot, { title: string; body: string }> = {
  map: { title: "Map", body: "A floor-by-floor map of the tower, with everyone on it. Coming in a later stage." },
  teams: { title: "Teams", body: "Teams, their leads and their floors. Coming in a later stage." },
  meetings: { title: "Meetings", body: "Start a meeting and gather people on the Meeting floor." },
};

export function SlotTab({ slot }: { slot: HubSlot }) {
  const Filled = useHubSlot(slot);
  if (Filled) return <Filled />;
  return (
    <div className="hub-slot" data-slot={slot}>
      <span className="hub-slot-tag">Empty slot</span>
      <h3>{COPY[slot].title}</h3>
      <p>{COPY[slot].body}</p>
    </div>
  );
}
