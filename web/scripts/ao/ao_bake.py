# Blender side of the furniture AO bake (run by bake-ao.mjs, never by hand):
#   blender --background --factory-startup --python ao_bake.py -- jobs.json
#
# For each job (a model): builds its mesh from the welded vertices and faces in the given face
# order (so face i is triangle i of bake-ao.mjs), unwraps it into a second UV set (Smart UV
# Project), stands it on a floor plane (unless it hangs) and bakes Cycles AO into a square map.
# For floor furniture, then bakes AO onto a plane under it: the contact-shadow stamp.
# Writes per model: `<name>.uv.f32` (u, v per face corner, face order), `<name>.ao.f32` and
# `<name>.stamp.f32` (raw RGBA float32 images, rows bottom-up). Everything else happens in Node.
#
# Coordinates: vertices arrive in three.js metres (y up) and are turned into Blender's (z up):
# (x, y, z) -> (x, -z, y), a rotation, so the winding and the normals are kept.

import array
import json
import math
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1 :]
with open(args[0]) as f:
    CONFIG = json.load(f)


def setup_device(scene):
    scene.render.engine = "CYCLES"
    if CONFIG.get("device") == "CPU":
        scene.cycles.device = "CPU"
        print("[ao] device: CPU (asked)")
        return
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                # GPU only: adding the CPU next to an Apple GPU makes bakes far slower.
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                print(f"[ao] device: {kind} ({', '.join(d.name for d in gpus)})")
                return
    except Exception as e:  # noqa: BLE001
        print(f"[ao] no GPU device ({e})")
    scene.cycles.device = "CPU"
    print("[ao] device: CPU")


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    for i in list(bpy.data.images):
        bpy.data.images.remove(i)


def read(path, code):
    a = array.array(code)
    with open(path, "rb") as f:
        a.frombytes(f.read())
    return a


def bake_material(name, image):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    bsdf = nt.nodes.new("ShaderNodeBsdfDiffuse")
    bsdf.inputs["Color"].default_value = (0.8, 0.8, 0.8, 1)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.select = True
        nt.nodes.active = tex
    return mat


