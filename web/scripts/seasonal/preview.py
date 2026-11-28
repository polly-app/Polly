# Renders a quick look at seasonal GLBs (front view from +z, three-quarter from above), for
# checking a conversion before it goes in the office:
#
#   blender -b --factory-startup --disable-autoexec --python preview.py -- <out_dir> <a.glb> [b.glb ...]
#
# Writes <out_dir>/<name>.png at 384 px. Prints each model's size (x, y up, z) in its own units.

import math
import os
import sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
out_dir, files = argv[0], argv[1:]
os.makedirs(out_dir, exist_ok=True)

for f in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=f)
    meshes = [o for o in scene.objects if o.type == "MESH"]
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    size = hi - lo
    centre = (lo + hi) / 2
    # Blender is z up; the glTF's +z (the model's front) is Blender's -y.
    print(f"[preview] {os.path.basename(f)} size x={size.x:.3f} y(up)={size.z:.3f} z={size.y:.3f}")
    r = max(size) * 1.6
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 50
    cam_data.clip_start = r * 0.001
    cam_data.clip_end = r * 20
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = centre + Vector((r * 0.55, -r * 1.1, r * 0.55))
    direction = centre - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    for e, rot in ((3.0, (math.radians(50), 0, math.radians(30))), (1.2, (math.radians(70), 0, math.radians(-120)))):
        ld = bpy.data.lights.new("sun", "SUN")
        ld.energy = e
        lo_ = bpy.data.objects.new("sun", ld)
        lo_.rotation_euler = rot
        scene.collection.objects.link(lo_)
    world = bpy.data.worlds.new("w")
    world.color = (0.35, 0.35, 0.38)
    scene.world = world
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = scene.render.resolution_y = 384
    scene.render.filepath = os.path.join(out_dir, os.path.splitext(os.path.basename(f))[0] + ".png")
    bpy.ops.render.render(write_still=True)
