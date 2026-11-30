"""The Game Room's realistic furniture (plan docs/plans/game-room-v3.md), cut from Sketchfab downloads
(CC-BY, credited in public/models/interior/CREDITS.md):

    blender -b --factory-startup --python web/scripts/agents/convert_game_room_v3.py -- \\
        <downloads dir: one folder per model with scene.gltf> <out dir> [name ...]

Each model is cleaned (parts dropped), turned so its front faces +z (three.js; Blender -y), scaled
to its real size, centred on x and z and stood on y = 0 (hanging lights hang from y = 0 instead),
slimmed to a triangle budget, its textures shrunk, and written as `<out>.glb` with a `<out>.png`
preview. Fixes that keep other people's work out of the room:

- arcade_cabinet: the monitor's picture (a well-known fighting game's title screen) is painted
  black and its faces get their own material, `ArcadeScreen`, so our own games show there; the
  marquee's faces get `ArcadeMarquee`, where the game's name is lit. The film title and the
  slogan in the side art's neon signs are redrawn as our own words in the art's pixel lettering.
  The download stands turned 37 degrees; it is turned so its screen faces front.
- dart_cabinet: the cabinet's own board is cut out (the game hangs its regulation board in the
  hole), and the brand line at the top of the doors' chalk boards is painted out.

`anchors.json` in the out dir records points the code needs: the arcade screen's and marquee's
centre, size and tilt, and the dart cabinet's board centre.
"""

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
SRC, OUT = argv[0], argv[1]
ONLY = set(argv[2:])
os.makedirs(OUT, exist_ok=True)

Q = math.pi / 2

