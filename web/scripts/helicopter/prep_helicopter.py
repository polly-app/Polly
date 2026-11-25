# Turns the downloaded helicopter (Sketchfab "Helicopter" by Sorrie, the glTF download: a light
# single-engine helicopter with a three-blade main rotor and a shrouded tail fan) into
# public/models/vehicles/helicopter.glb:
#
#   blender --background --factory-startup --python scripts/helicopter/prep_helicopter.py -- <download>/scene.gltf public/models/vehicles/helicopter.glb
#
# - Metres, built a size up from the real type (11.2 m rotor, 3.9 m tall) so the office's people sit
#   in its cabin with room over their heads; nose along three.js +Z, origin on the ground under the
#   mast (the skids' underside at y = 0).
# - Moving parts, each an empty holding its mesh (the asset pipeline's quantize moves mesh nodes'
#   own transforms, so a pivot must be an empty):
#     Body   fuselage, skids, cabin, glass (the root's child, at the origin)
#     Rotor  the main rotor head and blades: turns about +Y through the mast
#     Fan    the tail fan inside its shroud: turns about +X
#     Door   the left rear sliding door (with its window, handle and seals): pops out, then slides aft
# - Extras (three.js `userData`): Rotor.radius (blade tip, metres), Fan.radius, Door.slide (aft
#   travel, metres) and Door.pop (outward step first, metres). Empties mark the lights and the seat:
#   Beacon (top of the fin), Belly (under the cabin), NavLeft / NavRight (stabiliser tips),
#   Seat (where the left rear passenger sits: the seat's front edge, cushion height) and Sill (the
#   door's bottom edge, at the opening's middle).
# - Materials: the skids and fittings are dark painted metal (the download's are white chrome), the
#   paint is a satin finish rather than a mirror, and the duplicate textures are shared.
# - Livery: red and gold only. The pale grey body is repainted deep red, the download's blue panels
#   a darker crimson (their shading and panel lines kept), and its white stripes and lettering gold.
#   The cabin's seats share the texture and take the same colours; the darker greys (the instrument
#   panel) are left as they are.
#
# Coordinates: Blender is z up; the glTF exporter writes (x, y, z) -> three.js (x, z, -y), so
# three.js forward (+Z) is Blender -Y. The download's nose points along Blender -Y already, and its
# left side is Blender +X (three.js +X: with +Z forward and +Y up, +X is the left).

import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

src, out = sys.argv[sys.argv.index("--") + 1 :][:2]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

# Bake every transform into the mesh data and drop the empties.
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in meshes:
    o["src"] = o.name.split(".Shape_")[-1].rsplit("_", 1)[0]  # black, interior, body, glass, elise, rotor
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
for o in list(bpy.context.scene.objects):
    if o.type != "MESH":
        bpy.data.objects.remove(o)


def bounds(o):
    vs = [v.co for v in o.data.vertices]
    return Vector([min(v[i] for v in vs) for i in range(3)]), Vector([max(v[i] for v in vs) for i in range(3)])


def by_src(name):
    return next(o for o in bpy.context.scene.objects if o.type == "MESH" and o.get("src") == name)


# Download units: the skids' underside, the mast and the tail fan's hub.
GROUND = min(bounds(o)[0].z for o in meshes)
MAST = Vector((-43.74, -47.315, 0))
FAN = Vector((-42.67, 183.375, 72.765))
# Download units to metres: the real type's size (0.025) and 15 % more.
SCALE = 0.025 * 1.15

# The door: split the meshes on its side into loose parts and take the panel's own pieces.
DOOR_Y = (-112.6, -68.4)


def in_door(o):
    lo, hi = bounds(o)
    if lo.x < -16.5 or hi.x > 0:  # the left side's skin only
        return False
    if lo.y < DOOR_Y[0] or hi.y > DOOR_Y[1]:
        return False
    if lo.z < 32.0 or hi.z > 80.0:  # the rails above and below stay on the body
        return False
    if o.get("src") == "interior":
        return False
    return True


