# UI overhaul: Sticker + Puffy

## Goal
Restyle every flat screen of Polly (macOS chrome, the tablet, the in-world panels) in the chosen
Sticker + Puffy look, and make the tablet a real 3D iPad held in the hands. The 3D island and
office scenery are out of scope. The Halloween theme is out of scope for now (must not crash, may
look unpolished).

## Look (reference: `design-lab/sticker.html`, mixes B and C, screens Home and Hire; user images)
(Removed on the web screens: the professional look of 2026-11-19 replaced it, with neutral surfaces, the system font, 8 to 16 px radii and no status dots; see `web/src/office/ui/puffy.css`. The Mac app's pages still use this look, see `apps/macos/Polly/App/Navigation/PageScaffold.swift`.)
- Palette: lilac/purple, sky blue, lime (light green), sunny yellow, white. **No pink.**
- Screen backgrounds are soft vertical gradients: sky blue (default), lilac, lime.
- Headlines and big numbers: **Anton**. All other text: **Urbanist** 500-800. Both are bundled.
- White "puffy" cards: big radius (22-40 px), soft colored drop shadow, white top highlight,
  faint inner shade at the bottom.
- Primary buttons: glossy purple pills (light top edge, darker bottom edge). Secondary: white
  puffy pills. Icon buttons: round white puffs.
- Counts and badges: small purple pills. Status dots: green good, yellow wait, red bad.
- Agent faces as sticker portraits (white edge) where a face is shown.
- Clean and professional: no serif or italic type, no decorative noise, quiet motion.

## Requirements
1. **Tokens.** All styles read the shared tokens: `--polly-*` (`web/src/shared/base.css`) and
   `--pf-*` / `.pf-*` (`web/src/office/ui/puffy.css`). Swift reads `Brand`. No brand hex
   hard-coded elsewhere.
2. **macOS chrome.** The pages, cards, buttons, lists and menus of the Swift app use
   the same look (Urbanist/Anton registered in the app, puffy cards, glossy pills).
   (Removed: the tab bar. The window has no tabs; the other sections are in the Go menu, see
   `apps/macos/Polly/App/RootView.swift`.)
3. **Tablet screens.** People, Needs you, Chief chat, Settings and the slot tabs use the look.
   The tablet's sections sit in a sidebar beside the main column (`web/src/office/hub/hub.css`).
4. **In-world panels.** HUD, staff panel, agent chat screen, teams view, desk tablet screens and
   perf overlay use the look.
5. **3D iPad.** Opening the tablet (Tab or E) raises a realistic iPad into view. It floats on its
   own, with no hands. It has an aluminium body, thin dark bezel, rounded corners, and a glass screen with a
   moving light reflection. The motion eases like a real arm (about 0.45 s, slight overshoot,
   slight tilt that settles), then holds still. Closing lowers it. The screen content stays
   crisp and fully interactive. Reduced motion: fade instead of raise.
6. **Nothing breaks.** Keys, focus, voice, the bridge and demo data keep working. `pnpm typecheck`,
   `pnpm test` and `make build` pass.