# name: source folder, what to keep or drop (object name substrings), the turn that makes it face
# +z (radians about up), which size to scale to (axis "h" height, "w" width (x), "d" depth (z),
# after the turn) and to what, the triangle budget, the texture edge, and how it stands.
MODELS = {
    "air_hockey": dict(src="air_hockey", yaw=Q, fit=("w", 2.13), tris=12000, tex=2048),
    # Object_2 is the screen's tinted glass: drawn solid it hides the picture, so it goes.
    "arcade_cabinet": dict(src="arcade_machine", drop_exact=["Object_2"], fit=("h", 1.86), tris=16000, tex=2048, fix="arcade"),
    "pendant_edison": dict(src="bar_ceiling_light_-_2048px2", fit=("h", 1.25), tris=6000, tex=1024, hang=True),
    "claw_machine": dict(src="claw_machine", fit=("h", 1.95), tris=16000, tex=1024),
    "dart_cabinet": dict(src="dartboard_cabinet", fit=("w", 1.19), tris=12000, tex=2048, fix="dart_cabinet", wall=True),
    "bar_stool": dict(src="dima_upholstered_barstool", drop=["defaultMaterial"], keep_exact=["defaultMaterial.001", "defaultMaterial.002", "defaultMaterial.003"], fit=("h", 1.02), tris=9000, tex=1024),
    "foosball_table": dict(src="foosball_table", fit=("w", 1.42), tris=20000, tex=2048),
    "trophy": dict(src="golden_trophy", fit=("h", 0.42), tris=4000, tex=1024),
    "dart": dict(src="grandmaster_dart", fit=("h", 0.155), tris=600, tex=512),
    "jukebox": dict(src="jukebox", yaw=-Q, fit=("h", 1.55), tris=18000, tex=2048),
    "sofa_sectional": dict(src="large_corner_sectional_sofa", fit=("h", 0.86), tris=16000, tex=2048),
    "pinball": dict(src="pinball_machine", fit=("h", 1.92), tris=30000, tex=1024),
    "pool_light": dict(src="pool_table_light_-_2048px2", fit=("w", 1.25), tris=12000, tex=1024, hang=True),
    "pool_table": dict(src="pool_table_traditional", yaw=Q, drop=["ceiling_light", "pool_cue"], fit=("w", 2.49), tris=24000, tex=2048),
    "table_tennis": dict(src="professional_table_tennis", square=True, fit=("w", 2.74), tris=26000, tex=1024),
    "bar_counter": dict(src="pub_counter", yaw=math.pi, drop=["Object_16", "Object_18", "Object_20", "Object_28", "Object_4"], fit=("h", 1.08), tris=12000, tex=2048),
    "shoe_rack": dict(src="shoes_rack", fit=("w", 1.5), tris=14000, tex=1024, wall=True),
    "bean_bag": dict(src="simple_bean_bag", fit=("h", 0.62), tris=8000, tex=1024),
    "back_bar": dict(src="wooden_back_bar_cabinet_-_4096px2", fit=("h", 2.3), tris=16000, tex=2048, wall=True),
    "track_spot": dict(src="051017_illumo_lightstar_track_light", fit=("h", 0.13), tris=3000, tex=512, hang=True),
    # The game stations (second list).
    "chess_table": dict(src="small_antique_table_asset", keep=["Table_Tablea", "Table Pac"], fit=("h", 0.76), tris=6000, tex=2048),
    "chesterfield": dict(src="leather_armchair_gamedev", fit=("h", 0.8), tris=10000, tex=2048),
    "bookcase_tall": dict(src="wooden_bookcases_with_books", keep_prefix=["Victorian Bookcase Tall"], fit=("h", 2.0), tris=6000, tex=2048, wall=True),
    "bookcase_small": dict(src="wooden_bookcases_with_books", keep_prefix=["Victorian Bookcase Small"], square=True, fit=("h", 1.25), tris=4000, tex=2048, wall=True),
    "bankers_lamp": dict(src="desk_lamp", fit=("h", 0.42), tris=4000, tex=1024),
    "floor_lamp_brass": dict(src="classic_brass_floor_lamp__free", fit=("h", 1.65), tris=6000, tex=1024),
    "side_table_antique": dict(src="antique_table", fit=("h", 0.72), tris=6000, tex=1024),
    "globe": dict(src="antique_globe", fit=("h", 0.5), tris=5000, tex=1024),
    "decanter": dict(src="whiskey_decanterglass_lowpoly", fit=("h", 0.3), tris=1500, tex=1024),
    "diner_booth": dict(src="2k_textured_diner_booth_w_table", fit=("h", 1.15), tris=9000, tex=2048),
    "bowling_ball": dict(src="bowling_ball", fit=("h", 0.218), tris=1600, tex=1024),
    "sports_bag": dict(src="sports_bag", fit=("w", 0.62), tris=5000, tex=1024),
    "drawing_table": dict(src="industrial_drawing_table", fit=("h", 1.6), tris=10000, tex=1024),
    "chalkboard": dict(src="reversible_chalkboard", yaw=-Q, fit=("h", 1.85), tris=2000, tex=1024),
    "screen_cart": dict(src="universal_mobile_cart_for_interactive_whiteboard", fit=("h", 1.85), tris=10000, tex=1024),
    # The last five: the bowling corner booth (its curved leather seat, cut out of a restaurant corner:
    # the walls, floor, ceiling, windows and table base dropped), the drawing corner's easel (the one with a painting), its chair,
    # a pouf and paint brushes.
    "corner_booth": dict(src="restaurant_building_corner_booth", keep_exact=["Material2.003"], keep=["__none__"], fit=("h", 1.1), tris=14000, tex=2048),
    "easel": dict(src="easel____easel_with_painting", keep=["Easel3_Easel1"], fit=("h", 1.85), tris=2000, tex=2048),
    "accent_chair": dict(src="modern_upholstered_armchair_-_4096px2", fit=("h", 0.9), tris=9000, tex=2048),
    "pouf": dict(src="designer_pouf_ottoman_01", fit=("h", 0.42), tris=6000, tex=1024),
    "paint_brushes": dict(src="cc0_-_paint_brush_3", fit=("h", 0.21), tris=1100, tex=512),
    # The tropical pack: one plant each, by the name of its parts.
    "plant_banana": dict(src="tropical_plants_pack_m02p", keep=["Banana_B091"], fit=("h", 2.1), tris=4000, tex=1024),
    "plant_palm": dict(src="tropical_plants_pack_m02p", keep=["Palm_B083"], fit=("h", 2.4), tris=5000, tex=1024),
    "plant_monstera": dict(src="tropical_plants_pack_m02p", keep=["Monstera_B072"], fit=("h", 1.15), tris=5000, tex=1024),
    "plant_fern": dict(src="tropical_plants_pack_m02p", keep=["Fern_B052_"], fit=("h", 0.75), tris=4000, tex=1024),
}

