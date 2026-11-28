# Poses a rigged figure for the seasonal decor and bakes the pose into its meshes, headless:
#
#   blender -b --factory-startup --disable-autoexec --python pose_figure.py -- <in.gltf> <out.glb> <pose> [turn]
#
# `turn` (degrees about +z) rotates the pose's directions into the rig's frame, for rigs whose
# skeleton was authored turned from its mesh (Frankenstein's monster: 90).
#
# Poses are bone directions in world space (Blender axes: the figure faces -y, its left is +x), so
# they hold whatever the rig's local axes are. A bone named `upperarm_l_27` matches `upperarm_l`.
# The armatures are removed after their pose is applied, so the GLB is a plain static mesh.

import re
import sys
import bpy
from mathutils import Matrix, Vector

POSES = {
    # Arms straight out in front, a little apart and a touch low: the classic monster walk.
    "reach": {
        "upperarm_l": (0.16, -1.0, -0.12),
        "lowerarm_l": (0.12, -1.0, -0.06),
        "hand_l": (0.1, -1.0, -0.1),
        "upperarm_r": (-0.16, -1.0, -0.12),
        "lowerarm_r": (-0.12, -1.0, -0.06),
        "hand_r": (-0.1, -1.0, -0.1),
    },
    # Arms hanging at the sides.
    "rest": {
        "upperarm_l": (0.12, 0.0, -1.0),
        "lowerarm_l": (0.06, -0.15, -1.0),
        "upperarm_r": (-0.12, 0.0, -1.0),
        "lowerarm_r": (-0.06, -0.15, -1.0),
    },
}

argv = sys.argv[sys.argv.index("--") + 1 :]
src, dst, pose = argv[0], argv[1], POSES[argv[2]]
if len(argv) > 3:
    import math

    from mathutils import Matrix as _M

    turn = _M.Rotation(math.radians(float(argv[3])), 3, "Z")
    pose = {k: tuple(turn @ Vector(v)) for k, v in pose.items()}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
arms = [o for o in scene.objects if o.type == "ARMATURE"]


def depth(pb):
    d = 0
    while pb.parent:
        pb = pb.parent
        d += 1
    return d


for arm in arms:
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in sorted(arm.pose.bones, key=depth):
        key = re.sub(r"_\d+$", "", pb.name)
        if key not in pose:
            continue
        bpy.context.view_layer.update()
        m = arm.matrix_world @ pb.matrix
        head = arm.matrix_world @ pb.head
        cur = ((arm.matrix_world @ pb.tail) - head).normalized()
        want = Vector(pose[key]).normalized()
        rot = cur.rotation_difference(want).to_matrix().to_4x4()
        new = Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ m
        pb.matrix = arm.matrix_world.inverted() @ new
    bpy.ops.object.mode_set(mode="OBJECT")

bpy.context.view_layer.update()
for o in [o for o in scene.objects if o.type == "MESH"]:
    if o.data.shape_keys:
        o.shape_key_clear()
    bpy.context.view_layer.objects.active = o
    for mod in list(o.modifiers):
        if mod.type == "ARMATURE":
            bpy.ops.object.modifier_apply(modifier=mod.name)
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
for a in arms:
    bpy.data.objects.remove(a, do_unlink=True)

bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", export_yup=True, export_apply=True, export_animations=False, export_skins=False)
print(f"[pose] wrote {dst}")
