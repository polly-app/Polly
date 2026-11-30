# Design Document

The `booth` item (`furniture.ts`) was the source: the glass focus pods in the office floors' focus cells, placed by `layout.ts`. It is kept as a kit piece but rebuilt in `furnitureKit.ts` as an open booth sofa (2.1 x 0.95 x 1.45), and `layout.ts` places booths in pairs facing across a coffee table. Run the layout tests.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: the `booth` item is 1.2 x 1.2 x 2.3. Built: `booth` is 2.1 x 0.95 x 1.45 (`web/src/office/interior/furniture.ts`).
- Plan: remove or reassign it in `specialLayout.ts`. Built: the booths are on the office floors, placed in `layout.ts` (focus cells and the window nook), not in `specialLayout.ts` (`web/src/office/interior/layout.ts`).
- Plan: open phone booth styling, or other furniture by the room's purpose. Built: a two-seat booth sofa with a channel-tufted upholstered back and side wings, oak caps and oak legs, no roof and nothing in front (`web/src/office/interior/furnitureKit.ts`).
- Built: `boothPair` puts two booths facing each other across a `coffeeTable` as a meeting nook; each booth gives two seats (`POD.seats`) agents can use (`web/src/office/interior/layout.ts`, `web/src/office/interior/furniture.ts`).
