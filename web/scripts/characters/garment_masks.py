# Blender (headless) script: build a garment mask for a Rocketbox avatar's body texture.
#
#   blender -b --factory-startup --python garment_masks.py -- <avatar.fbx> <body_color.jpg> <hair.png|-> <out_mask.png> <out_meta.json>
#
# The mask is in the body texture's UV space: R = top garment, G = bottom garment, B = shoes,
# black = skin or anything not recolourable. The web app tints each channel to a chosen colour.
#
# How pixels are labelled:
#   1. Every body face is classified by the bones that move it (skin weights): hands/fingers -> skin,
#      thighs/calves -> bottom, feet/toes -> shoes, spine/clavicles/arms/neck -> top, pelvis -> "waist".
#   2. Skin is detected by colour against this avatar's own hands (always bare), so bare arms, necks
#      and legs stay skin while sleeves, collars and trousers are clothing.
#   3. The texture's UV islands (pattern pieces: jacket, trousers, shoe, hand) each become one garment:
#      the bone class covering most of the piece. Hems, cuffs and waistbands follow their piece.
#      Pieces without a clear vote use colour (closest garment), or height when top and bottom look alike.
#   4. Labels are smoothed (no speckle) and grown past UV island edges (no seams when filtered).
# The metadata holds each garment's mean luminance so the shader can keep fabric shading and detail.

import bmesh
import bpy
import json
import os
import sys

import numpy as np

fbx, color_path, hair_path, out_png, out_json = sys.argv[sys.argv.index("--") + 1:]

TOP, BOTTOM, SHOES, SKIN, WAIST, HEAD = 0, 1, 2, 3, 4, 5
OUT_SIZE = 512


def bone_class(name: str) -> int:
    if "Finger" in name or "Hand" in name:
        return SKIN
    if "Toe" in name or "Foot" in name:
        return SHOES
    if "Thigh" in name or "Calf" in name:
        return BOTTOM
    if name.endswith("Pelvis") or name == "Bip01 Spine":
        return WAIST
    if any(k in name for k in ("Spine1", "Spine2", "Clavicle", "UpperArm", "Forearm", "Neck")):
        return TOP
    return HEAD


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
obj = next(o for o in bpy.data.objects if o.type == "MESH")
me = obj.data
body_slot = next(i for i, m in enumerate(me.materials) if m and m.name.split(".")[0].endswith("_body"))
group_class = {g.index: bone_class(g.name) for g in obj.vertex_groups}

# Per-vertex class weights and bind-pose height.
nv = len(me.vertices)
weights = np.zeros((nv, 6))
heights = np.zeros(nv)
up = 2  # Blender is Z-up
for v in me.vertices:
    heights[v.index] = (obj.matrix_world @ v.co)[up]
    for g in v.groups:
        weights[v.index, group_class.get(g.group, HEAD)] += g.weight
hip_height = np.percentile(heights, 52)

# Body colour texture (sRGB, rows bottom-up like Blender's UV space).
img = bpy.data.images.load(color_path)
W, H = img.size
rgb = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[:, :, :3]

