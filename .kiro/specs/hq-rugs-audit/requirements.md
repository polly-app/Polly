# Requirements Document

## Introduction

Rugs have rendering bugs (image 8): z-fighting, flicker or bad placement. Commit cf98241 says rugs now stay put, so first verify, then fix whatever remains in every rug in the building.

## Requirements

1. Walk every floor and list each rug with its status.
2. No z-fighting or flicker at any camera distance or angle.
3. Each rug sits flat on the floor, inside the room, not under furniture legs in a wrong way, not through walls.
4. Rug edges look finished; texture is not stretched.
5. (Not built) Add a test that checks rug height offset and polygon offset values.
