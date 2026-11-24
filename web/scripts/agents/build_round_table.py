"""Builds the Meeting floor's round conference table, `round_table.glb`, from scratch (no source
model).

    blender -b --factory-startup --python web/scripts/agents/build_round_table.py -- <out.glb> [preview.png]

A round table for 12, 5.2 m across, its top at 0.74 m: a light oak top with an eased edge and a
slim chamfer underneath, a frosted glass place panel set into the top in front of each of the 12
seats, a 12-point compass star inlaid in the middle (each ray split into a dark and a light half,
so it reads as marquetry), a slim brass ring round the star, and a wide oak drum base on a dark
recessed plinth.

Parts by material, which the office replaces per theme (interior/modelKit.ts): `Top` (oak),
`Inset` (the frosted place panels), `InlayDark` and `InlayLight` (the star's halves), `Ring`
(brass), `Base` (the oak drum) and `Plinth` (black).

Result: origin on the floor under the middle, +Y up, a seat's place panel at every 30 degrees from
+Z, UVs in metres (box projected, so wood grain keeps its scale), about 3.5k triangles, no
textures.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None

R = 2.6  # top radius
TOP = 0.74  # top surface height
THICK = 0.05  # top thickness at the edge
SEG = 96  # segments round the top
SEATS = 12
# Place panels: an annular sector in front of each seat, slightly proud of the top.
INSET_R0, INSET_R1 = 1.9, 2.38
INSET_HALF = math.radians(9.5)
INSET_ROUND = 0.05  # corner rounding of the panels
PROUD = 0.0015  # how far inlays stand over the top (no z-fighting, reads as flush)
# The star: 12 rays, their tips at STAR_R, the notches between them at STAR_IN.
STAR_R, STAR_IN, STAR_CORE = 1.34, 0.6, 0.07
RING_R0, RING_R1 = 1.47, 1.5
BASE_R0, BASE_R1 = 1.05, 0.92  # drum radius at the bottom and at the top
PLINTH_H, PLINTH_IN = 0.06, 0.035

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
    "Top": material("Top", (0.62, 0.47, 0.32), 0.0, 0.45),
    "Inset": material("Inset", (0.86, 0.88, 0.88), 0.0, 0.3),
    "InlayDark": material("InlayDark", (0.24, 0.15, 0.09), 0.0, 0.45),
    "InlayLight": material("InlayLight", (0.8, 0.68, 0.5), 0.0, 0.45),
    "Ring": material("Ring", (0.78, 0.6, 0.32), 1.0, 0.25),
    "Base": material("Base", (0.62, 0.47, 0.32), 0.0, 0.45),
    "Plinth": material("Plinth", (0.05, 0.05, 0.055), 0.0, 0.5),
}

# Blender frame: X right, Y away (glTF -Z), Z up. Seat k's panel faces glTF +Z turned by k * 30
# degrees, so in Blender its direction is (sin a, -cos a).


def new_object(name, bm, mat):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(MATS[mat])
    bpy.context.collection.objects.link(obj)
    return obj


def lathe(name, profile, mat, seg=SEG, cap_top=None, cap_bottom=None):
    """A solid of revolution round Z from (radius, height) points, outside first; caps at the
    ends of the profile when given (a fan to the axis)."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(seg):
            k = (i + 1) % seg
            bm.faces.new((a[i], a[k], b[k], b[i]))
    if cap_top is not None:
        centre = bm.verts.new((0, 0, profile[cap_top][1]))
        ring = rings[cap_top]
        for i in range(seg):
            bm.faces.new((ring[i], ring[(i + 1) % seg], centre))
    if cap_bottom is not None:
        centre = bm.verts.new((0, 0, profile[cap_bottom][1]))
        ring = rings[cap_bottom]
        for i in range(seg):
            bm.faces.new((ring[(i + 1) % seg], ring[i], centre))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat)


def slab(name, outline, z0, z1, mat):
    """A flat prism from a closed outline (counter-clockwise seen from above), z0 to z1."""
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, z0)) for x, y in outline]
    hi = [bm.verts.new((x, y, z1)) for x, y in outline]
    n = len(outline)
    bm.faces.new(hi)
    bm.faces.new(list(reversed(lo)))
    for i in range(n):
        k = (i + 1) % n
        bm.faces.new((lo[i], lo[k], hi[k], hi[i]))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat)


def rounded_sector(r0, r1, half, rounding, steps=8, corner=3):
    """The outline of an annular sector from angle -half to +half (about +X), counter-clockwise,
    its four corners rounded by `rounding` metres (a quadratic curve through each corner)."""
    outer = [(r1 * math.cos(-half + 2 * half * i / steps), r1 * math.sin(-half + 2 * half * i / steps)) for i in range(steps + 1)]
    inner = [(r0 * math.cos(half - 2 * half * i / steps), r0 * math.sin(half - 2 * half * i / steps)) for i in range(steps + 1)]
    poly = outer + inner
    corners = {0, steps, steps + 1, 2 * steps + 1}
    out = []
    n = len(poly)
    for i, p in enumerate(poly):
        if i not in corners:
            out.append(p)
            continue
        a, b = poly[i - 1], poly[(i + 1) % n]

        def toward(q, d):
            dx, dy = q[0] - p[0], q[1] - p[1]
            length = math.hypot(dx, dy)
            k = min(d, length / 2) / length
            return (p[0] + dx * k, p[1] + dy * k)

        # Along the arc the neighbour is close: walk along the straight side for the full radius.
        p1, p2 = toward(a, rounding), toward(b, rounding)
        for j in range(corner + 1):
            t = j / corner
            out.append(
                (
                    (1 - t) ** 2 * p1[0] + 2 * (1 - t) * t * p[0] + t * t * p2[0],
                    (1 - t) ** 2 * p1[1] + 2 * (1 - t) * t * p[1] + t * t * p2[1],
                )
            )
    return out