door_parts = []
for o in [by_src("body"), by_src("glass"), by_src("black")]:
    name = o["src"]
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.ops.object.mode_set(mode="OBJECT")
    for p in [q for q in bpy.context.scene.objects if q.type == "MESH" and (q.get("src") == name)]:
        if in_door(p):
            door_parts.append(p)
print("DOOR PARTS", len(door_parts))
door_lo = Vector([min(bounds(p)[0][i] for p in door_parts) for i in range(3)])
door_hi = Vector([max(bounds(p)[1][i] for p in door_parts) for i in range(3)])
print("DOOR BOUNDS", tuple(door_lo), tuple(door_hi))


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


rotor = join([by_src("elise")], "RotorMesh")
fan = join([by_src("rotor")], "FanMesh")
door = join(door_parts, "DoorMesh")
rest = [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in (rotor, fan, door)]
body = join(rest, "Body")
bpy.ops.object.select_all(action="DESELECT")
for o in (body, door):
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-4)
    bpy.ops.object.mode_set(mode="OBJECT")
    o.select_set(False)

# Landmarks, in download units, before the global fix.
rotor_lo, rotor_hi = bounds(rotor)
rotor_r = max(((v.co.x - MAST.x) ** 2 + (v.co.y - MAST.y) ** 2) ** 0.5 for v in rotor.data.vertices)
hub_z = 119.0
fan_r = max(((v.co.y - FAN.y) ** 2 + (v.co.z - FAN.z) ** 2) ** 0.5 for v in fan.data.vertices)
bv = [v.co.copy() for v in body.data.vertices]
fin_top = max((v for v in bv if v.y > 140), key=lambda v: v.z)
belly = min((v for v in bv if -120 < v.y < -40 and abs(v.x - MAST.x) < 6 and v.z > GROUND + 10), key=lambda v: v.z)
nav_l = max(bv, key=lambda v: v.x)
nav_r = min(bv, key=lambda v: v.x)
print("FIN", tuple(fin_top), "BELLY", tuple(belly), "NAVL", tuple(nav_l), "NAVR", tuple(nav_r), "ROTOR R", rotor_r, "FAN R", fan_r)

# Global fix: origin on the ground under the mast, metres.
fix = Matrix.Diagonal((SCALE, SCALE, SCALE, 1)) @ Matrix.Translation(Vector((-MAST.x, -MAST.y, -GROUND)))
P = lambda v: fix @ Vector(v)  # noqa: E731
for o in (body, rotor, fan, door):
    o.data.transform(fix)

hub = P((MAST.x, MAST.y, hub_z))
fan_c = P(FAN)
door_c = P(((door_lo.x + door_hi.x) / 2, (door_lo.y + door_hi.y) / 2, (door_lo.z + door_hi.z) / 2))
door_w = (door_hi.y - door_lo.y) * SCALE


