"""Converts the downloaded tablet FBX into the generic desk tablet, `tablet.glb`.

    blender -b --python web/scripts/agents/convert_tablet.py -- <source.fbx> <out.glb> [preview.png]

The source models a real product. Only the plain parts are kept: the body shell, the back
plate, the front glass and the screen. The logo, the camera cluster, the front camera, the
buttons, the connector, the speaker grilles and the antenna lines are dropped or painted over,
so what is left is a slab with a screen. A simple stand is added, the tablet is laid in
landscape and leaned back on it, and the materials are renamed `Body`, `Bezel`, `Screen` and
`Stand` (the office gives them their real look per theme).

Result: origin on the desk under the stand, +Y up, the screen facing +Z (the sitter), about
0.30 m wide, under 5k triangles.

The source is an ASCII FBX, which only Blender's newer importer reads (`wm.fbx_import`).
Keep the source outside the repo (it is untrusted) and pass its path.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
SRC, OUT = argv[0], argv[1]
PREVIEW = argv[2] if len(argv) > 2 else None

# Mesh name in the source -> what it is. Everything not listed is dropped.
KEEP = {
    "Mesh5": "Body",  # the shell (sides and rim)
    "Mesh10": "Body",  # the back plate; its logo and antenna faces are painted over
    "Mesh8": "Bezel",  # the front glass around the screen
    "Mesh9": "Screen",  # the display
}
# Faces of these source materials are flattened into the part's own material, so no logo or
# antenna line remains as a differently shaded patch.
LONG_SIDE = 0.30  # metres, the tablet's long edge
LEAN = math.radians(20)  # how far the tablet leans back on the stand
LIP = 0.012  # height of the stand's front lip the tablet rests on

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.fbx_import(filepath=SRC)


def material(name: str, color: tuple[float, float, float], metallic: float, roughness: float):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return m


MATS = {
    "Body": material("Body", (0.62, 0.63, 0.66), 0.9, 0.35),
    "Bezel": material("Bezel", (0.02, 0.02, 0.025), 0.0, 0.15),
    "Screen": material("Screen", (0.05, 0.05, 0.08), 0.0, 0.2),
    "Stand": material("Stand", (0.2, 0.2, 0.22), 0.8, 0.4),
}

# 1. Keep the plain parts, one material each.
parts = []
for obj in list(bpy.data.objects):
    if obj.type == "MESH" and obj.name in KEEP:
        obj.data.materials.clear()
        obj.data.materials.append(MATS[KEEP[obj.name]])
        for poly in obj.data.polygons:
            poly.material_index = 0
        # Bake the object's transform into the mesh, then unparent.
        obj.data.transform(obj.matrix_world)
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        parts.append(obj)
    elif obj.type == "MESH":
        bpy.data.objects.remove(obj, do_unlink=True)
for obj in list(bpy.data.objects):
    if obj.type != "MESH":
        bpy.data.objects.remove(obj, do_unlink=True)
assert len(parts) == len(KEEP), f"expected {sorted(KEEP)}, found {[p.name for p in parts]}"

# The back plate must be flat: if the logo were raised it would still show as relief.
back = next(p for p in parts if p.name == "Mesh10")
ys = [v.co.y for v in back.data.vertices]
print("BACK_DEPTH", max(ys) - min(ys))

# 2. One object.
bpy.ops.object.select_all(action="DESELECT")
for p in parts:
    p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
tablet = bpy.context.view_layer.objects.active
tablet.name = "Tablet"
me = tablet.data

# 3. Size, landscape, lean. In the source the tablet stands in the XZ plane (long side along Z)
#    with the screen toward -Y, which the glTF exporter turns into +Z.
lo = Vector(map(min, *[v.co for v in me.vertices]))
hi = Vector(map(max, *[v.co for v in me.vertices]))
centre = (lo + hi) / 2
scale = LONG_SIDE / (hi.z - lo.z)
short = (hi.x - lo.x) * scale


def cover(y: float, material_name: str, inset: float, facing: int) -> None:
    """A plain chamfered plate over one face of the slab, at depth `y` (source units), so the
    cut-outs left by the dropped parts (camera, connector, front camera) do not show."""
    i, c = inset / scale, 2.2 * inset / scale
    x0, x1, z0, z1 = lo.x + i, hi.x - i, lo.z + i, hi.z - i
    ring = [(x0 + c, z0), (x1 - c, z0), (x1, z0 + c), (x1, z1 - c), (x1 - c, z1), (x0 + c, z1), (x0, z1 - c), (x0, z0 + c)]
    plate = bmesh.new()
    plate.from_mesh(me)
    verts = [plate.verts.new((x, y, z)) for x, z in ring]
    face = plate.faces.new(verts)
    face.material_index = next(k for k, mat in enumerate(me.materials) if mat.name == material_name)
    face.normal_update()
    if face.normal.y * facing < 0:
        face.normal_flip()
    plate.to_mesh(me)
    plate.free()


# The back plate has holes where the camera and the connector were: a plain plate a hair outside
# it covers them. Behind the front glass a dark plate hides the front camera's hole.
cover(hi.y + 0.0002 / scale, "Body", 0.004, +1)
cover(lo.y + 0.0006 / scale, "Bezel", 0.003, -1)

m = Matrix.Translation((0, 0, LIP + 0.0005))  # 5. rest on the lip
m = m @ Matrix.Rotation(-LEAN, 4, "X")  # 4. lean back about the bottom edge (top goes toward +Y)
m = m @ Matrix.Translation((0, 0, short / 2))  # bottom edge on z = 0
m = m @ Matrix.Rotation(math.radians(90), 4, "Y")  # landscape: the long side along X
m = m @ Matrix.Scale(scale, 4) @ Matrix.Translation(-centre)
me.transform(m)
me.update()

# 6. Screen UVs: 0..1 across the display, u to the viewer's right, v up, so a canvas maps
#    straight onto it.
up = Vector((0, math.sin(LEAN), math.cos(LEAN)))
bm = bmesh.new()
bm.from_mesh(me)
uv = bm.loops.layers.uv.verify()
screen_index = next(i for i, mat in enumerate(me.materials) if mat.name == "Screen")
faces = [f for f in bm.faces if f.material_index == screen_index]
xs = [v.co.x for f in faces for v in f.verts]
us = [v.co.dot(up) for f in faces for v in f.verts]
x0, x1, u0, u1 = min(xs), max(xs), min(us), max(us)
# Seen from the front (-Y) the viewer's right is +X.
for f in faces:
    for loop in f.loops:
        co = loop.vert.co
        loop[uv].uv = ((co.x - x0) / (x1 - x0), (co.dot(up) - u0) / (u1 - u0))
bm.to_mesh(me)
bm.free()
print("SCREEN_SIZE", round(x1 - x0, 4), round(u1 - u0, 4))


# 7. The stand: a base with a front lip, and a prop behind the tablet.
def box(name: str, size: tuple[float, float, float], at: tuple[float, float, float], tilt: float = 0.0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object
    o.name = name
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Diagonal((*size, 1)))
    o.data.materials.append(MATS["Stand"])
    return o


# The prop runs from the back of the base up to the tablet's back, at 62% of its height.
foot = Vector((0, 0.088, 0.008))
meet = Vector((0, math.sin(LEAN) * short * 0.62 + 0.006, math.cos(LEAN) * short * 0.62 + LIP))
span = meet - foot
stand = [
    box("Base", (0.17, 0.115, 0.008), (0, 0.04, 0.004)),
    box("Lip", (0.17, 0.008, LIP), (0, -0.0135, LIP / 2)),
    box("Prop", (0.06, 0.006, span.length), tuple((foot + meet) / 2), math.atan2(-span.y, span.z)),
]
bpy.ops.object.select_all(action="DESELECT")
for o in [tablet, *stand]:
    o.select_set(True)
bpy.context.view_layer.objects.active = tablet
bpy.ops.object.join()
tablet = bpy.context.view_layer.objects.active

tris = sum(len(p.vertices) - 2 for p in tablet.data.polygons)
print("TRIANGLES", tris)
assert tris < 5000, tris

if PREVIEW:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    for mat in MATS.values():
        mat.diffuse_color = mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value
    MATS["Screen"].diffuse_color = (0.3, 0.5, 0.9, 1)
    scene.render.resolution_x, scene.render.resolution_y = 800, 600
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_start = 0.01
    look = Vector((0, 0.03, 0.11))
    for name, pos in {"front": (0.3, -0.5, 0.3), "back": (-0.35, 0.5, 0.25), "side": (0.6, 0.02, 0.12)}.items():
        cam.location = Vector(pos)
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = PREVIEW.replace(".png", f"_{name}.png")
        bpy.ops.render.render(write_still=True)

bpy.ops.object.select_all(action="DESELECT")
tablet.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=True)
print("WROTE", OUT)
