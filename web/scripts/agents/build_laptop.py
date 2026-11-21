"""Builds the open desk laptop, `laptop.glb`, from scratch (no source model).

    blender -b --python web/scripts/agents/build_laptop.py -- <out.glb> [preview.png]

A 14-inch class aluminium laptop: a unibody base with softened edges, a dark keyboard well with a
full key layout (function row, five rows, inverted-T arrows), a large trackpad, the hinge, and the
lid open about 110 degrees with a thin black bezel around the display. Nothing branded.

Parts by material, which the office replaces per theme (interior/modelKit.ts): `Body` (the
aluminium), `Trackpad`, `Keys`, `Well` (the keyboard well), `Hinge`, `Bezel` (the black glass)
and `Screen` (the display, where the office draws its screen).

Result: origin on the desk under the middle of the base, +Y up, the keyboard toward +Z and the
display facing +Z (the person sits on +Z), 0.312 m wide, about 4k triangles, no textures.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None

# Blender frame: X right, Y away from the user (the hinge side), Z up. glTF export turns +Y into -Z,
# so the user ends up on +Z.
W = 0.312  # base and lid width
D = 0.221  # base depth
T = 0.0115  # base thickness: a thin slab, not a brick
R = 0.0095  # base corner radius (seen from above)
EDGE = 0.0022  # rounding of the base's top and bottom edges
LID_H = 0.2155  # lid height
LID_T = 0.0046  # lid thickness
OPEN = math.radians(110)  # lid opening angle from the closed position
PITCH = 0.01875  # key pitch
GAP = 0.0029  # gap between keys
KEY_RISE = 0.0007  # key tops above the well

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic, roughness, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return m


MATS = {
    "Body": material("Body", (0.74, 0.75, 0.77), 1.0, 0.32),
    "Trackpad": material("Trackpad", (0.70, 0.71, 0.73), 1.0, 0.22),
    "Keys": material("Keys", (0.02, 0.02, 0.022), 0.0, 0.55),
    "Well": material("Well", (0.035, 0.036, 0.04), 0.0, 0.6),
    "Hinge": material("Hinge", (0.06, 0.06, 0.065), 0.4, 0.45),
    "Bezel": material("Bezel", (0.004, 0.004, 0.005), 0.0, 0.08),
    "Screen": material("Screen", (0.03, 0.04, 0.06), 0.0, 0.2, emit=(0.08, 0.1, 0.16)),
}


def rounded_rect(w, h, r, seg=6, cx=0.0, cy=0.0):
    """Outline of a rounded rectangle in the XY plane, counter-clockwise."""
    r = min(r, w / 2, h / 2)
    pts = []
    corners = [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]
    for x, y, a0 in corners:
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + x + r * math.cos(a), cy + y + r * math.sin(a)))
    return pts


def slab(name, outline, z0, z1, mat, bevel=0.0, bevel_seg=2, top_only=False, drop_bottom=False):
    """A flat outline extruded from z0 to z1, its rim optionally rounded."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bottom = [bm.verts.new((x, y, z0)) for x, y in outline]
    top = [bm.verts.new((x, y, z1)) for x, y in outline]
    n = len(outline)
    fb = bm.faces.new(list(reversed(bottom)))
    ft = bm.faces.new(top)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    if bevel > 0:
        edges = [e for e in bm.edges if all(abs(v.co.z - z1) < 1e-7 for v in e.verts)]
        if not top_only:
            edges += [e for e in bm.edges if all(abs(v.co.z - z0) < 1e-7 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=bevel_seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    if drop_bottom:
        # Never seen (it lies on the desk or on the well): fewer triangles.
        low = [f for f in bm.faces if all(abs(v.co.z - z0) < 1e-7 for v in f.verts) and f.normal.z < -0.9]
        bmesh.ops.delete(bm, geom=low, context="FACES_ONLY")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


parts = []

# --- The base -------------------------------------------------------------------------------
base = slab("base", rounded_rect(W, D, R, seg=8), 0.0, T, "Body", bevel=EDGE, bevel_seg=3)
parts.append(base)

# The keyboard: rows of key widths (in pitches), back to front. The function row is short.
ROWS = [
    ([1.5] + [1.0] * 13, 0.62),
    ([1.0] * 13 + [1.5], 1.0),
    ([1.5] + [1.0] * 12 + [1.0], 1.0),
    ([1.8] + [1.0] * 11 + [1.7], 1.0),
    ([2.3] + [1.0] * 10 + [2.2], 1.0),
    (None, 1.0),  # the bottom row, built below (space bar and arrows)
]
KB_W = 14.5 * PITCH
KB_D = sum(h for _, h in ROWS) * PITCH
KB_BACK = D / 2 - 0.0145  # the back edge of the keyboard, just in front of the hinge
WELL_PAD = 0.0026

well = slab(
    "well",
    rounded_rect(KB_W + 2 * WELL_PAD, KB_D + 2 * WELL_PAD, 0.004, seg=4, cy=KB_BACK - KB_D / 2),
    T - 0.0004,
    T + 0.0003,
    "Well",
    drop_bottom=True,
)
parts.append(well)

keys = []


def key(x0, y_top, w_units, h_units):
    """A key whose cell starts at x0 (its left) and y_top (its back edge), w by h pitches."""
    kw = w_units * PITCH - GAP
    kh = h_units * PITCH - GAP
    cx = x0 + w_units * PITCH / 2
    cy = y_top - h_units * PITCH / 2
    k = slab("key", rounded_rect(kw, kh, 0.0012, seg=2, cx=cx, cy=cy), T, T + 0.0003 + KEY_RISE, "Keys", bevel=0.00045, bevel_seg=1, top_only=True, drop_bottom=True)
    keys.append(k)


y = KB_BACK
left = -KB_W / 2
for widths, h in ROWS:
    if widths is None:
        # fn, control, option, command, space, command, option, then the inverted-T arrows.
        x = left
        for w in (1.0, 1.0, 1.0, 1.25, 5.0, 1.25, 1.0):
            key(x, y, w, h)
            x += w * PITCH
        # Left and right arrows are half height at the bottom; up and down share the middle column.
        key(x, y - 0.5 * PITCH, 1.0, 0.5)
        key(x + PITCH, y, 1.0, 0.5)
        key(x + PITCH, y - 0.5 * PITCH, 1.0, 0.5)
        key(x + 2 * PITCH, y - 0.5 * PITCH, 1.0, 0.5)
    else:
        x = left
        for w in widths:
            key(x, y, w, h)
            x += w * PITCH
    y -= h * PITCH

# The trackpad: wide, centred between the keyboard and the front edge.
front = -D / 2
kb_front = KB_BACK - KB_D
TP_W, TP_D = 0.152, 0.093
tp_cy = (kb_front - WELL_PAD + front) / 2 - 0.0005
trackpad = slab("trackpad", rounded_rect(TP_W, TP_D, 0.0055, seg=5, cy=tp_cy), T - 0.0002, T + 0.0003, "Trackpad", drop_bottom=True)
parts.append(trackpad)

# --- The hinge and the lid ----------------------------------------------------------------------
HINGE_Y = D / 2 - 0.0034
HINGE_Z = T + 0.0003
bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.0034, depth=W - 2 * R - 0.03, location=(0, HINGE_Y, HINGE_Z), rotation=(0, math.radians(90), 0))
hinge = bpy.context.active_object
hinge.name = "hinge"
hinge.data.materials.append(MATS["Hinge"])
parts.append(hinge)

# Built standing up in the XZ plane, the display facing -Y, its bottom edge at the hinge axis;
# then turned back about the hinge.
lid_parts = []
LID_Z0 = 0.0035
outline = rounded_rect(W, LID_H, R, seg=8, cy=LID_Z0 + LID_H / 2)
lid = slab("lid", outline, -LID_T / 2, LID_T / 2, "Body", bevel=0.0015, bevel_seg=2)
# slab extrudes along Z: lay it into XZ (outline y -> z, thickness +z -> -y, the display side).
to_xz = Matrix.Rotation(math.radians(90), 4, "X")
lid.data.transform(to_xz)
lid_parts.append(lid)

RIM = 0.0016  # aluminium visible around the black glass
bezel_outline = rounded_rect(W - 2 * RIM, LID_H - 2 * RIM, R - RIM, seg=8, cy=LID_Z0 + LID_H / 2)
bezel = slab("bezel", bezel_outline, LID_T / 2, LID_T / 2 + 0.0003, "Bezel", drop_bottom=True)
bezel.data.transform(to_xz)
lid_parts.append(bezel)

SIDE, TOP, CHIN = 0.0068, 0.0088, 0.0158
scr_w = W - 2 * (RIM + SIDE)
scr_h = LID_H - 2 * RIM - TOP - CHIN
scr_cy = LID_Z0 + RIM + CHIN + scr_h / 2
me = bpy.data.meshes.new("screen")
bm = bmesh.new()
z = -LID_T / 2 - 0.0007
v = [bm.verts.new((sx * scr_w / 2, z, scr_cy + sy * scr_h / 2)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
bm.faces.new(v)
bm.to_mesh(me)
bm.free()
me.materials.append(MATS["Screen"])
screen = bpy.data.objects.new("screen", me)
bpy.context.collection.objects.link(screen)
lid_parts.append(screen)
# The screen faces -Y (toward the user).
assert me.polygons[0].normal.y < 0

# Open: tip the lid back (toward +Y) about the hinge axis, from upright by OPEN - 90 degrees.
tilt = Matrix.Translation((0, HINGE_Y, HINGE_Z)) @ Matrix.Rotation(-(OPEN - math.radians(90)), 4, "X")
for p in lid_parts:
    p.data.transform(tilt)
    parts.append(p)

# --- Join, smooth, export ---------------------------------------------------------------------
bpy.ops.object.select_all(action="DESELECT")
for p in parts + keys:
    p.select_set(True)
bpy.context.view_layer.objects.active = base
bpy.ops.object.join()
laptop = bpy.context.active_object
laptop.name = "laptop"
bm = bmesh.new()
bm.from_mesh(laptop.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
bm.to_mesh(laptop.data)
bm.free()
for p in laptop.data.polygons:
    p.use_smooth = True
laptop.data.set_sharp_from_angle(angle=math.radians(40))

tris = sum(len(p.vertices) - 2 for p in laptop.data.polygons)
print(f"laptop: {tris} triangles, materials {[m.name for m in laptop.data.materials]}")

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_apply=True, export_yup=True, export_materials="EXPORT", export_normals=True, export_texcoords=False)

if PREVIEW:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 1200, 800
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.9, 0.9, 0.92, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    scene.world = world
    bpy.ops.mesh.primitive_plane_add(size=2, location=(0, 0, -0.0001))
    desk = bpy.context.active_object
    desk.data.materials.append(material("Desk", (0.75, 0.6, 0.42), 0.0, 0.5))
    bpy.ops.object.light_add(type="AREA", location=(0.3, -0.4, 0.6))
    light = bpy.context.active_object
    light.data.energy = 60
    light.data.size = 0.8
    light.rotation_euler = (math.radians(40), 0, math.radians(30))
    bpy.ops.object.camera_add(location=(0.36, -0.5, 0.32))
    cam = bpy.context.active_object
    direction = Vector((0, 0.02, 0.06)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 50
    scene.camera = cam
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
