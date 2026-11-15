# Blender (headless): Rocketbox animation FBX -> skeleton-only GLB holding one named clip.
#
#   blender -b --factory-startup --python convert_anim.py -- <anim.fbx> <clip_name> <out.glb>
#
# Clips are sampled every 2nd frame (15 fps keys; the runtime interpolates) to halve file size.
# Root motion is left in the file; the app pins the root bone horizontally (see Character.tsx).

import os
import sys

import bpy

fbx, name, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
for o in list(bpy.data.objects):
    if o.type != "ARMATURE":
        bpy.data.objects.remove(o)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
act = arm.animation_data.action
act.name = name
for a in list(bpy.data.actions):
    if a != act:
        bpy.data.actions.remove(a)
print("ACTION", act.name, tuple(act.frame_range), "bones", len(arm.data.bones))
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format="GLB",
    export_animations=True,
    export_animation_mode="ACTIVE_ACTIONS",
    export_yup=True,
    export_force_sampling=True,
    export_optimize_animation_size=True,
    export_frame_step=2,
)
print("WROTE", out, os.path.getsize(out))
