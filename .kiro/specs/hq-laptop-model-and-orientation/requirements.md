# Requirements Document

## Introduction

Laptops on desks have the screen and keyboard the wrong way round (images 6 and 7), in the CEO office and on other floors. The user downloaded 3D models: `~/Downloads/Laptop.zip` (EC-0002 Laptop, FBX/OBJ with textures) and `~/Downloads/thin_laptop.zip`. The user's note said a folder named 'more'; no such folder was found, so these two zips are the candidates.

## Requirements

1. (Removed: the downloaded EC-0002 model was replaced by a laptop built from simple shapes by `web/scripts/agents/build_laptop.py`, in `ceo-office-pass`.) Use a downloaded model in place of the current laptop (`modelKit.ts` entry `DECOR_SPECS.laptop`).
2. Screen faces the seated user, keyboard nearest the user, hinge at the back.
3. Open at a natural angle (about 100 to 110 degrees).
4. One fix applies on every floor, since all use the same kit entry.
5. A GLB of about 5.9k triangles with no textures; the office swaps in its own finishes by material name.
6. Keep the screen content slot if the current laptop shows a screen texture.
