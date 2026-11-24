"""Builds the Meeting floor's coffee set, `coffee_set.glb`, from scratch (no source model).

    blender -b --factory-startup --python web/scripts/agents/build_coffee_set.py -- <out.glb> [preview.png]

What stands on the coffee point's credenza: a compact espresso machine (a steel body with a dark
front panel, a group head and portafilter, a drip tray, a steam wand), a grinder with its bean
hopper beside it, and an oak tray with four white cups and a milk jug. Nothing branded.

Parts by material, which the office replaces per theme (interior/modelKit.ts): `Steel`, `Dark`,
`Ceramic`, `Wood` and `Glass` (the hopper).

Result: origin under the middle of the set on the credenza top, +Y up, the machine's front toward
+Z, 0.86 m wide, about 3k triangles, no textures.
"""

import math
import sys

import bmesh
import bpy

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return m


MATS = {
    "Steel": material("Steel", (0.78, 0.78, 0.8), 1.0, 0.3),
    "Dark": material("Dark", (0.04, 0.04, 0.045), 0.0, 0.45),
    "Ceramic": material("Ceramic", (0.93, 0.92, 0.9), 0.0, 0.3),
    "Wood": material("Wood", (0.62, 0.47, 0.32), 0.0, 0.5),
    "Glass": material("Glass", (0.75, 0.8, 0.82), 0.0, 0.1),
}

# Blender frame: X right, Y away from the viewer (glTF -Z), Z up. The front faces -Y here, which
# the glTF export turns into +Z.
parts = []


def add(obj, mat):
    obj.data.materials.append(MATS[mat])
    parts.append(obj)
    return obj


def box(cx, cy, z0, sx, sy, sz, mat, bevel=0.004):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, z0 + sz / 2))
    o = bpy.context.active_object
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = o.modifiers.new("b", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier="b")
    return add(o, mat)


def cyl(cx, cy, z0, r, h, mat, seg=20, r_top=None, cap=True):
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r, radius2=r if r_top is None else r_top, depth=h, location=(cx, cy, z0 + h / 2), end_fill_type="NGON" if cap else "NOTHING")
    return add(bpy.context.active_object, mat)


# --- The espresso machine, left of centre.
mx = -0.18
box(mx, 0.0, 0.0, 0.34, 0.38, 0.36, "Steel", 0.012)
box(mx, -0.192, 0.17, 0.3, 0.008, 0.16, "Dark", 0.002)  # the front panel
box(mx, -0.03, 0.36, 0.3, 0.3, 0.012, "Dark", 0.003)  # cup warmer on top
cyl(mx, -0.2, 0.2, 0.032, 0.05, "Steel")  # group head
cyl(mx, -0.24, 0.18, 0.028, 0.02, "Dark")  # portafilter basket
box(mx + 0.06, -0.255, 0.183, 0.11, 0.022, 0.016, "Dark", 0.004)  # its handle
box(mx, -0.22, 0.0, 0.26, 0.1, 0.035, "Dark", 0.004)  # drip tray
box(mx, -0.22, 0.035, 0.24, 0.085, 0.004, "Steel", 0.0)  # its grille
wand = cyl(mx + 0.13, -0.21, 0.1, 0.006, 0.14, "Steel", seg=8)  # steam wand
for dx in (-0.08, 0.08):
    cyl(mx + dx, -0.2, 0.3, 0.012, 0.014, "Dark", seg=12)  # knobs (on the panel's face)
    parts[-1].rotation_euler = (math.radians(90), 0, 0)

# --- The grinder, right of the machine.
gx = 0.07
box(gx, 0.02, 0.0, 0.13, 0.2, 0.28, "Dark", 0.01)
cyl(gx, 0.02, 0.28, 0.05, 0.05, "Steel")
cyl(gx, 0.02, 0.33, 0.065, 0.12, "Glass", r_top=0.075)  # the bean hopper
cyl(gx, 0.02, 0.45, 0.077, 0.012, "Dark")

# --- The tray with four cups and a milk jug, on the right.
tx = 0.32
box(tx, -0.02, 0.0, 0.3, 0.22, 0.015, "Wood", 0.004)
for i, (dx, dy) in enumerate(((-0.08, -0.05), (0.0, -0.05), (-0.08, 0.05), (0.0, 0.05))):
    cyl(tx + dx, -0.02 + dy, 0.015, 0.032, 0.006, "Ceramic", seg=16)  # saucer
    cyl(tx + dx, -0.02 + dy, 0.021, 0.026, 0.05, "Ceramic", seg=16, r_top=0.032, cap=True)  # cup
cyl(tx + 0.095, -0.02, 0.015, 0.03, 0.09, "Steel", seg=16, r_top=0.026)  # milk jug

# --- Join by material, triangulate, UVs in metres, export.
by_mat = {}
for o in parts:
    by_mat.setdefault(o.data.materials[0].name, []).append(o)
joined = []
for name, objs in by_mat.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    joined.append(obj)
for obj in joined:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            p = loop.vert.co
            loop[uv].uv = (p.x, p.y) if abs(n.z) >= max(abs(n.x), abs(n.y)) else ((p.y, p.z) if abs(n.x) >= abs(n.y) else (p.x, p.z))
    bm.to_mesh(obj.data)
    bm.free()

tris = sum(len(o.data.polygons) for o in joined)
print(f"coffee_set: {tris} triangles")
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=True)

if PREVIEW:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.device = "CPU"
    scene.render.resolution_x = 800
    scene.render.resolution_y = 500
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.collection.objects.link(cam)
    cam.location = (0.1, -1.3, 0.7)
    cam.rotation_euler = (math.radians(66), 0, 0)
    scene.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.rotation_euler = (math.radians(40), 0, math.radians(30))
    sun.data.energy = 3
    bpy.context.collection.objects.link(sun)
    world = bpy.data.worlds.new("w")
    world.color = (0.8, 0.8, 0.82)
    scene.world = world
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
