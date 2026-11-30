# Requirements Document

## Introduction

Floors and planter/vase surfaces use a clay, woody texture the user dislikes (image 5). Interiors should look modern: IKEA-style white or light tones, or dark wood with a good modern texture. The CEO office also has furniture that looks stuck or crammed in a small space.

## Requirements

1. Remove the clay wood texture from floors, planters and vases.
2. Modern finish set: light white oak planks on the office floors, smoked oak wide planks under their lounges, libraries, commons and the arrival, polished concrete under the kitchens, smoked oak herringbone in the CEO office; the lobby keeps Carrara with a terrazzo walkway. Planters and vases are plain white ceramic. (Not built) Present 2 options to the user from a quick render before locking one.
3. Floor finishes live in `interior/floorTextures.ts` (the scans) and `interior/floorZones.ts` (where each goes); the urn and vase ceramic is the `plantPot` role in `interior/palette.ts`. (Removed: the default/Halloween theme was removed; only the CEO office has seasonal decor, `interior/seasons/`.) Cover both themes.
4. Audit the CEO office: no furniture overlaps, none stuck behind the player spawn or camera, nothing pressed into walls or crammed in a corner. Each item has clear walk space.
5. Add a layout test: no two footprints overlap, and a walkable path exists from the door to the desk.
6. Re-bake lighting after the finish change (`interior/bake`).