def turned(outline, angle):
    c, s = math.cos(angle), math.sin(angle)
    return [(x * c - y * s, x * s + y * c) for x, y in outline]


objects = []

# --- The top: a flat upper face to an eased edge, a short vertical band, a chamfer underneath.
objects.append(
    lathe(
        "Top",
        [
            (R - 0.012, TOP),
            (R - 0.002, TOP - 0.003),
            (R, TOP - 0.012),
            (R, TOP - 0.03),
            (R - 0.05, TOP - THICK),
            (R - 0.06, TOP - THICK),
        ],
        "Top",
        cap_top=0,
        cap_bottom=5,
    )
)

# --- The place panels, one in front of each seat. Seat k sits at glTF angle k * 30 degrees from
# +Z, which is Blender direction (sin a, -cos a): angle -90 + k * 30 degrees from +X.
panel = rounded_sector(INSET_R0, INSET_R1, INSET_HALF, INSET_ROUND)
for k in range(SEATS):
    a = math.radians(-90 - k * 30)
    objects.append(slab(f"Inset{k}", turned(panel, a), TOP - 0.002, TOP + PROUD, "Inset"))

# --- The star: each ray is a kite from the centre to its tip, split along its axis into a dark
# and a light half.
for k in range(SEATS):
    a = math.radians(-90 - k * 30)
    tip = (STAR_R * math.cos(a), STAR_R * math.sin(a))
    left = (STAR_IN * math.cos(a + math.pi / SEATS), STAR_IN * math.sin(a + math.pi / SEATS))
    right = (STAR_IN * math.cos(a - math.pi / SEATS), STAR_IN * math.sin(a - math.pi / SEATS))
    core = (0.0, 0.0)
    objects.append(slab(f"RayL{k}", [core, tip, left], TOP - 0.002, TOP + PROUD, "InlayLight"))
    objects.append(slab(f"RayD{k}", [core, right, tip], TOP - 0.002, TOP + PROUD, "InlayDark"))
# A small brass boss at the centre, and the brass ring round the star.
objects.append(lathe("Boss", [(STAR_CORE, TOP + PROUD + 0.0005), (STAR_CORE, TOP - 0.002)], "Ring", seg=32, cap_top=0))
objects.append(
    lathe(
        "Ring",
        [(RING_R0, TOP + PROUD), (RING_R1, TOP + PROUD), (RING_R1, TOP - 0.002), (RING_R0, TOP - 0.002)],
        "Ring",
        seg=SEG,
    )
)
# The ring's inside wall closes it (the lathe above runs outer top, inner... make the band solid).
objects.append(lathe("RingIn", [(RING_R0, TOP - 0.002), (RING_R0, TOP + PROUD)], "Ring", seg=SEG))

# --- The base: a drum tapering in to the top's underside, on a recessed dark plinth.
under = TOP - THICK
objects.append(
    lathe(
        "Base",
        [(BASE_R0, PLINTH_H), (BASE_R1, under - 0.01), (BASE_R1 - 0.05, under)],
        "Base",
        seg=64,
        cap_bottom=0,
    )
)
objects.append(lathe("Plinth", [(BASE_R0 - PLINTH_IN, 0.0), (BASE_R0 - PLINTH_IN, PLINTH_H)], "Plinth", seg=64, cap_top=1))

# --- Join by material, UVs in metres (box projection, like the office's kit), export.
bpy.ops.object.select_all(action="DESELECT")
by_mat = {}
for o in objects:
    by_mat.setdefault(o.data.materials[0].name, []).append(o)
joined = []
for name, objs in by_mat.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    joined.append(obj)

for obj in joined:
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            p = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv].uv = (p.x, p.y)
            elif ax >= ay:
                loop[uv].uv = (p.y, p.z)
            else:
                loop[uv].uv = (p.x, p.z)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = False

# Smooth shading on the curved bands (the top's edge, the drum), flat on the flat faces.
for obj in joined:
    if obj.name in ("Top", "Base", "Plinth", "Ring"):
        for poly in obj.data.polygons:
            poly.use_smooth = abs(poly.normal.z) < 0.9

tris = sum(len(o.data.polygons) for o in joined)
print(f"round_table: {tris} triangles")

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_texcoords=True, export_normals=True)

if PREVIEW:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "CYCLES"
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 800
    cam = bpy.data.cameras.new("cam")
    cam_obj = bpy.data.objects.new("cam", cam)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = Vector((0.0, -6.5, 4.2))
    cam_obj.rotation_euler = (math.radians(58), 0, 0)
    scene.camera = cam_obj
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(40), 0, math.radians(30))
    bpy.context.collection.objects.link(sun_obj)
    world = bpy.data.worlds.new("w")
    world.color = (0.8, 0.8, 0.82)
    scene.world = world
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