anchors_path = os.path.join(OUT, "anchors.json")
anchors = json.load(open(anchors_path)) if os.path.exists(anchors_path) else {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def tris_of(objs):
    n = 0
    for o in objs:
        for p in o.data.polygons:
            n += len(p.vertices) - 2
    return n


def bounds(objs):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    return lo, hi


def bake_transforms():
    """Every mesh in world space with no parent, no transform; everything else removed."""
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    for o in meshes():
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)


def transform_all(m):
    for o in meshes():
        o.data.transform(m)
        o.data.update()


def paint_rect(img, u0, v0, u1, v1, rgba):
    """Fills a rectangle of an image (u right, v down from the image's top, 0..1)."""
    w, h = img.size
    px = list(img.pixels)
    x0, x1 = int(u0 * w), int(u1 * w)
    # Blender's pixel rows run bottom to top.
    y0, y1 = int((1 - v1) * h), int((1 - v0) * h)
    for y in range(max(0, y0), min(h, y1)):
        for x in range(max(0, x0), min(w, x1)):
            i = (y * w + x) * 4
            px[i : i + 4] = rgba
    img.pixels[:] = px
    img.update()


def faces_in_uv(o, test):
    """Indices of the faces whose UV centre passes `test(u, v_down)`."""
    uv = o.data.uv_layers.active.data
    out = []
    for p in o.data.polygons:
        u = sum(uv[i].uv.x for i in p.loop_indices) / p.loop_total
        v = sum(uv[i].uv.y for i in p.loop_indices) / p.loop_total
        if test(u, 1 - v):
            out.append(p.index)
    return out


def image_rgba(img):
    """An image's pixels as an (h, w, 4) array, its top row first (as the file shows it)."""
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return np.flipud(a.reshape(h, w, 4)).copy()


def set_image_rgba(img, a):
    img.pixels.foreach_set(np.flipud(a).ravel())
    img.update()


# A 5 by 7 pixel face for the signs' new words, a row a string, top row first.
PIXEL_FONT = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
}


def pixel_word(a, word, x0, y0, bw, bh, rgb, flip):
    """Draws `word` in the pixel face, its box's top-left at (x0, y0), blocks bw by bh pixels.
    `flip`: the art is mapped upside down (its faces show the image's rows bottom to top)."""
    for k, ch in enumerate(word):
        rows = PIXEL_FONT[ch]
        for g, row in enumerate(rows):
            y = y0 + (len(rows) - 1 - g if flip else g) * bh
            for c, bit in enumerate(row):
                if bit == "1":
                    x = x0 + (k * 6 + c) * bw
                    a[y : y + bh, x : x + bw, :3] = rgb