def add_object(name, verts, faces, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def plane(name, x0, z0, x1, z1, height, material, uv=False):
    """A floor rectangle (three.js x and z) at `height`, facing up; with uv, u along +x, v along +z."""
    verts = [(x0, -z0, height), (x1, -z0, height), (x1, -z1, height), (x0, -z1, height)]
    obj = add_object(name, verts, [(0, 3, 2, 1)], material)
    if uv:
        layer = obj.data.uv_layers.new(name="UVMap")
        # Loops follow the face (0, 3, 2, 1): (x0,z0), (x0,z1), (x1,z1), (x1,z0).
        for loop, (u, v) in zip(layer.data, [(0, 0), (0, 1), (1, 1), (1, 0)]):
            loop.uv = (u, v)
    return obj


def select_only(obj):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def bake_ao(scene, distance, size_px):
    scene.world.light_settings.distance = distance
    bake = scene.render.bake
    bake.margin = 4 if size_px >= 128 else 2
    try:
        bake.margin_type = "EXTEND"
    except AttributeError:
        pass
    bake.use_clear = True
    bake.target = "IMAGE_TEXTURES"
    bpy.ops.object.bake(type="AO", margin=bake.margin, use_clear=True)


def save(image, path):
    buf = array.array("f", [0.0]) * (image.size[0] * image.size[1] * 4)
    image.pixels.foreach_get(buf)
    with open(path, "wb") as f:
        buf.tofile(f)


def bake_job(job, scene):
    clear_scene()
    name = job["name"]
    size = job["size"]
    v = read(job["verts"], "f")
    fa = read(job["faces"], "I")
    verts = [(v[i], -v[i + 2], v[i + 1]) for i in range(0, len(v), 3)]
    faces = [(fa[i], fa[i + 1], fa[i + 2]) for i in range(0, len(fa), 3)]

    # A job without a map size (a kit piece) only bakes its floor stamp.
    image = bpy.data.images.new(f"{name}-ao", size, size, alpha=True, float_buffer=True) if size else None
    model = add_object(name, verts, faces, bake_material(f"{name}-mat", image))
    mesh = model.data
    for p in mesh.polygons:
        p.use_smooth = True
    try:
        mesh.set_sharp_from_angle(angle=math.radians(40))
    except AttributeError:
        pass

    stamp = job.get("stamp")
    if size:
        bake_map(job, scene, model, image, len(faces))
    if stamp:
        bake_stamp(job, scene, model, stamp)


def bake_map(job, scene, model, image, face_count):
    name = job["name"]
    size = job["size"]
    mesh = model.data
    # The unwrap: Smart UV Project into one square atlas.
    select_only(model)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    margin = 4.0 / size
    # (margin_method="FRACTION" leaves dense meshes unpacked, far outside 0-1: keep the default.)
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    # Smart UV Project's own packing can leave islands outside 0-1 on dense meshes: pack again.
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = array.array("f", [0.0]) * (len(mesh.loops) * 2)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    if min(uv) < -1e-4 or max(uv) > 1 + 1e-4:
        raise RuntimeError(f"{name}: UVs outside 0-1 after packing ({min(uv):.3f}..{max(uv):.3f})")
    if len(mesh.polygons) != face_count:
        raise RuntimeError(f"{name}: {len(mesh.polygons)} faces in Blender, {face_count} sent")

    # The floor it stands on.
    x0, y0, z0, x1, y1, z1 = job["bounds"]
    floor = None
    if job["ground"] is not None:
        floor = plane(f"{name}-floor", x0 - 3, z0 - 3, x1 + 3, z1 + 3, job["ground"], bake_material(f"{name}-floor-mat", None))

    select_only(model)
    print(f"[ao] {name}: {face_count} faces, map {size}")
    bake_ao(scene, job["distance"], size)
    save(image, f"{CONFIG['out']}/{name}.ao.f32")

    uv = array.array("f", [0.0]) * (len(mesh.loops) * 2)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    with open(f"{CONFIG['out']}/{name}.uv.f32", "wb") as f:
        uv.tofile(f)

    # Again with every face turned over. Some files are modelled inside out (the app draws them
    # double-sided, so it does not show), and then the first bake looked into the solid; Node
    # keeps the brighter of the two per texel: the side that faces open space. Turning a face
    # over keeps its UVs, so both bakes share the layout.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.flip_normals()
    bpy.ops.object.mode_set(mode="OBJECT")
    bake_ao(scene, job["distance"], size)
    save(image, f"{CONFIG['out']}/{name}.ao-back.f32")

    if floor is not None:
        bpy.data.objects.remove(floor, do_unlink=True)


def bake_stamp(job, scene, model, stamp):
    name = job["name"]
    sx0, sz0, sx1, sz1 = stamp["rect"]
    simg = bpy.data.images.new(f"{name}-stamp", stamp["w"], stamp["h"], alpha=True, float_buffer=True)
    under = plane(f"{name}-stamp", sx0, sz0, sx1, sz1, job["ground"] or 0.0, bake_material(f"{name}-stamp-mat", simg), uv=True)
    # The model takes no image: only the plane is baked.
    model.data.materials[0] = bake_material(f"{name}-plain", None)
    select_only(under)
    print(f"[ao] {name}: stamp {stamp['w']}x{stamp['h']}")
    bake_ao(scene, stamp["distance"], max(stamp["w"], stamp["h"]))
    save(simg, f"{CONFIG['out']}/{name}.stamp.f32")


scene = bpy.context.scene
setup_device(scene)
scene.cycles.samples = CONFIG["samples"]
scene.cycles.use_denoising = False
if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
for job in CONFIG["jobs"]:
    bake_job(job, scene)
print("[ao] done")
