# Requirements Document

## Introduction

The HQ's office floors become work floors with a fixed size, and the agents on them stay at their desks. The user talks to an agent the way people do in an office: walks up, sits down with them, and talks. On the top floor the user can sit at their own desk and call anyone in, the Chief of Staff included.

**Terms.** Work floor: an HQ office floor (levels 1 to 25, then 29 and up). Talk nook: two armchairs face to face across a low table beside a desk pod. Talk view: the agent's face on the left of the window and the tablet, landscape, on the right with the agent's chat. Desk: the executive desk on the top floor (level 27). Called in: an agent asked to the desk, who appears beside the guest chair.

## Requirements

### 1. Work floors

1. Every work floor SHALL seat exactly 8 agents: two pods of 4 desks, each desk with its chair and monitor.
2. Floor 1 SHALL always exist, even when empty.
3. A new agent SHALL get a free desk on the lowest floor that has one (keeping a department's pod together where it can).
4. WHEN every desk on the existing floors is taken, THEN the next agent SHALL open the next floor, which shows a New badge until the user first rides there.
5. The backend SHALL hand out desks 8 to a floor, to match.
6. Teams SHALL take their own floors from floor 2 up, so floor 1 always stays a general floor.
7. The HQ's special floors (the Amenity floor with the game room and meeting rooms, and the CEO office with the boardroom) SHALL stay as they are.

### 2. Agents stay at their desks

1. Agents SHALL NOT roam the floor. In every state an agent sits at its desk (or stands beside it to wave or take a call, as before).
2. An agent SHALL leave its desk only to talk with the user, and SHALL walk back and sit down again when the talk ends.

### 3. Talking to an agent in the world

1. WHEN the user stands within reach of an agent and faces them, THEN a hint over the dock SHALL say "E Talk to <name>" with the agent's face and state.
2. Pressing E SHALL dip the world to black, and SHALL seat the user and the agent face to face in the talk nook beside the agent's pod.
3. The camera SHALL frame the agent's face in the part of the window left of the tablet, over the user's shoulder.
4. The tablet SHALL rise at the right, landscape, about three quarters of the window wide, showing only that agent's chat (type or talk by voice), and a name card under the agent's face.
5. Esc, Tab or the End button SHALL end the talk: the tablet goes down, the camera pulls back, both stand, the agent walks back to its desk, and the user gets the body back.
6. Clicking the world beside the tablet SHALL NOT end the talk by accident.
7. Leaving the floor, the building, or being moved elsewhere (a teleport) SHALL end the scene at once.

### 4. The CEO's desk

1. WHEN the user stands at the executive desk, THEN the hint SHALL say "E Sit at your desk". E SHALL seat them in the executive chair behind a dip to black.
2. Seated, a bar SHALL offer: Call someone in, Tablet, and Stand up (Esc).
3. Call someone in SHALL list the staff (the Chief first, then by floor) with face, what they are doing, and their floor.
4. A called-in agent SHALL appear beside the guest chair across the desk in a puff of dust and sit. Until they sit, the bar SHALL say they are on the way, with a way to call it off.
5. WHEN they sit, THEN the talk view SHALL follow (the user stays in the chair).
6. WHEN the talk ends, THEN the agent SHALL walk back into the lift and be back at its own desk; the desk view SHALL return.
7. The Chief of Staff SHALL walk over from its own desk when called in, and back after.
8. The user SHALL also be able to walk up to the Chief and press E; both sit in the sitting group's armchairs, face to face.

### 5. Look and feel

1. Every camera move SHALL ease in and out; cuts SHALL happen only behind the dip to black.
2. Sitting down and getting up SHALL use the same staged curve agents use (step across, then lower).
3. The UI SHALL follow `design.md`: frosted surfaces, hairline edges, no status dots, words for state.
4. While the scene is staged, the dock and minimap SHALL step back and floating name tags SHALL go quiet.
5. The talk tablet SHALL never cut its content off in a small window.
