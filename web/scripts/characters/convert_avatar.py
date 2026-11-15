# Blender (headless): Rocketbox avatar FBX -> GLB with rebuilt PBR materials and full-size textures.
#
#   blender -b --factory-startup --python convert_avatar.py -- <avatar.fbx> <texture_dir> <out.glb>
#
# texture_dir holds the lossless textures made by build.sh: <prefix>_<part>_color.png / _normal.png /
# _rough.png (roughness made from Rocketbox's specular map) for body and head, and
# <prefix>_<part>_opacity_color.png (RGBA) for hair/eyelash cards and glasses. The FBX's 3ds Max
# materials don't survive import, so every material is rebuilt from those files. They are compressed
# once, to WebP, on export.

import os
import sys

import bmesh
import bpy

fbx, texdir, out = sys.argv[sys.argv.index("--") + 1:]
QUALITY = int(os.environ.get("WEBP_QUALITY", "90"))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)

for o in list(bpy.data.objects):
    if o.type == "EMPTY":  # "Bip01 Footsteps" helper
        bpy.data.objects.remove(o)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
for o in bpy.data.objects:
    if o.type == "ARMATURE":
        o.animation_data_clear()


def img(name, non_color=False):
    path = os.path.join(texdir, name)
    if not os.path.exists(path):
        return None
    i = bpy.data.images.load(path)
    if non_color:
        i.colorspace_settings.name = "Non-Color"
    return i


def build(mat, color, normal=None, rough=None, alpha=False, roughness=0.75):
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = color
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "DITHERED"
    if rough:
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = rough
        nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    if normal:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])


def flat(mat, rgba, roughness):
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness


for o in bpy.data.objects:
    if o.type != "MESH":
        continue
    drop = []
    for idx, m in enumerate(o.data.materials):
        base = m.name.split(".")[0]  # e.g. f015_body, f015_glasses, f015_opacity
        kind = base.rsplit("_", 1)[-1]
        if kind == "opacity":  # hair and eyelash cards
            c = img(base + "_color.png")
            if c is None:
                drop.append(idx)
            else:
                build(m, c, alpha=True, roughness=0.6)
        elif kind in ("body", "head"):
            build(m, img(base + "_color.png"), img(base + "_normal.png", True), img(base + "_rough.png", True))
        else:  # extras such as glasses: textured with alpha when available, else dark plastic
            c = img(base + "_opacity_color.png")
            if c is not None:
                build(m, c, alpha=True, roughness=0.25)
            else:
                flat(m, (0.03, 0.03, 0.035, 1), 0.25)
    if drop:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in drop], context="FACES")
        bm.to_mesh(o.data)
        bm.free()
    o.name = "Body"
    print("MESH", o.name, len(o.data.polygons), [m.name for m in o.data.materials], "dropped", drop)

bpy.ops.export_scene.gltf(
    filepath=out, export_format="GLB", export_animations=False, export_image_format="WEBP", export_image_quality=QUALITY, export_yup=True, export_apply=False
)
print("WROTE", out, os.path.getsize(out))