# Rasterise each body face's UV triangle(s) with its class and height.
label = np.full((H, W), -1, dtype=np.int8)
face_id = np.full((H, W), -1, dtype=np.int32)
face_height = {}
face_class = {}
face_area = {}
uv_layer = me.uv_layers.active.data
ys, xs = np.mgrid[0:H, 0:W]
for poly in me.polygons:
    if poly.material_index != body_slot:
        continue
    vids = list(poly.vertices)
    cls = int(np.argmax(weights[vids].sum(axis=0)))
    face_height[poly.index] = float(heights[vids].mean())
    face_class[poly.index] = cls
    face_area[poly.index] = poly.area
    uvs = [uv_layer[li].uv for li in poly.loop_indices]
    pts = np.array([[u.x * W - 0.5, u.y * H - 0.5] for u in uvs])
    for k in range(1, len(pts) - 1):  # triangle fan
        tri = pts[[0, k, k + 1]]
        x0, y0 = np.floor(tri.min(axis=0)).astype(int)
        x1, y1 = np.ceil(tri.max(axis=0)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        px = xs[y0:y1 + 1, x0:x1 + 1]
        py = ys[y0:y1 + 1, x0:x1 + 1]
        (ax, ay), (bx, by), (cx, cy) = tri
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-9:
            continue
        w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
        w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
        inside = (w0 >= -0.01) & (w1 >= -0.01) & (1 - w0 - w1 >= -0.01)
        label[y0:y1 + 1, x0:x1 + 1][inside] = cls
        face_id[y0:y1 + 1, x0:x1 + 1][inside] = poly.index

# Skin reference from the hands: chroma (Cb, Cr) and brightness range.
s255 = rgb * 255.0
Y = 0.299 * s255[..., 0] + 0.587 * s255[..., 1] + 0.114 * s255[..., 2]
Cb = 128 - 0.168736 * s255[..., 0] - 0.331264 * s255[..., 1] + 0.5 * s255[..., 2]
Cr = 128 + 0.5 * s255[..., 0] - 0.418688 * s255[..., 1] - 0.081312 * s255[..., 2]
hands = label == SKIN
if hands.sum() > 200:
    cb0, cr0 = np.median(Cb[hands]), np.median(Cr[hands])
    dist = np.hypot(Cb[hands] - cb0, Cr[hands] - cr0)
    thr = float(np.clip(np.percentile(dist, 90) * 1.25, 5.0, 14.0))
    ylo, yhi = np.percentile(Y[hands], 2) * 0.55, min(np.percentile(Y[hands], 98) * 1.25, 255)
else:
    cb0, cr0, thr, ylo, yhi = 110.0, 150.0, 9.0, 40.0, 255.0
is_skin = (np.hypot(Cb - cb0, Cr - cr0) < thr) & (Y > ylo) & (Y < yhi)


def box_blur(a: np.ndarray, r: int) -> np.ndarray:
    """Mean filter with an integral image (radius r)."""
    p = np.pad(a, r + 1, mode="edge").cumsum(0).cumsum(1)
    k = 2 * r + 1
    out = p[k:, k:] - p[:-k, k:] - p[k:, :-k] + p[:-k, :-k]
    return out[: a.shape[0], : a.shape[1]] / (k * k)


# Smooth the skin decision so fabric noise doesn't create speckles.
skin = box_blur(is_skin.astype(np.float32), 2) > 0.5
# Second pass: shaded skin a bit further from the reference counts when it sits inside skin areas.
near = (np.hypot(Cb - cb0, Cr - cr0) < thr * 1.8) & (Y > ylo * 0.7)
skin |= near & (box_blur(skin.astype(np.float32), 4) > 0.35)
skin = box_blur(skin.astype(np.float32), 2) > 0.45
skin &= label != SHOES  # shoes are never skin (sandals are rare in an office)

# UV islands: connected pieces of the texture layout (jacket, trousers, shoe, hand...). Faces that
# share an edge with identical UVs on both sides belong to the same piece.
bm = bmesh.new()
bm.from_mesh(me)
uvl = bm.loops.layers.uv.active
parent = {f: f for f in face_class}


def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]
        a = parent[a]
    return a


for e in bm.edges:
    linked = [f for f in e.link_faces if f.index in face_class]
    if len(linked) != 2:
        continue
    ends = [{l.vert.index: (round(l[uvl].uv.x, 5), round(l[uvl].uv.y, 5)) for l in f.loops if l.vert in e.verts} for f in linked]
    if ends[0] == ends[1]:
        parent[find(linked[0].index)] = find(linked[1].index)