def fix_arcade_art():
    """The side art's two neon signs that spell someone else's words get our own, in the art's
    pixel lettering and colours: the film title becomes POLLY over GAMES, the slogan RETRO. The
    side panels' art is mapped upside down, so the words are drawn that way. Pixel boxes are in
    the 4096 px texture, measured from the file."""
    img = next((i for i in bpy.data.images if i.name.startswith("lambert3SG_baseColor")), None)
    if img is None or tuple(img.size) != (4096, 4096):
        raise SystemExit("arcade: the side art is not the 4096 px texture these boxes were measured on")
    a = image_rgba(img)
    # The film title's two lines on a dark navy sign (x 423-578, y 1261-1379): the sign's ground
    # over them, then the new lines, POLLY above GAMES as they show.
    a[1256:1384, 418:584, :3] = (0.067, 0.033, 0.206)
    red = (0.9, 0.09, 0.36)
    pixel_word(a, "POLLY", 428, 1329, 5, 7, red, flip=True)
    pixel_word(a, "GAMES", 428, 1263, 5, 7, red, flip=True)
    # The slogan's red letters across three frosted panels (x 2112-2434, y 834-920): each red pixel
    # takes the panel's colour from the row just above the letters, then RETRO goes on.
    box = a[834:920, 2108:2438, :3]
    above = a[826, 2108:2438, :3]
    # Reddish: the letters and their soft edges against the panels and the dark gaps.
    letters = (box[..., 0] > box[..., 1] + 0.15) & (box[..., 0] > box[..., 2] + 0.1)
    box[letters] = np.broadcast_to(above, box.shape)[letters]
    pixel_word(a, "RETRO", 2128, 838, 10, 11, (0.72, 0.05, 0.19), flip=True)
    set_image_rgba(img, a)


def fix_arcade(spec):
    """The monitor's picture painted black and its faces made the `ArcadeScreen` material; the
    gray monitor surround painted black like a real cabinet's bezel; the marquee's faces made
    `ArcadeMarquee`; the side art's signs redrawn."""
    rect = (0.325, 0.405, 0.75, 0.81)
    obj = next(o for o in meshes() if any(s.material and s.material.name == "lambert5SG" for s in o.material_slots))
    for img in bpy.data.images:
        if img.name.startswith("lambert5SG_baseColor"):
            paint_rect(img, *rect, (0.02, 0.02, 0.025, 1))
            a = image_rgba(img)
            rgb = a[..., :3]
            gray = (rgb[..., 0] > 0.25) & (rgb[..., 0] < 0.9) & (np.ptp(rgb, axis=-1) < 0.05)
            rgb[gray] = (0.022, 0.022, 0.026)
            set_image_rgba(img, a)
    fix_arcade_art()

    def own_material(o, faces, name, rough):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (0.01, 0.01, 0.012, 1)
        bsdf.inputs["Roughness"].default_value = rough
        o.data.materials.append(mat)
        idx = len(o.data.materials) - 1
        for p in o.data.polygons:
            if p.index in faces:
                p.material_index = idx

    sel = set(faces_in_uv(obj, lambda u, v: rect[0] < u < rect[2] and rect[1] < v < rect[3]))
    own_material(obj, sel, "ArcadeScreen", 0.08)
    # The marquee: one quad on the side art's texture, its picture laid on its side at the left edge.
    side = next(o for o in meshes() if any(s.material and s.material.name == "lambert3SG" for s in o.material_slots))
    marquee = set(faces_in_uv(side, lambda u, v: u < 0.045 and 0.615 < v < 0.772))
    if len(marquee) != 2:
        raise SystemExit(f"arcade: expected the marquee's 2 faces, found {len(marquee)}")
    own_material(side, marquee, "ArcadeMarquee", 0.35)
    return sel, obj, marquee, side


def face_toward_front(obj, faces):
    """Turns everything about up so these faces look along -y (three.js +z), the way the room's
    pieces face."""
    n = Vector((0.0, 0.0, 0.0))
    for i in faces:
        p = obj.data.polygons[i]
        n += p.normal * p.area
    transform_all(Matrix.Rotation(-math.pi / 2 - math.atan2(n.y, n.x), 4, "Z"))


def screen_anchor(obj, sel):
    """The screen faces' centre, size (across, up the face) and tilt back from upright, in three.js axes."""
    pts = []
    n = Vector((0, 0, 0))
    for p in obj.data.polygons:
        if p.index in sel:
            n += p.normal * p.area
            for vi in p.vertices:
                pts.append(obj.data.vertices[vi].co.copy())
    n.normalize()
    lo = Vector(map(min, *pts))
    hi = Vector(map(max, *pts))
    c = (lo + hi) / 2
    # Blender (x, y, z) -> three (x, z, -y). The face looks along n; its tilt is how far it leans back.
    tilt = math.atan2(n.z, -n.y)
    across = hi.x - lo.x
    up = math.hypot(hi.z - lo.z, hi.y - lo.y)
    return {"center": [round(c.x, 4), round(c.z, 4), round(-c.y, 4)], "w": round(across, 4), "h": round(up, 4), "tilt": round(tilt, 4)}


