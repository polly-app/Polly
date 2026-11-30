# Requirements Document

## Introduction

At the HQ door the user sees nothing of the inside (image 3), and the app freezes 1 to 2 seconds as the interior first renders. The entrance should hint at what is inside, and the hitch should go.

## Requirements

1. Before the user enters, something is visible through the door and glass: a lit lobby view, floor, reception glow, depth. It must feel like entering a real place.
2. No frame stall when walking up to the door. Interior assets (models, textures, bakes, shaders) load or compile before the user arrives, in idle time.
3. Entering shows no pop-in: nothing appears late after the door opens.
4. Outdoors the lobby is mounted hidden and warmed. Near the HQ (a distance trigger: shown under 50 m from the lobby, hidden over 58 m) it is shown, revealed a few materials per frame, and the glass turns see-through once it is all drawn.
5. Measure the stall before and after with the Perf overlay; target no frame above 50 ms during entry.
6. (Removed: the default/Halloween theme was removed, `interior/themeStore.ts` deleted.) Both themes.
