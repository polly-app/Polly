# Game Room v3: a real game room

The Game Room (HQ level 26) plays well now, but it does not feel like a game room. Walking out of
the lift you see an office floor with games scattered over it: a white grid ceiling with
fluorescent strip lights, a navy carpet with confetti, light wood patches under the lounges, and
a lot of empty floor between pieces. Darts hangs on the Core's west face in the north-west pocket,
behind everything, so it is hard to find. The table games (pool, table tennis, air hockey,
foosball) and the arcade cabinets are simple code-built shapes.

v3 makes it a social club after dark: a darker, warmer room lit in pools over each game, real
models for every game and piece of furniture, a floor made of zones instead of one carpet, and a
darts bay you see the moment the lift opens. The games' stations (`GAME_ROOM_PLAN` in
`web/src/office/interior/gameRoom.ts`) move with the layout, so the games keep working.

## The floor plan

The plate is an octagon about 34 m across (|x|, |z| up to 17, chamfers at |x| + |z| = 27). The
Core and the lift are at the north edge (x -4 to 4, z -16.9 to -12.5); you step out facing south.
The bowling lanes stay along the east glass (they are regulation length and fill that side).

```
              north glass
     .----------------------------------------.
    /  chess     |  CORE  |   ARCADE ALCOVE     \
   /   library   | + lift |  cabinets, pinball,  \
  |    lounge    '---++---'  claw, neon     B     |
  |  (quiet,         ||                     O  L  |
  |   leather)  DARTS||  arrival            W  A  |
  |            BAY  =|| (neon sign)         L  N  |
  |  west      wall  ||                     I  E  |
  |  glass      TABLE SPORTS     BILLIARDS  N  S  |
  |             tennis, air      pool table G     |
  |  DRAWING    hockey on a      + pendant,       |
  |  CORNER     sports floor     foosball         |
  |               LOUNGE: sectional, bean bags,   |
   \              big screen         BOWLING     /
    \   BAR: counter + back bar, stools,  seats /
     '----------------------------------------'
              front glass (plaza)
```

- **Darts bay** (moved): a freestanding feature wall about 3.5 m wide on the west side, around
  x -10, its face turned east toward the lift, so the board is in view as the doors open. The
  board in a wooden cabinet with an LED ring light, the score screen beside it, a lit DARTS neon
  above, a throw mat with the oche line at 2.37 m, and a high table with stools behind the line.
  The wall also shields the chess lounge behind it.
