"""Converts the downloaded rigged hand into the hand that holds the hub iPad, `hub/hand.glb`.

    blender -b --disable-autoexec <hand.blend> --python web/scripts/hub/convert_hand.py -- <out.glb> [preview_dir]

The source ("HAND model rigged" by farahmandfarhangian, CGTrader) is a left hand and forearm with
a 20-bone rig, 55k vertices and one painted skin texture. This script:

1. poses the rig into a grip on the iPad's bottom-left corner (thumb across the front bezel,
   palm and fingers flat behind, the forearm running down toward the viewer),
2. bakes the pose into the mesh and drops the rig (the hand never moves on its own; it rides
   on the iPad),
3. places it in the corner's frame, cuts the forearm where it is out of view, decimates it,
4. shrinks the skin texture and exports one mesh with one material, `Skin`.

Result (glTF axes): origin at the iPad's bottom-left outer corner on the glass, +X right along
the bottom edge, +Y up the left edge, +Z out of the glass toward the viewer, metres. The right
hand is this one mirrored in X (Hands.tsx).

Keep the source outside the repo (it is untrusted) and pass its path. With a preview folder the
script also renders the grip from the app's camera and from a few debug angles.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None

# --- The iPad, as device/geometry.ts and device/motion.ts build it (metres) ----------------------
SCREEN_W = 0.245
SCREEN_H = SCREEN_W / 1.44
BEZEL = 0.0062
OUTER_W = SCREEN_W + 2 * BEZEL
OUTER_H = SCREEN_H + 2 * BEZEL
BACK = 0.0065  # the back of the body behind the glass plane

# --- The grip ------------------------------------------------------------------------------------
# Source units to metres: wrist to middle fingertip is 0.96 units, an adult hand is about 0.185 m.
SCALE = 0.19
# Rig names. `Bone` is the forearm; every finger chain hangs off the wrist.
THUMB = ["Bone.001", "Bone.002", "Bone.003"]
FINGERS = {
    "index": ["Bone.004", "Bone.017", "Bone.018", "Bone.019"],
    "middle": ["Bone.005", "Bone.014", "Bone.015", "Bone.016"],
    "ring": ["Bone.006", "Bone.011", "Bone.012", "Bone.013"],
    "pinky": ["Bone.007", "Bone.008", "Bone.009", "Bone.010"],
}

# Pose, in the rig's rest frame: fingers along +Z, palm facing -Y, thumb on -X. Degrees.
POSE = {
    # Thumb metacarpal: swing in front of the palm (about the finger axis), spread from the
    # index (about the palm normal), and turn the pad toward the palm (about its own length).
    "thumb_oppose": 22,
    "thumb_adduct": 20,
    "thumb_twist": 40,
    # Thumb joints: bend toward the pad.
    "thumb_mcp": 10,
    "thumb_ip": 15,
    # Fingers: curl at the knuckle and the two joints (negative straightens), and fan apart.
    "finger_knuckle": -8,
    "finger_mid": -6,
    "finger_tip": -4,
    "finger_fan": 3,
    # Wrist: the forearm's bend back toward the viewer and its swing toward the little finger.
    "wrist_back": 0,
    "wrist_side": 0,
}

# Placement of the posed hand in the corner frame (Blender axes here: +X right, +Z up, +Y away
# from the viewer). The fingers point `FINGER_ANGLE` degrees up from the bottom edge; `ROLL`
# turns the hand about its fingers so the thumb side comes toward the viewer and the palm goes
# behind the iPad; `PITCH` and `YAW` lean it further. The thumb's knuckle (the head of its second
# bone) lands on `ANCHOR_AT` (metres, x and z); depth is solved so the thumb's pad presses
# `PRESS` into the glass. Only the front is ever seen, so the thumb is what has to touch.
FINGER_ANGLE = 60
ROLL = 30
PITCH = 0
YAW = 0
ANCHOR_AT = (-0.004, 0.006)
PRESS = 0.0006

# The forearm is cut this far along it from the wrist (metres); it is out of view well before.
FOREARM_KEEP = 0.17
TARGET_TRIS = 9000
TEXTURE_PX = 1024

for i in range(2, len(argv)):
    # Overrides for trying a pose: name=value (a POSE key or one of the placement names).
    k, v = argv[i].split("=")
    if k in POSE:
        POSE[k] = float(v)
    elif k == "ANCHOR_AT":
        globals()[k] = tuple(float(x) for x in v.split(","))
    else:
        globals()[k] = float(v)

# --- 1. Keep one hand, at rest -------------------------------------------------------------------
arm = bpy.data.objects["Armature.001"]
hand = bpy.data.objects["Sphere.001"]
for o in list(bpy.data.objects):
    if o not in (arm, hand):
        bpy.data.objects.remove(o, do_unlink=True)
arm.animation_data_clear()
for pb in arm.pose.bones:
    pb.rotation_mode = "QUATERNION"
    pb.location = (0, 0, 0)
    pb.rotation_quaternion = (1, 0, 0, 0)
    pb.scale = (1, 1, 1)
arm.matrix_world = Matrix.Identity(4)
bpy.context.view_layer.update()


def bone_head(name: str) -> Vector:
    return arm.pose.bones[name].matrix.to_translation()


def bone_dir(name: str) -> Vector:
    pb = arm.pose.bones[name]
    return (pb.tail - pb.head).normalized()


def rot(name: str, axis, deg: float, pivot=None):
    """Turns a bone (and its chain) about an axis in the rig's frame, through its head."""
    if not deg:
        return
    pb = arm.pose.bones[name]
    m = pb.matrix.copy()
    p = Vector(pivot) if pivot is not None else m.to_translation()
    r = Matrix.Translation(p) @ Matrix.Rotation(math.radians(deg), 4, Vector(axis).normalized()) @ Matrix.Translation(-p)
    pb.matrix = r @ m
    bpy.context.view_layer.update()