def fix_dart_cabinet(spec):
    """Cuts the cabinet's own board out; paints out the brand line on the chalk boards."""
    for img in bpy.data.images:
        if img.name.startswith("Dart_SET-3_1K_baseColor"):
            paint_rect(img, 0.04, 0.04, 0.48, 0.17, (0.04, 0.04, 0.045, 1))
            paint_rect(img, 0.52, 0.04, 0.96, 0.17, (0.04, 0.04, 0.045, 1))
    obj = next(o for o in meshes() if any(s.material and s.material.name.startswith("Dart_SET-2") for s in o.material_slots))
    cu, cv, r = 0.319, 0.6875, 0.30
    sel = faces_in_uv(obj, lambda u, v: (u - cu) ** 2 + (v - cv) ** 2 < r * r)
    pts = [obj.data.vertices[vi].co.copy() for i in sel for vi in obj.data.polygons[i].vertices]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in sel], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    return pts


def decimate(budget):
    objs = meshes()
    total = tris_of(objs)
    if total <= budget:
        return total
    ratio = budget / total
    for o in objs:
        if len(o.data.polygons) < 200:
            continue
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new("dec", "DECIMATE")
        m.ratio = ratio
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
    return tris_of(meshes())


def shrink_textures(edge):
    for img in bpy.data.images:
        w, h = img.size
        if w == 0 or h == 0 or max(w, h) <= edge:
            continue
        k = edge / max(w, h)
        img.scale(max(1, int(w * k)), max(1, int(h * k)))


def preview(path):
    lo, hi = bounds(meshes())
    c = (lo + hi) / 2
    r = (hi - lo).length / 2
    scn = bpy.context.scene
    scn.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scn.render.resolution_x = scn.render.resolution_y = 512
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.82, 0.82, 0.84, 1)
    scn.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(50), 0, math.radians(25))
    scn.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = r * 2.3
    scn.collection.objects.link(cam)
    scn.camera = cam
    d = Vector((0.45, -1, 0.35)).normalized()
    cam.location = c + d * r * 4
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    scn.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(sun, do_unlink=True)