- **Arcade alcove**: the north-east pocket beside the Core. Upright cabinets (keeping our own
  games' screen art), two pinball machines and a claw machine along the walls, dark carpet, neon.
- **Billiards**: between the Core and the lanes, the pool table under its long pendant, a cue
  rack on a wall, high tables at the edge. Foosball beside it.
- **Table sports**: table tennis and air hockey together on a rubber sports floor in the middle.
- **Lounge**: a sectional and bean bags facing a big screen (the day's board), on a rug.
- **Bar**: the snack bar becomes a real bar along the front glass: counter, back bar with
  shelves, bar stools, high tables, a jukebox.
- **Chess library lounge**: along the west glass behind the darts wall, leather armchairs,
  shelves and warm lamps.
- **Drawing corner**: stays by the west glass to the south, restyled to match.
- **Bowling concourse**: behind the approaches, settees, a ball rack and a shoe shelf, lane
  lights over the approach.

## Floor, ceiling and light

- Floor: dark polished concrete as the base; smoked oak herringbone under the lounge, the bar
  and the chess library; a patterned commercial carpet in the arcade alcove and the bowling
  concourse; rubber sports flooring under table tennis and air hockey. The confetti carpet goes.
- Ceiling: dark on this floor only (charcoal acoustic, or an exposed black deck), so the room
  reads as evening and the lights read as pools.
- Light: warm pendants over the pool table and the high tables, track spots on the darts board
  and the arcade, the bowling lane lights, neon signs (GAME ROOM, DARTS, ARCADE, BAR), LED strip
  under the bar counter. Lightmaps and furniture occlusion re-baked (`pnpm bake --only amenity`,
  `pnpm bake:ao`).

## Assets

Textures are CC0 scans the texture script fetches itself (`pnpm textures --fetch`, Poly Haven and
ambientCG). The 3D models are downloaded by hand (Sketchfab needs a sign-in), converted with the
existing scripts and optimised. The list of models to download is below.

### To download by hand (Sketchfab, CC BY 4.0: credit the author)

On each page: Download, then the glTF / GLB option. Heavy ones get decimated and their textures
downscaled when converted.

| For | Model | Author | Tris |
|---|---|---|---|
| Pool table | [Pool Table Traditional](https://sketchfab.com/3d-models/pool-table-traditional-e0b938c0c2e74eb794a49ebde2543977) | fizyman | 24k |
| Pool light | [Pool Table Light](https://sketchfab.com/3d-models/pool-table-light-2048px-d7537bc94e464de1949614f97d064964) | Mark Peters | 82k |
| Table tennis | [Professional Table Tennis](https://sketchfab.com/3d-models/professional-table-tennis-8c8b2394d0634d0ea2507df09ea1bf3d) | archmark25 | 112k |
| Foosball | [Foosball Table](https://sketchfab.com/3d-models/foosball-table-1303a318d4584639acef729b9fd296fc) | owestgate | 12k |
| Air hockey | [Air Hockey](https://sketchfab.com/3d-models/air-hockey-d5d89d567fc540349671cc2a82ef4921) | DIWAD | 6k |
| Arcade cabinet | [arcade machine](https://sketchfab.com/3d-models/arcade-machine-a914bf3651e3496ea708dc0782eca212) | Logotyp | 13k |
| Pinball | [Pinball Machine](https://sketchfab.com/3d-models/pinball-machine-cc2a49ca2ad14910abce89b5a78bb09f) | Ranguel | 64k |
| Jukebox | [Jukebox](https://sketchfab.com/3d-models/jukebox-f93f606c43f8454fa428b6c365ac789b) | SamTheCaribbean | 23k |
| Claw machine | [Claw Machine](https://sketchfab.com/3d-models/claw-machine-1bb221027d914639907eb6ea7f1551af) | Victoria Reinhold | 12k |
| Dartboard cabinet | [Dartboard Cabinet](https://sketchfab.com/3d-models/dartboard-cabinet-f93c95cd9f0441cbbb1a790511ac8036) | Ruslan Maer | 9k |
| Darts | [Grandmaster dart](https://sketchfab.com/3d-models/grandmaster-dart-41f3016fe2d84abe95da511a9d0788bd) | koimmy | 0.5k |
| Bar counter | [Pub counter](https://sketchfab.com/3d-models/pub-counter-e3fe5390541649a0bb4dee299e3b07e7) | chris_models | 11k |
| Back bar | [Wooden Back Bar Cabinet](https://sketchfab.com/3d-models/wooden-back-bar-cabinet-4096px-a1961b9e5a7043fb9a70b855e947e27f) | Mark Peters | 23k |
| Bar stool | [Dima upholstered barstool](https://sketchfab.com/3d-models/dima-upholstered-barstool-2be0e4efd95d4b9b9740eeeaae318af6) | Andriano Milanovic | 38k |
| Bean bag | [Simple Bean Bag](https://sketchfab.com/3d-models/simple-bean-bag-64d111cec3d842f09cbb8c68b1e49c8d) | AleixoAlonso | 12k |
| Sectional sofa | [Large Corner Sectional Sofa](https://sketchfab.com/3d-models/large-corner-sectional-sofa-1680cc4638ba4902ada718b8b03f6a4b) | Spookyghostboo | 22k |
| Pendant (Edison) | [Bar Ceiling Light](https://sketchfab.com/3d-models/bar-ceiling-light-2048px-2ba27702aabe4d37822956a2b7bf43d8) | Mark Peters | 8k |
| Track spotlight | [Illumo track light](https://sketchfab.com/3d-models/051017-illumo-lightstar-track-light-74150f7ca6064f47814e44739357a8a1) | LIGHTSTAR GROUP | 9k |
| Trophy | [Golden Trophy](https://sketchfab.com/3d-models/golden-trophy-79389eecca164e27a75d362fbbecfe3b) | Incg5764 | 7k |
| Shoe rack (bowling) | [Shoes Rack](https://sketchfab.com/3d-models/shoes-rack-af88dbd327fa47ecbaa229231be7aada) | Francesco Coldesina | 48k |
| Plants | [Tropical Plants Pack M02P](https://sketchfab.com/3d-models/tropical-plants-pack-m02p-2f093afb792742438f0f7ba7eaab90f0) | MozzarellaARC | 47k (15 plants) |

### Free downloads that need no sign-in (CC0: Poly Haven, ambientCG)

Fetched by the scripts, no credit needed.

- Models (Poly Haven): `industrial_wall_sconce`, `modern_ceiling_lamp_01`, `steel_frame_shelves_03`
  (trophy shelf), `hanging_picture_frame_01` (posters), `potted_plant_01`.
- Textures: dark polished concrete (ambientCG Concrete017), dark herringbone (WoodFloor014),
  rubber sports floor (Rubber001), dark carpet (Carpet004, with a pattern drawn over it), acoustic
  felt (Fabric034), black steel (Metal027), black brick for the darts wall (Bricks058), green felt
  and black leather (Fabric018, Leather026).

### Second list: the game stations (Sketchfab, CC BY 4.0)

| Station | For | Model | Author |
|---|---|---|---|
| Chess | Game table | [Small Antique Table Asset](https://sketchfab.com/3d-models/small-antique-table-asset-036d3d0f15a14cff8e1c122072ef87d2) | Paris |
| Chess | Leather club chair | [Leather Armchair (gamedev)](https://sketchfab.com/3d-models/leather-armchair-gamedev-b7235310a7a74d10b591b85a1b16437b) | VITALIY MARUSEV |
| Chess | Bookcases with books | [Wooden Bookcases with Books](https://sketchfab.com/3d-models/wooden-bookcases-with-books-d0618ac16b2a4a87b9b6c7d5e6765626) | Matthew Collings |
| Chess | Banker's lamp | [Desk lamp](https://sketchfab.com/3d-models/desk-lamp-b9458e04d30e4b6284d46d35880a9b95) | HASSAN |
| Chess | Brass floor lamp | [Classic Brass Floor Lamp](https://sketchfab.com/3d-models/classic-brass-floor-lamp-free-6a622c7295c64317bcf8166ff23f9aa5) | Paulo Petrone |
| Chess | Side table | [Antique Table](https://sketchfab.com/3d-models/antique-table-39a58c86837b4baaa67e325e87a7387d) | Luke Arkell |
| Chess | Globe | [Antique Globe](https://sketchfab.com/3d-models/antique-globe-78b47132c6be42bcb664545a69b380d9) | Matthew Collings |
| Chess | Book stacks | [Antique Book Set](https://sketchfab.com/3d-models/antique-book-set-a7e1164cca004a65ab53ce0e8553586c) | FrodoUndead |
| Chess | Decanter and glass | [Whiskey Decanter/Glass](https://sketchfab.com/3d-models/whiskey-decanter-glass-lowpoly-7fa1cffa9f9243c48582aaf9dfa3a4a4) | Mark Peters |
| Bowling | Retro lane-side booth | [Restaurant Building Corner Booth](https://sketchfab.com/3d-models/restaurant-building-corner-booth-ca9ed87062694ff2a2521c44484f1a9a) | jimbogies |
| Bowling | Bowler's table and settee | [2K Textured Diner Booth w/ Table](https://sketchfab.com/3d-models/2k-textured-diner-booth-w-table-59ee2b398dbd49a98b2a136e730a4182) | Kimbell Whatley |
| Bowling | Ball for the rack | [Bowling ball](https://sketchfab.com/3d-models/bowling-ball-5d31d395e0e24138900065b642ac8299) | Diversant-ka |
| Bowling | Bag | [Sports Bag](https://sketchfab.com/3d-models/sports-bag-4f3da061584a4c51be8cb4a54b7586a2) | Zeps3D |
| Draw & guess | Easel | [Easel with painting](https://sketchfab.com/3d-models/easel-easel-with-painting-449501e5ac704151b2f913649617dc7c) | Every 3D |
| Draw & guess | Rolling screen stand | [Universal Mobile Cart for Interactive Whiteboard](https://sketchfab.com/3d-models/universal-mobile-cart-for-interactive-whiteboard-e10533d1ffda4d85ac3b382a7a1c8f38) | FurryPawsDesigns |
| Draw & guess | Rolling chalkboard | [Reversible Chalkboard](https://sketchfab.com/3d-models/reversible-chalkboard-7c2682ee49404e26b65bca26dd29a9c8) | //[imai] |
| Draw & guess | Drawing table | [Industrial drawing table](https://sketchfab.com/3d-models/industrial-drawing-table-44899b517a274ed1ae6ebe74d58fb58d) | Savinien B. |
| Draw & guess | Pouf | [Designer Pouf Ottoman 01](https://sketchfab.com/3d-models/designer-pouf-ottoman-01-1f47f62607204b56a4746216bc2c4b05) | Raphael Escamilla |
| Draw & guess | Armchair | [Modern Upholstered Armchair](https://sketchfab.com/3d-models/modern-upholstered-armchair-4096px-fd402ff0f1654eb4b5ec20a832b6895c) | Mark Peters |
| Draw & guess | Paint brush | [CC0 – Paint Brush 3](https://sketchfab.com/3d-models/cc0-paint-brush-3-5e38a7f8f1dd44cf859b23258c471445) | plaggy |

CC0 from Poly Haven, fetched by the scripts: `stationery_supplies` (pens in a cup) for the drawing
corner. Built in code: the bowling ball rack, scoring console and shoes, the chess clock, paint cups
and marker jars, the rug.

### Built in code instead

The high-top tables, downlights, LED strips, neon signs and pool balls: the free models for these
are weak, and simple shapes with the textures above look better.

## Work

1. Layout: new `GAME_ROOM_PLAN` and `amenityFurniture` placements, zones and floor patches; the
   darts station moves with its wall; the layout checks in `specialLayout.ts` updated.
2. Finish: floor finishes per zone, the dark ceiling and the fixtures for this floor
   (`shellFinish.ts`), neon signs.
3. Models: convert and optimise each download, list them in the model manifest and credits.
4. Bakes: lightmap and furniture occlusion for level 26.
5. Check: walk the floor in the light theme, each game's camera and prompt still right, frame
   time against the perf baseline.