def pivot(name, mesh, at, parent=None, extras=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location = at
    if parent:
        e.parent = parent
    mesh.data.transform(Matrix.Translation(-at))
    mesh.parent = e
    mesh.location = (0, 0, 0)
    for k, v in (extras or {}).items():
        e[k] = v
    return e


root = bpy.data.objects.new("Helicopter", None)
bpy.context.scene.collection.objects.link(root)
body.parent = root
pivot("Rotor", rotor, hub, root, {"radius": rotor_r * SCALE})
pivot("Fan", fan, fan_c, root, {"radius": fan_r * SCALE})
pivot("Door", door, door_c, root, {"slide": door_w * 0.9, "pop": 0.05, "width": door_w})


def mark(name, at):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location = at
    e.parent = root


mark("Beacon", P(fin_top) + Vector((0, 0, 0.04)))
mark("Belly", P(belly) - Vector((0, 0, 0.03)))
mark("NavLeft", P(nav_l) + Vector((0.02, 0, 0)))
mark("NavRight", P(nav_r) - Vector((0.02, 0, 0)))
# The rear bench's left seat: inboard of the door, its front edge at the door's middle.
sill = P((door_hi.x, (door_lo.y + door_hi.y) / 2, door_lo.z))
mark("Sill", sill)
mark("Seat", Vector((sill.x - 0.45, sill.y + 0.1, P((0, 0, 50.5)).z)))

# Materials.
mats = {m.name: m for m in bpy.data.materials}


def bsdf(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def setv(m, key, value):
    b = bsdf(m)
    for l in list(b.inputs[key].links):
        m.node_tree.links.remove(l)
    b.inputs[key].default_value = value


if "black" in mats:
    setv(mats["black"], "Base Color", (0.045, 0.047, 0.05, 1))
    setv(mats["black"], "Metallic", 0.35)
    setv(mats["black"], "Roughness", 0.5)
if "body" in mats:
    setv(mats["body"], "Roughness", 0.3)
if "glass" in mats:
    setv(mats["glass"], "Metallic", 0.1)
    setv(mats["glass"], "Roughness", 0.06)
for name in ("elise", "rotor"):
    if name in mats:
        setv(mats[name], "Metallic", 0.6)
        setv(mats[name], "Roughness", 0.42)


# Shared textures: the body's atlas is the interior's too, and the rotor's image the fan's.
def image_of(m):
    n = next((n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"), None)
    return n


for a, b in (("interior", "body"), ("rotor", "elise")):
    if a in mats and b in mats:
        na, nb = image_of(mats[a]), image_of(mats[b])
        if na and nb:
            na.image = nb.image

# Livery: blue to deep red, white to gold (sRGB values, as the image stores them).
BLUE = np.array([0.0, 0.482, 0.859])
RED = np.array([0.56, 0.05, 0.07])
CRIMSON = np.array([0.38, 0.03, 0.05])
GOLD = np.array([0.84, 0.6, 0.16])
GREY = 0.78


def repaint(img):
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    rgb = px[:, :3]
    # Each pixel as a mix of the livery blue (its weight, and its own brightness) and something
    # else: anti-aliased edges are unmixed so they blend into the new colours without fringes.
    wb = np.clip((rgb[:, 2] - rgb[:, 0]) / (BLUE[2] - BLUE[0]), 0, 1)[:, None]
    shade = np.clip(rgb[:, 2:3] / BLUE[2], 0, 1.2)
    rest = (rgb - wb * BLUE * shade) / np.maximum(1 - wb, 1e-3)
    rest = np.clip(rest, 0, 1)
    # What is left is white (stripes, lettering) or the grey body: white goes gold.
    lum = rest.min(axis=1, keepdims=True)
    wg = np.clip((lum - 0.88) / 0.08, 0, 1)
    # The pale grey body (a light, unsaturated grey) goes red, keeping its shading.
    sat = rest.max(axis=1, keepdims=True) - lum
    mean = rest.mean(axis=1, keepdims=True)
    wr = np.clip((mean - 0.55) / 0.12, 0, 1) * np.clip((0.12 - sat) / 0.06, 0, 1) * (1 - wg)
    rest = rest * (1 - wr) + RED * np.clip(mean / GREY, 0, 1.15) * wr
    rest = rest * (1 - wg) + GOLD * np.minimum(lum * 1.02, 1) * wg
    px[:, :3] = rest * (1 - wb) + CRIMSON * shade * wb
    # Saved and loaded again as its own image: the imported one is packed, and the exporter would
    # write its original bytes.
    path = os.path.join(tempfile.mkdtemp(), "body_livery.jpg")
    out_img = bpy.data.images.new("body_livery", w, h)
    out_img.pixels.foreach_set(px.ravel())
    out_img.filepath_raw = path
    out_img.file_format = "JPEG"
    out_img.save()
    livery = bpy.data.images.load(path)
    print("REPAINTED", img.name, w, h)
    return livery


if "body" in mats and image_of(mats["body"]):
    old_img = image_of(mats["body"]).image
    new_img = repaint(old_img)
    for m in bpy.data.materials:
        if m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image == old_img:
                    n.image = new_img

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format="GLB",
    use_selection=True,
    export_extras=True,
    export_yup=True,
    export_apply=False,
    export_image_format="AUTO",
)
print("EXPORTED", out, "hub", tuple(hub), "fan", tuple(fan_c), "door", tuple(door_c), "door width", door_w, "sill", tuple(sill))