# --- 2. Pose ---------------------------------------------------------------------------------------
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
# Rig frame to corner frame (rotation only), and the glass's inward normal seen from the rig.
R = (
    Matrix.Rotation(math.radians(PITCH), 3, "X")
    @ Matrix.Rotation(math.radians(YAW), 3, "Z")
    @ Matrix.Rotation(math.radians(90 - FINGER_ANGLE), 3, "Y")
    @ Matrix.Rotation(math.radians(ROLL), 3, "Z")
)
INTO_GLASS = R.inverted() @ Y

# Wrist: the hand stays put and the forearm bends, so turn the forearm and undo it on the chains.
wrist = bone_head(THUMB[0]).copy()
for axis, deg in ((X, POSE["wrist_back"]), (Y, POSE["wrist_side"])):
    if deg:
        rot("Bone", axis, deg, pivot=wrist)
        for chain in [THUMB, *FINGERS.values()]:
            rot(chain[0], axis, -deg, pivot=wrist)

rot(THUMB[0], Z, POSE["thumb_oppose"])
rot(THUMB[0], Y, POSE["thumb_adduct"])
rot(THUMB[0], bone_dir(THUMB[0]), POSE["thumb_twist"])


def toward_glass(name: str) -> Vector:
    # The thumb is in front of the iPad with its pad on the glass: bending a thumb bone about
    # this axis curls it pad-first onto the glass.
    return bone_dir(name).cross(INTO_GLASS).normalized()


rot(THUMB[1], toward_glass(THUMB[1]), POSE["thumb_mcp"])
rot(THUMB[2], toward_glass(THUMB[2]), POSE["thumb_ip"])

for i, chain in enumerate(FINGERS.values()):
    rot(chain[0], Y, POSE["finger_fan"] * (i - 1.5))
    rot(chain[1], X, POSE["finger_knuckle"])
    rot(chain[2], X, POSE["finger_mid"])
    rot(chain[3], X, POSE["finger_tip"])

