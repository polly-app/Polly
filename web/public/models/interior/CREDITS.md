# Interior models and textures

Poly Haven (CC0, no attribution required): lounge_chair, arm_chair, ottoman, pillows,
coffee_table, coffee_table_round, side_table, credenza, shelf_steel, shelf_cubes, plant_large,
plant_medium, plant_small, plant_pachira, plant_calathea, plant_anthurium, pendant, desk_lamp,
art_1, art_2, vase_1, vase_2, clock, notepads; and the textures in `public/textures/interior/`
(oak_veneer_01, walnut_veneer, fabric_pattern_07, marble_01, terrazzo_tiles, herringbone_parquet,
plaster_grey_04). https://polyhaven.com

Poly Haven (CC0) for the CEO suite, converted with gltf-transform (meshopt, WebP ≤ 1024 px,
decor ≤ 512 px and simplified): sofa_leather ("sofa_02"), lounge_mid ("mid_century_lounge_chair"),
guest_chair ("modern_arm_chair_01"), books ("book_encyclopedia_set_01"), bust ("marble_bust_01"),
vase_brass ("brass_vase_01"), plant_pot ("potted_plant_04"). The CEO bookcases use shelf_cubes
("wooden_display_shelves_01") and the credenzas credenza ("modern_wooden_cabinet").

Built by script (no source model): laptop, by `web/scripts/agents/build_laptop.py` (Blender): an
open 14-inch class laptop, keys, trackpad, hinge and bezel modelled from simple shapes, about 5.9k
triangles, no textures, nothing branded.

Built by script for the Meeting floor (no source model, no textures; the office swaps in its own
oak, walnut, brass and ceramic surfaces by material name):
- round_table: the round conference table for 12, by `web/scripts/agents/build_round_table.py`
  (Blender): an oak top 5.2 m across with an eased edge, twelve frosted place panels, a twelve-point
  compass star inlay in two woods inside a brass ring, an oak drum base on a dark plinth. About 4.1k
  triangles.
- coffee_set: the coffee point's espresso machine, grinder and tray of cups, by
  `web/scripts/agents/build_coffee_set.py` (Blender). About 1.8k triangles, nothing branded.

Sketchfab (CC Attribution 4.0):
- monitor_ultrawide: "Ultrawide Monitor" by dylanheyes,
  https://sketchfab.com/3d-models/f84d24b6df3648d884fd9be9c8007dd4
- office_chair: "Ergonomic mesh office chair" by guillaumecrz,
  https://sketchfab.com/3d-models/cd5ef0305d8545dd8cd934ebb99cf7d5
- desk_sitstand: "(CS) Ascend - Sit-stand, Workstation, Black" by chairsolutions,
  https://sketchfab.com/3d-models/b7341ee22ddd43efaef9ad3016a224f3
- ball_return: the ball return hood, rack and eight balls from "Bowling Club" by tiunov.se,
  https://sketchfab.com/3d-models/bowling-club-0b8fae45fcda4fe78f93bb2a899401a6 (cut out of the
  room and scaled to regulation balls by `web/scripts/agents/convert_game_room.py`).
- dartboard: the board from "Dart Board" by Friendly Ninja 27,
  https://sketchfab.com/3d-models/dart-board-01c7918e11c646b4886d43c45dc323a3 (its darts left
  out; its face repainted to a regulation board by `web/scripts/agents/paint_dartboard.mjs`).

ambientCG (CC0, no attribution required), https://ambientcg.com, converted to WebP (≤ 1024 px)
in `public/textures/interior/`:
- carpet_loop: "Carpet012" (its normal map gives the carpet tiles their pile).
- oak_planks: "WoodFloor051".
- terrazzo_white: "Terrazzo013".
- marble_carrara: "Marble012" (the lobby floor).

StockSnap (CC0 1.0, no attribution required), https://stocksnap.io, found through Openverse: the
photographs in the framed art (art_1, art_2), cropped to each frame's picture, as WebP and KTX2
`public/textures/interior/art_<photo>_diff.*` (see `src/office/interior/artPhotos.ts`):
- pastel_ocean: "Pastel Ocean" by Ethan Brooke, https://stocksnap.io/photo/pastel-ocean-DKICLDWSO6
- desert_dune: "Aerial Desert" by Burst, https://stocksnap.io/photo/aerial-desert-F2VGKNCX5U
- stone_glass: "Architecture Abstract" by Bob Richards,
  https://stocksnap.io/photo/architecture-abstract-UHFFZQUMIZ
- sand_waves: "Abstract Shapes" by Bango Renders, https://stocksnap.io/photo/abstract-shapes-AGYUJILSQ2
- cloud_sunrise: "Mountains Landscape" by Matt Flores,
  https://stocksnap.io/photo/mountains-landscape-52TDQG1GNL
