# Converts a downloaded model into a GLB for the CEO office's seasonal decor
# (public/models/seasonal/), headless:
#
#   blender -b --factory-startup --disable-autoexec --python convert.py -- <in> <out.glb> <max_tris> [keep] [cut] [image_format]
#
# Imports glTF / GLB / FBX / OBJ, drops cameras, lights and empties (their transforms baked into the
# meshes), applies every transform, keeps only meshes whose name contains `keep` (comma-separated,
# optional), cuts away faces in the bottom `cut` share of the height (a scanned ground slab),
# decimates to `max_tris` triangles when over (small meshes, such as flames, are left whole), caps
# textures at 1024 px and exports one
# GLB, +Y up. The app scales each model to its real size (seasonal/models.ts), so units do not
# matter here. Never runs scripts from the download (autoexec off).

import sys
import bpy

argv = sys.argv[sys.argv.index("--") + 1 :]
src, dst, max_tris = argv[0], argv[1], int(argv[2])
keep = [k.strip().lower() for k in argv[3].split(",")] if len(argv) > 3 and argv[3] else []
cut = float(argv[4]) if len(argv) > 4 and argv[4] else 0.0
# "AUTO" keeps each image's own format, for images Blender cannot write as WebP.
image_format = argv[5] if len(argv) > 5 and argv[5] else "WEBP"

bpy.ops.wm.read_factory_settings(use_empty=True)
low = src.lower()
if low.endswith((".gltf", ".glb")):
    bpy.ops.import_scene.gltf(filepath=src)
elif low.endswith(".fbx"):
    bpy.ops.import_scene.fbx(filepath=src)
elif low.endswith(".obj"):
    bpy.ops.wm.obj_import(filepath=src)
else:
    raise SystemExit(f"unknown format: {src}")

scene = bpy.context.scene
# Bake parents into the meshes, then drop everything that is not a mesh.
for o in list(scene.objects):
    if o.type == "MESH":
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
for o in list(scene.objects):
    if o.type != "MESH" or (keep and not any(k in o.name.lower() for k in keep)):
        bpy.data.objects.remove(o, do_unlink=True)

meshes = [o for o in scene.objects if o.type == "MESH"]
if not meshes:
    raise SystemExit("no meshes left")
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
# Shape keys block applying transforms and modifiers; the decor never animates.
for o in meshes:
    if o.data.shape_keys:
        o.shape_key_clear()
bpy.ops.object.make_single_user(object=True, obdata=True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


if cut > 0:
    import bmesh

    zs = [(o.matrix_world @ v.co).z for o in meshes for v in o.data.vertices]
    z0, z1 = min(zs), max(zs)
    limit = z0 + (z1 - z0) * cut
    for o in meshes:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        doomed = [f for f in bm.faces if min(v.co.z for v in f.verts) < limit]
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        bm.to_mesh(o.data)
        bm.free()
    print(f"[convert] cut below {limit:.3f}")


total = sum(tris(o) for o in meshes)
print(f"[convert] {src}: {len(meshes)} meshes, {total} triangles")
small = [o for o in meshes if tris(o) < 300]
big = [o for o in meshes if tris(o) >= 300]
if total > max_tris and big:
    ratio = max(0.02, (max_tris - sum(tris(o) for o in small)) / sum(tris(o) for o in big))
    for o in big:
        m = o.modifiers.new("decimate", "DECIMATE")
        m.decimate_type = "COLLAPSE"
        m.ratio = ratio
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
    print(f"[convert] decimated to {sum(tris(o) for o in meshes)} triangles")

# Images the import could not read (or that hold no pixels) would be written as broken
# references; unlink them from every material first.
for img in list(bpy.data.images):
    if img.size[0] == 0 or img.size[1] == 0 or not img.has_data:
        for mat in bpy.data.materials:
            if mat.use_nodes:
                for node in list(mat.node_tree.nodes):
                    if node.type == "TEX_IMAGE" and node.image == img:
                        mat.node_tree.nodes.remove(node)
        bpy.data.images.remove(img)
for img in bpy.data.images:
    if img.size[0] > 1024 or img.size[1] > 1024:
        k = 1024 / max(img.size[0], img.size[1])
        img.scale(max(1, int(img.size[0] * k)), max(1, int(img.size[1] * k)))
        img.pack()

opts = dict(filepath=dst, export_format="GLB", export_yup=True, export_apply=True, export_animations=False, export_cameras=False, export_lights=False)
try:
    bpy.ops.export_scene.gltf(**opts, export_image_format=image_format)
except TypeError:
    bpy.ops.export_scene.gltf(**opts, export_image_format="JPEG")
print(f"[convert] wrote {dst}")
