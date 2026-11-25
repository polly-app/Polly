// Starts the team feature (the connection and the floor sync), so the building shows teams and
// the tablet's Teams tab has them even while the tablet is shut.

import { useEffect } from "react";
import { connectTeams } from "./connect";
import { startFloorSync } from "./floorSync";

export function TeamsPanel() {
  useEffect(() => void connectTeams(), []);
  useEffect(() => startFloorSync(), []);
  return null;
}
