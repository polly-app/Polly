// Owners of spaces from the stores (the tablet's agents, the teams, the departments), and the mark
// that shows one: an agent's face, or a lettered tile for a team or a department.

import { useEffect, useMemo } from "react";
import { bannerOf } from "../agents/banner/pattern";
import { useDepartments } from "../departments/departmentStore";
import { useAgentAvatars } from "../hub/avatars";
import { Face, type FaceSize } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { connectTeams } from "../teams/connect";
import { useTeams } from "../teams/teamsStore";
import { type Owner, ownerOf } from "./owners";

export function useOwners(): (id: string) => Owner {
  const { data } = useHub();
  const { teams } = useTeams();
  const depts = useDepartments();
  useEffect(() => void connectTeams(), []);
  return useMemo(() => {
    const ctx = { agents: data.agents, teams, departments: depts.data };
    return (id: string) => ownerOf(id, ctx);
  }, [data.agents, teams, depts.data]);
}

/** An owner's mark: the face of an agent (a generic one for a resident the tablet does not have),
 *  or the first letters of a team's or a department's name on a tile. */
export function OwnerMark({ owner, size = "md" }: { owner: Owner; size?: FaceSize }) {
  const avatarOf = useAgentAvatars();
  if (owner.agent) return <Face avatar={avatarOf(owner.agent)} size={size} banner={bannerOf(owner.agent)} seed={owner.agent.id} />;
  const letters = owner.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span className="sp-tile" data-size={size} data-kind={owner.kind} aria-hidden>
      {letters || "S"}
    </span>
  );
}
