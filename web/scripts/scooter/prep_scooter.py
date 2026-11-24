# Turns the downloaded scooter (Sketchfab "Electric Scooter (Low-poly, game-ready)" by delandi,
# CC BY 4.0, the .glb download) into public/models/vehicles/scooter.glb:
#
#   blender --background --factory-startup --python scripts/scooter/prep_scooter.py -- <download.glb> public/models/vehicles/scooter.glb
#
# - Metres, forward along three.js +Z, origin on the ground midway between the wheel contacts.
# - Five moving parts as nodes, each pivoted where it moves:
#     Frame       deck, frame, rear fender (the root's child, at the origin)
#     Steer       stem, handlebar, fork, front fender: turns about the raked steering axis
#     FrontWheel  front tyre and rim (a child of Steer), spins on its axle
#     RearWheel   rear tyre and rim, spins on its axle
#     Stand       the parking stand's legs, folds about its hinge
#   The download keeps the deck and the stem in one mesh; it is split by its loose parts.
# - Extras (three.js `userData`): Steer.axis (unit steering axis, three.js frame, pointing up),
#   FrontWheel.radius and RearWheel.radius (metres), Stand.hinge axis.
# - Textures: the "NEAR" wordmark, the deck badge and the QR code are painted out of the base colour;
#   colour 2048², normal and ORM 1024² (`pnpm assets` makes the KTX2 copies).
#
# Coordinates: Blender is z up; the glTF exporter writes (x, y, z) -> three.js (x, z, -y), so
# three.js forward (+Z) is Blender -Y. The download's front points along Blender -X.

import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

src, out = sys.argv[sys.argv.index("--") + 1 :][:2]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
# Each mesh hangs under an empty named after its piece (frontWheel9_Low, ...): keep that name,
# bake every transform into the mesh data and drop the empties.
for o in meshes:
    o["src_piece"] = o.parent.name if o.parent else o.name
    o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
for o in list(bpy.context.scene.objects):
    if o.type != "MESH":
        bpy.data.objects.remove(o)


def piece_name(o):
    return o.get("src_piece", "")


def centroid(o):
    vs = o.data.vertices
    return sum((v.co for v in vs), Vector()) / max(len(vs), 1)


def bounds(o):
    xs = [v.co for v in o.data.vertices]
    return Vector([min(v[i] for v in xs) for i in range(3)]), Vector([max(v[i] for v in xs) for i in range(3)])


# Split the deck-and-stem mesh into its loose parts.
deck = next(o for o in meshes if piece_name(o).startswith("carcass1_"))
bpy.ops.object.select_all(action="DESELECT")
deck.select_set(True)
bpy.context.view_layer.objects.active = deck
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="LOOSE")
bpy.ops.object.mode_set(mode="OBJECT")
pieces = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in pieces:
    if not piece_name(o):
        o["src_piece"] = "carcass1_Low"

FRONT_ROLL = {"frontWheel9", "frontWheel8", "frontWheel4", "frontWheel5", "frontWheel6"}
REAR_ROLL = {"backWheel1", "backWheel3"}


def group_of(o):
    name = piece_name(o).split("_")[0]
    c = centroid(o)
    if name in FRONT_ROLL:
        return "FrontWheel"
    if name in REAR_ROLL:
        return "RearWheel"
    if name == "carcass2":
        return "Stand"
    if name.startswith("handle"):
        return "Steer"
    if name.startswith("frontWheel"):
        return "Steer"  # fork, front fender, suspension
    if name.startswith("backWheel"):
        return "Frame"  # rear fender, rear light
    # carcass pieces: the stem and everything on it sits above the frame's neck.
    return "Steer" if c.z > 1.65 else "Frame"


groups = {}
for o in pieces:
    groups.setdefault(group_of(o), []).append(o)
print("GROUPS", {k: len(v) for k, v in groups.items()})

# Steering axis: the principal direction of the stem tube (the longest carcass1 loose part above the neck).
stem = max((o for o in groups["Steer"] if piece_name(o).startswith("carcass1_")), key=lambda o: (bounds(o)[1] - bounds(o)[0]).z)
pts = np.array([v.co[:] for v in stem.data.vertices])
mean = pts.mean(axis=0)
_, _, vt = np.linalg.svd(pts - mean)
axis = Vector(vt[0]).normalized()
if axis.z < 0:
    axis = -axis
stem_mid = Vector(mean)

wheel_f = bounds(next(o for o in groups["FrontWheel"] if piece_name(o).startswith("frontWheel9")))
wheel_r = bounds(next(o for o in groups["RearWheel"] if piece_name(o).startswith("backWheel1")))
axle_f = (wheel_f[0] + wheel_f[1]) / 2
axle_r = (wheel_r[0] + wheel_r[1]) / 2
radius_f = (wheel_f[1].z - wheel_f[0].z) / 2
radius_r = (wheel_r[1].z - wheel_r[0].z) / 2
stand_lo, stand_hi = bounds(groups["Stand"][0])

# Join each group into one mesh.
parts = {}
for name, objs in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    parts[name] = ob

