# Blender side of the lightmap bake (run by bake-lightmaps.mjs, never by hand):
#   blender --background --factory-startup --python bake_lightmaps.py -- jobs.json
#
# For each job (a bake type): imports its glTF (lightmap UVs as the first UV set), gives each part
# a plain diffuse surface in the theme's colour, adds the sky and the fixtures' lights, and bakes
# Cycles DIFFUSE light (direct + indirect, no surface colour) for all parts into one float image.
# Writes `<type>-<theme>.f32`: raw RGBA float32, rows bottom-up. Encoding happens in Node.
#
# Coordinates: the glTF importer turns three.js (y up) into Blender (z up): (x, y, z) -> (x, -z, y).
# Emitters arrive in three.js coordinates and get the same turn here.

import json
import math
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
with open(args[0]) as f:
    CONFIG = json.load(f)


def to_blender(v):
    return Vector((v[0], -v[2], v[1]))


def setup_device(scene):
    scene.render.engine = "CYCLES"
    if CONFIG.get("device") == "CPU":
        scene.cycles.device = "CPU"
        print("[bake] device: CPU (asked)")
        return
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                # GPU only: CPU tiles alongside an Apple GPU slow the bake down.
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                print(f"[bake] device: {kind} ({', '.join(d.name for d in gpus)})")
                return
    except Exception as e:  # noqa: BLE001
        print(f"[bake] GPU setup failed ({e}); using the CPU")
    scene.cycles.device = "CPU"
    print("[bake] device: CPU")


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.images, bpy.data.worlds):
        for item in list(coll):
            coll.remove(item)


def set_world(scene, sky):
    """Sky above the horizon, a darker warm ground below it, seen through the glass."""
    world = bpy.data.worlds.new("sky")
    scene.world = world
    try:
        world.use_nodes = True
    except AttributeError:
        pass
    nt = world.node_tree
    nt.nodes.clear()
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    c = sky["color"]
    ground = (c[0] * 0.35 + 0.12, c[1] * 0.3 + 0.1, c[2] * 0.25 + 0.06)
    # Generated coordinates in a world shader are the view direction: z runs -1 (down) to 1 (up),
    # but the ramp takes 0..1, so the horizon sits at fac 0 and everything below clamps to ground.
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*ground, 1)
    ramp.color_ramp.elements[1].position = 0.25
    ramp.color_ramp.elements[1].color = (c[0], c[1], c[2], 1)
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = sky["strength"]
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def add_lights(emitters, roles):
    made = []
    for i, e in enumerate(emitters):
        role = roles[e["role"]]
        color = role["color"]
        if e["kind"] == "area":
            light = bpy.data.lights.new(f"area{i}", "AREA")
            light.shape = "RECTANGLE"
            light.size = e["sx"]
            light.size_y = e["sz"]
            light.energy = role["power"] * e["sx"] * e["sz"]
            obj = bpy.data.objects.new(f"area{i}", light)
            obj.location = to_blender(e["at"])
            # Area lights shine along their local -z, which is straight down already (up: turned over).
            obj.rotation_euler = (math.pi if e.get("up") else 0.0, 0.0, e["yaw"])
        else:
            light = bpy.data.lights.new(f"spot{i}", "SPOT")
            light.spot_size = e["angle"]
            light.spot_blend = e["blend"]
            light.shadow_soft_size = e["radius"]
            light.energy = role["power"]
            obj = bpy.data.objects.new(f"spot{i}", light)
            obj.location = to_blender(e["at"])
            d = to_blender(e["dir"]).normalized()
            obj.rotation_mode = "QUATERNION"
            obj.rotation_quaternion = Vector((0.0, 0.0, -1.0)).rotation_difference(d)
        light.color = color
        bpy.context.scene.collection.objects.link(obj)
        made.append(obj)
    return made


def bake_job(job):
    clear_scene()
    scene = bpy.context.scene
    setup_device(scene)
    scene.cycles.samples = CONFIG["samples"]
    scene.cycles.use_denoising = False
    scene.cycles.sample_clamp_indirect = 8.0
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 0
    scene.cycles.transmission_bounces = 0
    bpy.ops.import_scene.gltf(filepath=job["gltf"])
    parts = [o for o in scene.objects if o.type == "MESH"]
    for o in parts:
        o.select_set(True)
        # One UV set: the lightmap.
        if o.data.uv_layers:
            o.data.uv_layers.active_index = 0
    bpy.context.view_layer.objects.active = parts[0]

    for theme in job["themes"]:
        image = bpy.data.images.new(f"{job['type']}-{theme}", job["width"], job["height"], alpha=True, float_buffer=True)
        for o in parts:
            name = o.name.split(".")[0]
            mat = o.active_material
            mat.use_nodes = True
            nt = mat.node_tree
            nt.nodes.clear()
            bsdf = nt.nodes.new("ShaderNodeBsdfDiffuse")
            out = nt.nodes.new("ShaderNodeOutputMaterial")
            col = job["albedo"][theme].get(name, [0.5, 0.5, 0.5])
            bsdf.inputs["Color"].default_value = (*col, 1)
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = image
            tex.select = True
            nt.nodes.active = tex
        lights = add_lights(job["emitters"], job["lights"][theme]["roles"])
        set_world(scene, job["lights"][theme]["sky"])
        bake = scene.render.bake
        bake.margin = CONFIG["pad"]
        try:
            bake.margin_type = "EXTEND"
        except AttributeError:
            pass
        bake.use_clear = True
        bake.target = "IMAGE_TEXTURES"
        print(f"[bake] {job['type']} {theme}: {len(parts)} parts, {len(lights)} lights, {job['width']}x{job['height']}")
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=CONFIG["pad"], use_clear=True)
        import array

        buf = array.array("f", [0.0]) * (job["width"] * job["height"] * 4)
        image.pixels.foreach_get(buf)
        with open(f"{CONFIG['out']}/{job['type']}-{theme}.f32", "wb") as f:
            buf.tofile(f)
        for o in lights:
            data = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.lights.remove(data)
        bpy.data.images.remove(image)


for job in CONFIG["jobs"]:
    bake_job(job)
print("[bake] done")