for out, spec in MODELS.items():
    if ONLY and out not in ONLY:
        continue
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, spec["src"], "scene.gltf"))
    bake_transforms()
    for o in list(meshes()):
        name = o.name
        if name in spec.get("keep_exact", []):
            continue
        if spec.get("keep_prefix") and not any(name.startswith(k) for k in spec["keep_prefix"]):
            bpy.data.objects.remove(o, do_unlink=True)
        elif spec.get("keep") and not any(k in name for k in spec["keep"]):
            bpy.data.objects.remove(o, do_unlink=True)
        elif any(d in name for d in spec.get("drop", [])) or name in spec.get("drop_exact", []):
            bpy.data.objects.remove(o, do_unlink=True)
    # Blended materials are drawn opaque (a felt or a stool seat is not glass); real glass keeps it.
    # The glTF exporter reads alpha and transmission from the shader, not the blend mode, so the
    # Principled BSDF's Alpha is unlinked and set to 1 and its transmission to 0 as well.
    for m in bpy.data.materials:
        if getattr(m, "blend_method", "OPAQUE") == "BLEND" and "glass" not in m.name.lower():
            m.blend_method = "OPAQUE"
            if hasattr(m, "surface_render_method"):
                m.surface_render_method = "DITHERED"
            for node in (m.node_tree.nodes if m.use_nodes and m.node_tree else []):
                if node.type != "BSDF_PRINCIPLED":
                    continue
                for key in ("Alpha", "Transmission Weight", "Transmission"):
                    socket = node.inputs.get(key)
                    if socket is None:
                        continue
                    for link in list(socket.links):
                        m.node_tree.links.remove(link)
                    socket.default_value = 1.0 if key == "Alpha" else 0.0
    extra = None
    if spec.get("fix") == "arcade":
        extra = fix_arcade(spec)
    if spec.get("fix") == "dart_cabinet":
        extra = fix_dart_cabinet(spec)

    # A model saved at an angle: the turn about up that makes its footprint smallest squares it up.
    if spec.get("square"):
        pts = [o.matrix_world @ v.co for o in meshes() for v in o.data.vertices][::7]
        best = (1e18, 0.0)
        for i in range(0, 180):
            a = math.radians(i * 0.5)
            ca, sa = math.cos(a), math.sin(a)
            xs = [p.x * ca - p.y * sa for p in pts]
            ys = [p.x * sa + p.y * ca for p in pts]
            area = (max(xs) - min(xs)) * (max(ys) - min(ys))
            if area < best[0]:
                best = (area, a)
        transform_all(Matrix.Rotation(best[1], 4, "Z"))
        lo, hi = bounds(meshes())
        if hi.y - lo.y > hi.x - lo.x:
            transform_all(Matrix.Rotation(math.pi / 2, 4, "Z"))
    # The arcade cabinet was saved turned: its screen sets which way is front.
    if spec.get("fix") == "arcade":
        face_toward_front(extra[1], extra[0])
    # Turn (Blender z up; a turn about up is the same in both frames), scale, and stand.
    transform_all(Matrix.Rotation(spec.get("yaw", 0.0), 4, "Z"))
    lo, hi = bounds(meshes())
    size = {"w": hi.x - lo.x, "h": hi.z - lo.z, "d": hi.y - lo.y}
    axis, target = spec["fit"]
    k = target / size[axis]
    transform_all(Matrix.Scale(k, 4))
    lo, hi = bounds(meshes())
    dz = -hi.z if spec.get("hang") else -lo.z
    # A wall piece's back (+y in Blender, -z in three.js) on z = 0; others centred.
    dy = -hi.y if spec.get("wall") else -(lo.y + hi.y) / 2
    shift = Matrix.Translation(Vector((-(lo.x + hi.x) / 2, dy, dz)))
    transform_all(shift)
    full = Matrix.Translation(Vector((-(lo.x + hi.x) / 2, dy, dz))) @ Matrix.Scale(k, 4) @ Matrix.Rotation(spec.get("yaw", 0.0), 4, "Z")

    if spec.get("fix") == "arcade":
        sel, obj, marquee, side = extra
        anchors["arcade_cabinet"] = {"screen": screen_anchor(obj, sel), "marquee": screen_anchor(side, marquee)}
    if spec.get("fix") == "dart_cabinet":
        pts = [full @ p for p in extra]
        lo2 = Vector(map(min, *pts))
        hi2 = Vector(map(max, *pts))
        c = (lo2 + hi2) / 2
        anchors["dart_cabinet"] = {"board": {"center": [round(c.x, 4), round(c.z, 4), round(-c.y, 4)], "diameter": round(max(hi2.x - lo2.x, hi2.z - lo2.z), 4)}}

    n = decimate(spec["tris"])
    shrink_textures(spec["tex"])
    lo, hi = bounds(meshes())
    path = os.path.join(OUT, out + ".glb")
    # JPEG keeps the files small; the plants need their leaves' alpha, so they keep PNG.
    fmt = "AUTO" if out.startswith("plant_") else "JPEG"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_image_format=fmt, export_jpeg_quality=88, export_apply=True, export_cameras=False, export_lights=False, export_yup=True)
    preview(os.path.join(OUT, out + ".png"))
    print(f"MODEL {out}: {n} tris, size w {hi.x - lo.x:.3f} h {hi.z - lo.z:.3f} d {hi.y - lo.y:.3f}, {os.path.getsize(path) // 1024} KB")

json.dump(anchors, open(anchors_path, "w"), indent=1)
print("ANCHORS", json.dumps(anchors))
