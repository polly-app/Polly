// People: one live card per agent, in a grid. Whoever needs the user comes first.

import { ComputerChip } from "../computers/ComputerEntry";
import { OpenMarketplaceButton } from "../marketplace/MarketplaceView";
import { AgentCard } from "./AgentCard";
import { sortPeople } from "./hubState";
import { useHub } from "./hubStore";

export function PeopleTab() {
  const { data } = useHub();
  const people = sortPeople(data.agents);
  if (people.length === 0)
    return (
      <div className="hub-empty">
        <p>Nobody works here yet. Hire a ready-made agent from the Marketplace, or ask the Chief of Staff to hire someone.</p>
        <OpenMarketplaceButton />
      </div>
    );
  return (
    <ul className="hub-people">
      {people.map((agent) => (
        <li key={agent.id}>
          <AgentCard agent={agent} />
          <ComputerChip agent={agent} />
        </li>
      ))}
    </ul>
  );
}