- mountain_lake: "Mountains Landscape" by Samuel Scrimshaw,
  https://stocksnap.io/photo/mountains-landscape-AMFPQPAV06
- ocean_coast: "Ocean Coast" by Matt Bango, https://stocksnap.io/photo/ocean-coast-TNCJQJEYXS
- lake_reflection: "Lake Reflection" by Holly's Coastal View,
  https://stocksnap.io/photo/lake-reflection-HIH5SPV3AY

All files were simplified and recompressed (meshopt geometry, WebP textures) for the app; the
desk's ground plane was removed and its top retextured in oak.

Supplied by the project owner (converted in Blender, simplified and recompressed):
- sofa_curved: the "Jacques" curved velvet sofa from a Minotti Lawrence / Clan seating set (FBX).
- floor_lamp: the "Theia" floor lamp from the same set.
- tablet: the desk tablet, from "ipad_pro" (ASCII FBX 7.3), converted by
  `web/scripts/agents/convert_tablet.py`. Only the plain parts are kept (body shell, back plate,
  front glass, screen); the logo, camera cluster, front camera, buttons, connector, speaker grilles
  and antenna lines are dropped, the cut-outs they leave are covered with plain plates, the
  materials are replaced, and a simple stand built in the script is added. About 3.5k triangles,
  no textures. Where the file was downloaded from and its licence were not recorded.
Check each source's licence before shipping outside the hackathon.
- exec_desk, exec_chair: the executive L-desk and leather chair from "office_desk" (FBX); the desk's
  missing wood texture is replaced by the walnut veneer above.
- team_board_frame: the housing of "hanging_monitor" (FBX): its screen mesh removed (the wall task
  board is drawn in its place), one material with the albedo texture at 512 px, 2,360 triangles.
  Stretched to the board's size on a team floor. No logo, stand or buttons.
- handover_folders: two binders with their papers from "Folders" (.blend): the subdivision and the
  missing cover image dropped, four flat untextured materials, 328 triangles. Shown on a team
  Lead's desk once the team's work is handed over.