# Each piece is one garment: the bone class covering most of its area. So a jacket hem moved by the
# thighs stays jacket, a trouser cuff moved by the feet stays trousers, a sleeve stays top.
votes = {}
for f, c in face_class.items():
    if c in (TOP, BOTTOM, SHOES, SKIN):
        v = votes.setdefault(find(f), np.zeros(6))
        v[c] += face_area[f]

lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
n = int(face_id.max()) + 1
fabric = (face_id >= 0) & ~skin
ids = face_id[fabric]
cnt = np.bincount(ids, minlength=n).astype(np.float64)
face_mean = np.stack([np.bincount(ids, weights=lin[fabric][:, c], minlength=n) for c in range(3)], axis=-1)
face_mean /= np.maximum(cnt, 1)[:, None]

face_garment = np.full(n, -1, dtype=np.int8)
hand_piece = np.zeros(n, dtype=bool)  # faces in pieces that are mostly hand (not sleeves)
unresolved = []
for f in face_class:
    v = votes.get(find(f))
    if v is not None and v.sum() > 0:
        c = int(np.argmax(v))
        face_garment[f] = TOP if c == SKIN else c  # hand pieces: only sleeve cuffs are clothing (skin is masked below)
        hand_piece[f] = c == SKIN
    else:
        unresolved.append(f)

# Pieces with no clear vote (only waist/head faces): closest garment colour, height for look-alikes.
top_faces = [f for f in face_class if face_garment[f] == TOP and cnt[f] > 0]
bot_faces = [f for f in face_class if face_garment[f] == BOTTOM and cnt[f] > 0]
mt = np.average(face_mean[top_faces], axis=0, weights=cnt[top_faces]) if top_faces else None
mb = np.average(face_mean[bot_faces], axis=0, weights=cnt[bot_faces]) if bot_faces else None
for f in unresolved:
    if face_class[f] == HEAD:
        face_garment[f] = TOP
    elif mt is not None and mb is not None and np.linalg.norm(mt - mb) > 0.04 and cnt[f] > 0:
        face_garment[f] = TOP if np.linalg.norm(face_mean[f] - mt) < np.linalg.norm(face_mean[f] - mb) else BOTTOM
    else:
        face_garment[f] = TOP if face_height[f] > hip_height else BOTTOM

garment = np.where(face_id >= 0, face_garment[np.maximum(face_id, 0)], -1).astype(np.int8)
garment[skin] = -1

# Bare arms/legs inside a garment piece: each texel goes to whichever is closer in chroma, this
# avatar's skin or that garment's own fabric (robust in shadow, where the plain skin test misses).
for g in (TOP, BOTTOM):
    fab = garment == g
    if fab.sum() < 100:
        continue
    fcb, fcr = np.median(Cb[fab]), np.median(Cr[fab])
    if np.hypot(fcb - cb0, fcr - cr0) < 6:  # fabric is skin-coloured: chroma can't tell them apart
        continue
    to_skin = np.hypot(Cb - cb0, Cr - cr0)
    to_fabric = np.hypot(Cb - fcb, Cr - fcr)
    skinlike = fab & (to_skin < to_fabric * 0.85) & (Y > ylo * 0.6)
    skinlike = box_blur(skinlike.astype(np.float32), 2) > 0.5
    garment[fab & skinlike] = -1

# Hand pieces: everything is skin except sleeve cuffs, i.e. texels clearly closer to the top's fabric
# colour than to skin. If the top is skin-coloured, chroma can't tell them apart: keep it all skin.
# (Hand-weighted faces inside a sleeve piece are sleeve ends: they stay top unless they look like skin.)
hand = (face_id >= 0) & hand_piece[np.maximum(face_id, 0)]
body_top = (garment == TOP) & ~hand
if body_top.sum() > 100:
    fcb, fcr = np.median(Cb[body_top]), np.median(Cr[body_top])
    fy = np.median(Y[body_top])
    to_skin = np.hypot(Cb - cb0, Cr - cr0)
    to_fabric = np.hypot(Cb - fcb, Cr - fcr)
    distinct = np.hypot(fcb - cb0, fcr - cr0) > 8
    cuff = hand & ~is_skin & (to_fabric < to_skin * 0.6) & (np.abs(Y - fy) < 60)
    cuff = (box_blur(cuff.astype(np.float32), 2) > 0.5) if distinct else np.zeros_like(hand)
    garment[hand & ~cuff] = -1
