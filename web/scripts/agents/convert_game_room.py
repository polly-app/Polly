"""Cuts the Game Room's realistic pieces out of two Sketchfab downloads (CC-BY, credited in
public/models/interior/CREDITS.md):

    blender -b --factory-startup --python web/scripts/agents/convert_game_room.py -- \
        <bowling_club.glb> <dart_board.glb> <out dir>

- `ball_return.glb` from "Bowling Club" (tiunov.se): one ball return hood with its rack and eight
  balls (the two next to the hood are left out: that is where a returned ball comes to rest). Turned so the hood faces -z (toward the pins when it stands behind a lane pair), scaled
  so the balls are regulation (8.5 in across), centred on x and z, standing on y = 0. The room and
  its other furniture are dropped.
- `dartboard.glb` from "Dart Board" (Friendly Ninja 27): the board body only, the four darts
  dropped. Turned so its face looks along +z, scaled so its rim is a regulation board's (0.2255 m),
  the back face on z = 0 (it hangs on a wall). Its face texture is repainted afterwards by
  `paint_dartboard.mjs` so the rings sit exactly where the shared scoring puts them.

Writes `<name>.png` previews next to the files.
"""

import math
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
CLUB, BOARD, OUT = argv[0], argv[1], argv[2]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def bake_world(objs):
    """Clears parents keeping transforms, applies them, and returns the mesh objects."""
    for o in bpy.data.objects:
        o.select_set(True)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    out = []
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o)
            continue
        o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix()
        out.append(o)
    return out


def keep_only(names):
    for o in list(bpy.data.objects):
        if o.type == "MESH" and not any(o.name.startswith(n) for n in names):
            bpy.data.objects.remove(o)


def join(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def bounds(o):
    vs = [v.co for v in o.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return lo, hi


def export(o, name):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    o.name = name
    path = f"{OUT}/{name}.glb"
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format="GLB", export_yup=True, export_apply=True, export_image_format="AUTO")
    lo, hi = bounds(o)
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    # Blender is Z-up: glTF x = x, y = z, z = -y.
    print(f"EXPORTED {name}: x {lo.x:.3f}..{hi.x:.3f} y {lo.z:.3f}..{hi.z:.3f} z {-hi.y:.3f}..{-lo.y:.3f} tris {tris}")


def preview(o, name, eye, look):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 900, 600
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (0.7, 0.2, 0.6)
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = eye
    cam.rotation_euler = (Vector(look) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 45
    sc.render.filepath = f"{OUT}/{name}.png"
    bpy.ops.render.render(write_still=True)


# --- The ball return -------------------------------------------------------------------------

reset()
bpy.ops.import_scene.gltf(filepath=CLUB)
balls = [f"Bowling_ball{n:03d}" for n in range(20, 30)]
keep_only(["BOWLING BALL STAND WITHOUT BALLS004", *balls])
objs = bake_world(list(bpy.data.objects))
stand = next(o for o in objs if o.name.startswith("BOWLING"))
slo, shi = bounds(stand)
# The hood is at the stand's low-x end: leave out the ball nearest it on each rail.
centre = lambda o: (bounds(o)[0] + bounds(o)[1]) / 2
ball_objs = sorted((o for o in objs if o.name.startswith("Bowling_ball")), key=lambda o: centre(o).x)
rows = {}
for o in ball_objs:
    rows.setdefault(round(centre(o).y, 1), []).append(o)
slots = []
for row in rows.values():
    first = row[0]
    slots.append(centre(first).copy())
    objs.remove(first)
    bpy.data.objects.remove(first)
unit = join(objs)
# Regulation balls: theirs are 0.24 m across.
s = 0.2159 / 0.24
lo, hi = bounds(unit)
c = (lo + hi) / 2
# The hood is at the unit's low-x end (toward the lanes); turn it to face -z (Blender +y).
m = Matrix.Rotation(-math.pi / 2, 4, "Z") @ Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-c.x, -c.y, -lo.z)))
unit.data.transform(m)
for c0 in slots:
    q = m @ c0
    print(f"SLOT x {q.x:.3f} y {q.z:.3f} z {-q.y:.3f}")
export(unit, "ball_return")
preview(unit, "ball_return", (1.6, -1.8, 1.4), (0, 0, 0.35))

# --- The dartboard ---------------------------------------------------------------------------

reset()
bpy.ops.import_scene.gltf(filepath=BOARD)
keep_only(["Cylinder.001"])
objs = bake_world(list(bpy.data.objects))
board = join(objs)
lo, hi = bounds(board)
c = (lo + hi) / 2
# The rim's radius is 0.83 in the file; a regulation board's is 0.2255 m. The face looks along
# Blender +y (the darts stood out that way); turn it half round so it looks along -y (glTF +z),
# then put the back face (now the low-... high y side) on y = 0.
s = 0.2255 / ((hi.x - lo.x) / 2)
m = Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-c.x, -c.y, -c.z)))
board.data.transform(m)
lo, hi = bounds(board)
board.data.transform(Matrix.Translation(Vector((0, -hi.y, 0))))
export(board, "dartboard")
preview(board, "dartboard", (0.25, -0.9, 0.1), (0, 0, 0))