# Global fix: origin between the wheel contacts, front to Blender -Y, metres (handlebar top 1.20 m).
top = max(bounds(o)[1].z for o in parts.values())
scale = 1.20 / top
mid = Vector(((axle_f.x + axle_r.x) / 2, 0, 0))
fix = Matrix.Diagonal((scale, scale, scale, 1)) @ Matrix.Rotation(math.radians(90), 4, "Z") @ Matrix.Translation(-mid)
for o in parts.values():
    o.data.transform(fix)
rot = Matrix.Rotation(math.radians(90), 3, "Z")
P = lambda v: fix @ v  # noqa: E731
axle_f, axle_r, stem_mid = P(axle_f), P(axle_r), P(stem_mid)
axis = (rot @ axis).normalized()
radius_f *= scale
radius_r *= scale
hinge = P(Vector(((stand_lo.x + stand_hi.x) / 2, 0, stand_hi.z)))

# The steering pivot: where the axis passes the front axle's height.
t = (axle_f.z - stem_mid.z) / axis.z
pivot = stem_mid + axis * t


to_three = lambda v: [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]  # noqa: E731

# Where the rider's feet and hands go: the deck's top between the wheels, and the grips.
deck_top = max(v.co.z for v in parts["Frame"].data.vertices if abs(v.co.x) < 0.06 and -0.2 < v.co.y < 0.25)
steer_vs = [v.co for v in parts["Steer"].data.vertices]
bar_top = max(v.z for v in steer_vs)
grip_vs = [v for v in steer_vs if v.x > 0.15 and v.z > bar_top - 0.1]
grip = sum(grip_vs, Vector()) / len(grip_vs)

root = bpy.data.objects.new("Scooter", None)
bpy.context.scene.collection.objects.link(root)


def pivot_node(name, p, parent):
    """An empty at the pivot holding the part's mesh. The asset pipeline moves a mesh node's own
    transform when it quantizes, so the moving node must not be the mesh."""
    mesh = parts[name]
    mesh.data.transform(Matrix.Translation(-p))
    mesh.location = (0, 0, 0)
    mesh.name = f"{name}Mesh"
    node = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(node)
    node.parent = parent
    node.location = p - (parent.matrix_world.translation if parent is not root else Vector())
    mesh.parent = node
    return node


parts["Frame"].parent = root
steer = pivot_node("Steer", pivot, root)
bpy.context.view_layer.update()
front = pivot_node("FrontWheel", axle_f, steer)
rear = pivot_node("RearWheel", axle_r, root)
stand = pivot_node("Stand", hinge, root)

steer["axis"] = to_three(axis)
steer["grip"] = to_three(grip - pivot)  # left grip, in Steer's frame; the right one mirrors x
front["radius"] = round(radius_f, 4)
rear["radius"] = round(radius_r, 4)
stand["hinge"] = [1, 0, 0]
root["wheelbase"] = round((axle_f - axle_r).length, 4)
root["deck"] = round(deck_top, 4)
print("AXIS", to_three(axis), "PIVOT", to_three(pivot), "R", radius_f, radius_r, "WB", (axle_f - axle_r).length, "SCALE", scale, "DECK", deck_top, "GRIP", to_three(grip))

# --- Textures ----------------------------------------------------------------------------------
mat = parts["Frame"].data.materials[0]
images = {n.image.name: n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image}
base = next(img for img in images.values() if img.file_format == "JPEG" or "jpg" in img.name.lower() or "jpeg" in img.name.lower())


def pixels(img):
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1].copy()  # rows top-down


def put(img, a):
    img.pixels.foreach_set(a[::-1].ravel())


px = pixels(base)
H, W = px.shape[:2]
k = W / 4096


def box(x0, y0, x1, y1):
    return slice(int(y0 * k), int(y1 * k)), slice(int(x0 * k), int(x1 * k))


def copy(dst, dx, dy):
    ys, xs = box(*dst)
    sy = slice(ys.start + int(dy * k), ys.stop + int(dy * k))
    sx = slice(xs.start + int(dx * k), xs.stop + int(dx * k))
    px[ys, xs] = px[sy, sx]


copy((80, 215, 780, 345), 0, 170)  # stem panel wordmark <- teal below it
copy((1595, 180, 1665, 370), -110, 0)  # vertical "near.app" on the panel
copy((180, 1262, 445, 1378), 330, 0)  # deck badge <- grip stripes beside it
ys, xs = box(2462, 3618, 2582, 3740)  # QR card -> the dark frame around it
px[ys, xs] = px[box(2440, 3670, 2450, 3690)].reshape(-1, 4).mean(axis=0)
put(base, px)
base.scale(2048, 2048)
for img in images.values():
    if img is not base:
        img.scale(1024, 1024)
for img in images.values():
    img.pack()

for o in bpy.context.scene.objects:
    if "src_piece" in o:
        del o["src_piece"]
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format="GLB",
    use_selection=False,
    export_extras=True,
    export_yup=True,
    export_apply=False,
    export_image_format="AUTO",
    export_jpeg_quality=88,
    export_animations=False,
)
print("WROTE", out)