# --- 3. Bake the pose into a plain mesh ------------------------------------------------------------
dg = bpy.context.evaluated_depsgraph_get()
baked = bpy.data.meshes.new_from_object(hand.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
baked.transform(hand.matrix_world)  # into the rig's frame (the mesh object carries its own scale)
# Which vertices belong to the thumb and to the forearm (by skin weight), before the rig goes.
group_index = {g.name: g.index for g in hand.vertex_groups}
thumb_groups = {group_index[n] for n in THUMB}
free_thumb_groups = {group_index[n] for n in THUMB[1:]}
is_thumb, is_free_thumb = [], []
for v in baked.vertices:
    is_thumb.append(sum(g.weight for g in v.groups if g.group in thumb_groups) > 0.5)
    is_free_thumb.append(sum(g.weight for g in v.groups if g.group in free_thumb_groups) > 0.5)
joints = {
    "thumb_base": arm.pose.bones[THUMB[0]].head.copy(),
    "thumb_knuckle": arm.pose.bones[THUMB[1]].head.copy(),
    "thumb_joint": arm.pose.bones[THUMB[2]].head.copy(),
    "thumb_tip": arm.pose.bones[THUMB[2]].tail.copy(),
    "index_knuckle": arm.pose.bones[FINGERS["index"][1]].head.copy(),
    "pinky_knuckle": arm.pose.bones[FINGERS["pinky"][1]].head.copy(),
}
forearm_axis = -bone_dir("Bone")  # from the wrist toward the elbow, rig frame
wrist_now = arm.pose.bones["Bone"].tail.copy()

obj = bpy.data.objects.new("Hand", baked)
bpy.context.scene.collection.objects.link(obj)
bpy.data.objects.remove(hand, do_unlink=True)
bpy.data.objects.remove(arm, do_unlink=True)
obj.vertex_groups.clear()

# --- 4. Place it on the corner ---------------------------------------------------------------------
co = [SCALE * (R @ v.co) for v in baked.vertices]
a = SCALE * (R @ joints["thumb_knuckle"])
shift = Vector((ANCHOR_AT[0] - a.x, 0, ANCHOR_AT[1] - a.z))
co = [c + shift for c in co]
# Depth: the part of the thumb over the iPad that is nearest the glass sinks `PRESS` into it.
pad = [c.y for c, t in zip(co, is_free_thumb) if t and c.x > 0 and c.z > 0]
if not pad:
    raise SystemExit("the thumb does not reach over the iPad; move ANCHOR_AT or change the pose")
shift.y = PRESS - max(pad)
for v, c in zip(baked.vertices, co):
    v.co = (c.x, c.y + shift.y, c.z)
M = Matrix.Translation(shift) @ (SCALE * R).to_4x4()
elbow_dir = (R @ forearm_axis).normalized()
wrist_at = M @ wrist_now

for name, j in joints.items():
    print("JOINT", name, tuple(round(x * 1000, 1) for x in (M @ j)), "mm")
poking = sum(1 for v, t in zip(baked.vertices, is_thumb) if not t and v.co.x > 0.002 and v.co.z > 0.002 and v.co.y < 0)
print("NON-THUMB verts in front of the glass over the iPad:", poking)
palm = [v.co.y for v, t in zip(baked.vertices, is_thumb) if not t and 0.01 < v.co.x < OUTER_W and 0.01 < v.co.z < OUTER_H]
print("PALM nearest the back:", round((min(palm) - BACK) * 1000, 1), "mm behind it" if palm else "")
print("WRIST at", tuple(round(x * 1000) for x in wrist_at), "mm, elbow dir", tuple(round(x, 2) for x in elbow_dir))


# --- Preview ---------------------------------------------------------------------------------------
def preview():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.film_transparent = False
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.55, 0.56, 0.62, 1)
    bg.inputs[1].default_value = 1.0
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(60), 0, math.radians(-25))
    sc.collection.objects.link(sun)

    def flat(name, rgba):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = rgba
        b.inputs["Roughness"].default_value = 0.4
        return m

    def box(name, x0, x1, y0, y1, z0, z1, mat):
        me = bpy.data.meshes.new(name)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = (x0 + (v.co.x + 0.5) * (x1 - x0), y0 + (v.co.y + 0.5) * (y1 - y0), z0 + (v.co.z + 0.5) * (z1 - z0))
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(name, me)
        o.data.materials.append(mat)
        sc.collection.objects.link(o)
        return o

    box("body", 0, OUTER_W, 0.0002, BACK, 0, OUTER_H, flat("body", (0.02, 0.02, 0.03, 1)))
    box("screen", BEZEL, OUTER_W - BEZEL, 0, 0.0003, BEZEL, OUTER_H - BEZEL, flat("screen", (0.75, 0.78, 0.98, 1)))

    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.clip_start = 0.01
    cam.data.clip_end = 10

    def shot(name, loc, target, ortho=None, res=(900, 900), fov=None):
        cam.location = loc
        d = (Vector(target) - Vector(loc)).normalized()
        up = "Y" if abs(d.z) < 0.99 else "X"
        cam.rotation_euler = d.to_track_quat("-Z", up).to_euler()
        if ortho:
            cam.data.type = "ORTHO"
            cam.data.ortho_scale = ortho
        else:
            cam.data.type = "PERSP"
            cam.data.sensor_fit = "VERTICAL"
            cam.data.angle_y = math.radians(fov)
        sc.render.resolution_x, sc.render.resolution_y = res
        sc.render.filepath = f"{PREVIEW}/{name}.png"
        bpy.ops.render.render(write_still=True)

    # The app's camera for a 2000 x 1250 window: 34 degrees, 0.321 m from the glass, the screen
    # centre 5 mm above the view centre.
    cx, cz = OUTER_W / 2, OUTER_H / 2 - 0.0053
    shot("app", (cx, -0.3211, cz), (cx, 0, cz), fov=34, res=(1600, 1000))
    shot("corner", (0.01, -0.5, 0.02), (0.01, 0, 0.02), ortho=0.16)
    shot("behind", (0.04, 0.6, 0.03), (0.04, 0, 0.03), ortho=0.3)
    shot("left", (-0.6, 0, 0.0), (0, 0, 0.0), ortho=0.3)
    shot("below", (0.03, 0, -0.6), (0.03, 0, 0), ortho=0.3)
    shot("threeq", (-0.16, -0.3, 0.12), (0.01, 0, 0.0), fov=30)


if PREVIEW and "--finish" not in argv:
    preview()
    sys.exit(0)
