"""Bake a lightmap (or ambient occlusion) for a static model or room, headless, with Cycles.

    blender -b --factory-startup --disable-autoexec --python bake_lightmap.py -- \
        room.glb out_dir [--mode lightmap|ao] [--size 1024] [--samples 128] [--gpu] \
        [--sun 62] [--margin 4]

Output in out_dir:
    <name>-uv1.glb        the model with a second UV set (TEXCOORD_1) for the bake
    <name>-<mode>.png     the baked atlas (linear light, 16-bit PNG)
    <name>-<mode>.json    what was baked and how, for your build to check it is not stale

How it bakes (what worked in a real three.js world):
  - A second UV set packed as one atlas with one texel size and a margin (Lightmap Pack).
  - Each surface is plain diffuse in its own base colour, so bounced light carries the right tint.
  - DIFFUSE bake, direct + indirect, no colour pass: a pure light map. Or AO for props.
  - Emissive materials light the scene. A sun (--sun elevation in degrees, 0 = none) and a soft
    sky make an outdoor fill; for rooms, give fixtures emissive materials before baking.
  - Indirect clamp 8 and 6 bounces keep fireflies down. No mipmaps on lightmaps in the app.

Tune at 64 to 128 samples, ship at 512. The first GPU (Metal) bake can sit at 0% CPU for 10 to
20 minutes compiling kernels: it is not hung. Use the GPU alone; adding the CPU made bakes ~10x slower.
"""

import json
import math
import sys
import time
from pathlib import Path

import bpy


def arg(name, default=None):
    a = sys.argv[sys.argv.index("--") + 1 :]
    return a[a.index(name) + 1] if name in a else default


def flag(name):
    return name in sys.argv[sys.argv.index("--") + 1 :]


