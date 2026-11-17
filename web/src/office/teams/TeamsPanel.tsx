// Starts the team feature (the connection and the floor sync), so the building shows teams even
// while the tablet is shut, and puts the Teams view into the user's tablet as its Teams tab.

import { useEffect } from "react";
import { registerHubSlot } from "../hub/slots";
import { connectTeams } from "./connect";
import { startFloorSync } from "./floorSync";
import { TeamsView } from "./TeamsView";

export function TeamsPanel() {
  useEffect(() => void connectTeams(), []);
  useEffect(() => startFloorSync(), []);
  useEffect(() => registerHubSlot("teams", TeamsView), []);
  return null;
}