The Game Room's furniture (docs/plans/game-room-v3.md), from Sketchfab under CC BY 4.0, converted by
`web/scripts/agents/convert_game_room_v3.py` (cleaned, turned, scaled, simplified, textures shrunk):
- air_hockey: "Air Hockey" by DIWAD, https://sketchfab.com/3d-models/air-hockey-d5d89d567fc540349671cc2a82ef4921
- arcade_cabinet: "arcade machine" by Logotyp, https://sketchfab.com/3d-models/arcade-machine-a914bf3651e3496ea708dc0782eca212; its monitor picture (another company's game title) painted black; our own games show on its screen.
- pendant_edison: "Bar Ceiling Light - 2048px²" by Mark Peters, https://sketchfab.com/3d-models/bar-ceiling-light-2048px2-2ba27702aabe4d37822956a2b7bf43d8
- claw_machine: "Claw Machine" by Victoria Reinhold, https://sketchfab.com/3d-models/claw-machine-1bb221027d914639907eb6ea7f1551af
- dart_cabinet: "Dartboard Cabinet" by Ruslan Maer, https://sketchfab.com/3d-models/dartboard-cabinet-f93c95cd9f0441cbbb1a790511ac8036; its own board cut out (the regulation board hangs in its place) and the brand line on the doors' chalk boards painted out.
- bar_stool: "Dima upholstered barstool" by Andriano Milanovic, https://sketchfab.com/3d-models/dima-upholstered-barstool-2be0e4efd95d4b9b9740eeeaae318af6
- foosball_table: "Foosball Table" by owestgate, https://sketchfab.com/3d-models/foosball-table-1303a318d4584639acef729b9fd296fc
- trophy: "Golden Trophy" by Incg5764, https://sketchfab.com/3d-models/golden-trophy-79389eecca164e27a75d362fbbecfe3b
- jukebox: "Jukebox" by SamTheCaribbean, https://sketchfab.com/3d-models/jukebox-f93f606c43f8454fa428b6c365ac789b
- sofa_sectional: "Large Corner Sectional Sofa" by VR.Space, https://sketchfab.com/3d-models/large-corner-sectional-sofa-1680cc4638ba4902ada718b8b03f6a4b
- pinball: "Pinball Machine" by Ranguel, https://sketchfab.com/3d-models/pinball-machine-cc2a49ca2ad14910abce89b5a78bb09f
- pool_light: "Pool Table Light - 2048px²" by Mark Peters, https://sketchfab.com/3d-models/pool-table-light-2048px2-d7537bc94e464de1949614f97d064964
- pool_table: "Pool Table Traditional" by fizyman, https://sketchfab.com/3d-models/pool-table-traditional-e0b938c0c2e74eb794a49ebde2543977; its lamp and cues dropped.
- table_tennis: "Professional Table Tennis" by archmark25, https://sketchfab.com/3d-models/professional-table-tennis-8c8b2394d0634d0ea2507df09ea1bf3d
- bar_counter: "Pub counter" by chris_models, https://sketchfab.com/3d-models/pub-counter-e3fe5390541649a0bb4dee299e3b07e7; its stools dropped.
- shoe_rack: "Shoes Rack" by Francesco Coldesina, https://sketchfab.com/3d-models/shoes-rack-af88dbd327fa47ecbaa229231be7aada
- bean_bag: "Simple Bean Bag" by AleixoAlonso, https://sketchfab.com/3d-models/simple-bean-bag-64d111cec3d842f09cbb8c68b1e49c8d
- back_bar: "Wooden Back Bar Cabinet - 4096px²" by Mark Peters, https://sketchfab.com/3d-models/wooden-back-bar-cabinet-4096px2-a1961b9e5a7043fb9a70b855e947e27f
- track_spot: "051017 Illumo Lightstar track light" by LIGHTSTAR GROUP, https://sketchfab.com/3d-models/051017-illumo-lightstar-track-light-74150f7ca6064f47814e44739357a8a1
- plant_banana, plant_palm, plant_monstera, plant_fern: "Tropical Plants Pack M02P" by MozzarellaARC, https://sketchfab.com/3d-models/tropical-plants-pack-m02p-2f093afb792742438f0f7ba7eaab90f0; four plants cut out of the pack.
- chesterfield: "Leather Armchair (gamedev)" by VITALIY MARUSEV, https://sketchfab.com/3d-models/leather-armchair-gamedev-b7235310a7a74d10b591b85a1b16437b
- bookcase_tall, bookcase_small: "Wooden Bookcases with Books" by Matthew Collings, https://sketchfab.com/3d-models/wooden-bookcases-with-books-d0618ac16b2a4a87b9b6c7d5e6765626; the two bookcases split apart.
- bankers_lamp: "Desk lamp" by HASSAN, https://sketchfab.com/3d-models/desk-lamp-b9458e04d30e4b6284d46d35880a9b95
- floor_lamp_brass: "Classic Brass Floor Lamp | Free" by paulopetrone, https://sketchfab.com/3d-models/classic-brass-floor-lamp-free-6a622c7295c64317bcf8166ff23f9aa5
- side_table_antique: "Antique Table" by Luke Arkell, https://sketchfab.com/3d-models/antique-table-39a58c86837b4baaa67e325e87a7387d
- globe: "Antique Globe" by mtcollings, https://sketchfab.com/3d-models/antique-globe-78b47132c6be42bcb664545a69b380d9
- decanter: "Whiskey Decanter/Glass (LowPoly)" by Mark Peters, https://sketchfab.com/3d-models/whiskey-decanterglass-lowpoly-7fa1cffa9f9243c48582aaf9dfa3a4a4
- diner_booth: "2K Textured Diner Booth w/ Table" by KimbellWhatley, https://sketchfab.com/3d-models/2k-textured-diner-booth-w-table-59ee2b398dbd49a98b2a136e730a4182
- sports_bag: "Sports Bag" by Janis Zeps, https://sketchfab.com/3d-models/sports-bag-4f3da061584a4c51be8cb4a54b7586a2
- drawing_table: "Industrial drawing table" by Savinien B., https://sketchfab.com/3d-models/industrial-drawing-table-44899b517a274ed1ae6ebe74d58fb58d
- chalkboard: "Reversible Chalkboard" by Spacesea, https://sketchfab.com/3d-models/reversible-chalkboard-7c2682ee49404e26b65bca26dd29a9c8
- corner_booth: "Restaurant Building Corner Booth" by jimbogies, https://sketchfab.com/3d-models/restaurant-building-corner-booth-ca9ed87062694ff2a2521c44484f1a9a; its curved leather seat only (the room round it and its table base dropped).
- easel: "Easel | Мольберт | Easel with painting" by Every 3D, https://sketchfab.com/3d-models/easel-easel-with-painting-449501e5ac704151b2f913649617dc7c; the easel with a painting only.
- accent_chair: "Modern Upholstered Armchair - 4096px²" by Mark Peters, https://sketchfab.com/3d-models/modern-upholstered-armchair-4096px2-fd402ff0f1654eb4b5ec20a832b6895c
- pouf: "Designer Pouf Ottoman 01" by Raphael Escamilla, https://sketchfab.com/3d-models/designer-pouf-ottoman-01-1f47f62607204b56a4746216bc2c4b05
- paint_brushes: "CC0 - Paint Brush 3" by plaggy, https://sketchfab.com/3d-models/cc0-paint-brush-3-5e38a7f8f1dd44cf859b23258c471445