else:
    garment[hand] = -1

if os.environ.get("MASK_DEBUG"):  # colour-coded bone classes, for checking a new avatar by eye
    pal = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1]], np.float32)
    viz = np.where(label[..., None] >= 0, pal[np.maximum(label, 0)], 0) * 0.6 + rgb * 0.4
    dimg = bpy.data.images.new("dbg", W, H, alpha=True)
    dimg.pixels.foreach_set(np.concatenate([viz, np.ones((H, W, 1), np.float32)], -1).ravel())
    dimg.filepath_raw = os.environ["MASK_DEBUG"]
    dimg.file_format = "PNG"
    dimg.save()

# Soft channels, then grow them past island edges so texture filtering never hits "nothing".
chan = np.stack([(garment == c).astype(np.float32) for c in (TOP, BOTTOM, SHOES)], axis=-1)
for i in range(3):
    chan[..., i] = box_blur(chan[..., i], 1)
covered = label >= 0
for _ in range(6):
    grown = np.stack([box_blur(chan[..., i] * covered, 1) for i in range(3)], axis=-1)
    cov = box_blur(covered.astype(np.float32), 1)
    fill = ~covered & (cov > 0)
    chan[fill] = grown[fill] / cov[fill, None]
    covered = covered | fill

# Downsample to OUT_SIZE (box average).
f = W // OUT_SIZE
small = chan[: OUT_SIZE * f, : OUT_SIZE * f].reshape(OUT_SIZE, f, OUT_SIZE, f, 3).mean(axis=(1, 3))
rgba = np.concatenate([small, np.ones((OUT_SIZE, OUT_SIZE, 1), np.float32)], axis=-1)
out = bpy.data.images.new("mask", OUT_SIZE, OUT_SIZE, alpha=True)
out.colorspace_settings.name = "Non-Color"
out.pixels.foreach_set(rgba.astype(np.float32).ravel())
out.filepath_raw = out_png
out.file_format = "PNG"
out.save()

# Metadata: mean luminance (linear) and colour (sRGB hex) per garment, plus hair.
lum = 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]


def stats(mask: np.ndarray) -> dict:
    if mask.sum() < 20:
        return {"lum": 0.2, "color": "#808080", "share": 0.0}
    m = np.clip(rgb[mask].mean(axis=0), 0, 1)
    return {
        "lum": round(float(lum[mask].mean()), 4),
        "color": "#%02x%02x%02x" % tuple(int(round(c * 255)) for c in m),
        "share": round(float(mask.mean()), 4),
    }


meta = {
    "top": stats(garment == TOP),
    "bottom": stats(garment == BOTTOM),
    "shoes": stats(garment == SHOES),
    "skin": {"cb": round(float(cb0), 1), "cr": round(float(cr0), 1), "threshold": round(thr, 1)},
}
if hair_path != "-":
    himg = bpy.data.images.load(hair_path)
    hp = np.array(himg.pixels[:], dtype=np.float32).reshape(himg.size[1], himg.size[0], 4)
    hm = hp[..., 3] > 0.5
    if hm.sum() > 50:
        hl = np.where(hp[..., :3] <= 0.04045, hp[..., :3] / 12.92, ((hp[..., :3] + 0.055) / 1.055) ** 2.4)
        hlum = 0.2126 * hl[..., 0] + 0.7152 * hl[..., 1] + 0.0722 * hl[..., 2]
        meta["hair"] = {"lum": round(float(hlum[hm].mean()), 4)}
with open(out_json, "w") as fh:
    json.dump(meta, fh, indent=1)
print("MASK", out_png, json.dumps(meta))
