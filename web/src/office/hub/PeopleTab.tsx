// People: one live card per agent, in a grid. Whoever needs the user comes first.

import { ComputerChip } from "../computers/ComputerEntry";
import { AgentCard } from "./AgentCard";
import { sortPeople } from "./hubState";
import { useHub } from "./hubStore";

export function PeopleTab() {
  const { data } = useHub();
  const people = sortPeople(data.agents);
  if (people.length === 0) return <p className="hub-empty">Nobody works here yet. Ask the Chief of Staff to hire someone.</p>;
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