def main():
    args = sys.argv[sys.argv.index("--") + 1 :]
    src, out = Path(args[0]).resolve(), Path(args[1]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    mode = arg("--mode", "lightmap")
    size = int(arg("--size", 1024))
    samples = int(arg("--samples", 128))
    margin = int(arg("--margin", 4))
    sun_deg = float(arg("--sun", 62))
    name = src.stem

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise SystemExit("No meshes.")

    # 1. A second UV set for the whole model, packed into one atlas.
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
        if "lightmap" not in o.data.uv_layers:
            o.data.uv_layers.new(name="lightmap")
        o.data.uv_layers.active = o.data.uv_layers["lightmap"]
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.lightmap_pack(PREF_CONTEXT="ALL_FACES", PREF_PACK_IN_ONE=True, PREF_NEW_UVLAYER=False, PREF_MARGIN_DIV=max(0.05, margin / 4))
    bpy.ops.object.mode_set(mode="OBJECT")

    # 2. One target image; every material gets an image node pointing at it (active for baking).
    img = bpy.data.images.new(f"{name}-{mode}", size, size, float_buffer=True, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    restore = []  # (node tree, original surface socket) to put back before export
    for o in meshes:
        for slot in o.material_slots:
            mat = slot.material
            if mat is None or any(r[0] == mat.node_tree for r in restore):
                continue
            nt = mat.node_tree
            # Plain diffuse in the surface's own base colour for the bake. glTF materials default
            # to metallic 1, and metal has no diffuse light: the bake would come out black.
            output = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if output is not None:
                old = output.inputs["Surface"].links[0].from_socket if output.inputs["Surface"].links else None
                restore.append((nt, output, old))
                diffuse = nt.nodes.new("ShaderNodeBsdfDiffuse")
                diffuse.name = "w3d_bake_diffuse"
                if bsdf is not None:
                    base = bsdf.inputs["Base Color"]
                    if base.links:
                        nt.links.new(base.links[0].from_socket, diffuse.inputs["Color"])
                    else:
                        diffuse.inputs["Color"].default_value = base.default_value
                emission = bsdf.inputs.get("Emission Strength") if bsdf is not None else None
                if emission is not None and emission.default_value > 0:
                    # Keep emissive surfaces (fixtures) as light sources in the bake.
                    add = nt.nodes.new("ShaderNodeAddShader")
                    add.name = "w3d_bake_add"
                    em = nt.nodes.new("ShaderNodeEmission")
                    em.name = "w3d_bake_emission"
                    em.inputs["Color"].default_value = bsdf.inputs["Emission Color"].default_value
                    em.inputs["Strength"].default_value = emission.default_value
                    nt.links.new(diffuse.outputs[0], add.inputs[0])
                    nt.links.new(em.outputs[0], add.inputs[1])
                    nt.links.new(add.outputs[0], output.inputs["Surface"])
                else:
                    nt.links.new(diffuse.outputs[0], output.inputs["Surface"])
            node = nt.nodes.new("ShaderNodeTexImage")
            node.image = img
            uv = nt.nodes.new("ShaderNodeUVMap")
            uv.uv_map = "lightmap"
            nt.links.new(uv.outputs["UV"], node.inputs["Vector"])
            nt.nodes.active = node
        o.data.uv_layers.active = o.data.uv_layers["lightmap"]

    # 3. Light: soft sky world plus an optional sun.
    world = bpy.data.worlds.new("bake_sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.75, 0.82, 0.9, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    bpy.context.scene.world = world
    if sun_deg > 0 and mode == "lightmap":
        sun = bpy.data.objects.new("bake_sun", bpy.data.lights.new("bake_sun", "SUN"))
        sun.data.energy = 3.0
        sun.data.angle = math.radians(1.5)
        sun.rotation_euler = (math.radians(90 - sun_deg), 0, math.radians(35))
        bpy.context.scene.collection.objects.link(sun)

    # 4. Cycles settings.
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = samples
    cy.use_denoising = False
    cy.sample_clamp_indirect = 8
    cy.max_bounces = 6
    if flag("--gpu"):
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = kind
                break
            except TypeError:
                continue
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type != "CPU"  # GPU alone: GPU + CPU was ~10x slower
        cy.device = "GPU"

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    started = time.time()
    if mode == "ao":
        bpy.ops.object.bake(type="AO", margin=margin, use_clear=True)
    else:
        scene.render.bake.use_pass_direct = True
        scene.render.bake.use_pass_indirect = True
        scene.render.bake.use_pass_color = False
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=margin, use_clear=True)
    seconds = round(time.time() - started, 1)
    px = list(img.pixels)
    brightest = max(px[i] for i in range(0, len(px), 4)) if px else 0
    if brightest <= 0:
        raise SystemExit("The bake came out black: no light reached the surfaces (check lights, emissive materials, and that meshes are selected).")

    png = out / f"{name}-{mode}.png"
    img.filepath_raw = str(png)
    img.file_format = "PNG"
    scene.render.image_settings.color_depth = "16"
    img.save()

    # 5. Remove the bake helpers and export the model with its new UV set.
    for nt, output, old in restore:
        for n in [n for n in nt.nodes if n.name.startswith("w3d_bake_")]:
            nt.nodes.remove(n)
        if old is not None:
            nt.links.new(old, output.inputs["Surface"])
    for o in meshes:
        for slot in o.material_slots:
            if slot.material:
                nt = slot.material.node_tree
                for n in [n for n in nt.nodes if n.type in ("TEX_IMAGE", "UVMAP") and getattr(n, "image", None) in (None, img)]:
                    if n.type == "UVMAP" or n.image == img:
                        nt.nodes.remove(n)
    glb = out / f"{name}-uv1.glb"
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format="GLB", export_yup=True, export_cameras=False, export_lights=False, export_texcoords=True)

    meta = {"source": str(src), "mode": mode, "size": size, "samples": samples, "sunElevation": sun_deg, "seconds": seconds, "image": str(png), "model": str(glb), "uvSet": "TEXCOORD_1"}
    (out / f"{name}-{mode}.json").write_text(json.dumps(meta, indent=2))
    print("W3D_JSON " + json.dumps(meta))


main()
