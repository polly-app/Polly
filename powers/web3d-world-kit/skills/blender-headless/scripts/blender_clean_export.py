"""Clean a downloaded model and export a web-ready GLB, headless and safe.

    blender -b --factory-startup --disable-autoexec --python blender_clean_export.py -- \
        in.glb out.glb [--scale 0.01] [--height 0.75] [--decimate 0.4] [--keep "Body,Frame"]

Steps, in order (the recipe that worked for real props):
  1. Import (.glb .gltf .fbx .obj, or open a .blend with scripts off).
  2. Delete everything that is not a mesh or an armature (cameras, lights, empties left empty).
     --keep "A,B" keeps only meshes whose names contain one of these (drop variants, backdrops).
  3. Apply transforms (location stays, rotation and scale are baked in).
  4. Scale: --scale N, or --height H metres to fit a known real height.
  5. Origin to the bottom centre, model placed at the world origin: it stands on y=0.
  6. Optional --decimate R (collapse; keeps R of the triangles). Skipped on skinned meshes.
  7. Export GLB (+Y up), no cameras or lights, with materials, then print a JSON summary.

Do texture compression and meshopt afterwards with the gltf_optimize tool, once.
"""

import json
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


def arg(name: str, default=None):
    args = sys.argv[sys.argv.index("--") + 1 :]
    if name in args:
        return args[args.index(name) + 1]
    return default


def load(path: Path) -> None:
    ext = path.suffix.lower()
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    {".glb": bpy.ops.import_scene.gltf, ".gltf": bpy.ops.import_scene.gltf, ".fbx": bpy.ops.import_scene.fbx, ".obj": bpy.ops.wm.obj_import}[ext](filepath=str(path))


def tri_count(objs) -> int:
    dg = bpy.context.evaluated_depsgraph_get()
    n = 0
    for o in objs:
        m = o.evaluated_get(dg).to_mesh()
        n += sum(len(p.vertices) - 2 for p in m.polygons)
        o.evaluated_get(dg).to_mesh_clear()
    return n


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1 :]
    src, out = Path(args[0]).resolve(), Path(args[1]).resolve()
    load(src)
    keep = [k.strip().lower() for k in (arg("--keep") or "").split(",") if k.strip()]

    for o in list(bpy.context.scene.objects):
        drop = o.type not in ("MESH", "ARMATURE")
        if o.type == "MESH" and keep and not any(k in o.name.lower() for k in keep):
            drop = True
        if drop and not (o.type == "EMPTY" and o.children):
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise SystemExit("No meshes left to export.")
    before = tri_count(meshes)

    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    # Shared meshes (four legs using one "leg" mesh) cannot take applied transforms: split them.
    # The GLB gets bigger only by those copies; re-instance in your app if it matters.
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    def bounds():
        pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        return lo, hi

    lo, hi = bounds()
    factor = float(arg("--scale", 0) or 0)
    if arg("--height"):
        factor = float(arg("--height")) / max(hi.z - lo.z, 1e-9)  # Blender is Z-up
    roots = [o for o in bpy.context.scene.objects if o.parent is None]
    if factor:
        for o in roots:
            o.matrix_world = Matrix.Scale(factor, 4) @ o.matrix_world
        bpy.context.view_layer.update()
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        lo, hi = bounds()
    # Bottom centre to the world origin.
    shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for o in roots:
        o.location -= shift
    bpy.context.view_layer.update()

    ratio = float(arg("--decimate", 0) or 0)
    skipped = []
    if 0 < ratio < 1:
        for o in meshes:
            if any(m.type == "ARMATURE" for m in o.modifiers):
                skipped.append(o.name)
                continue
            mod = o.modifiers.new("web_decimate", "DECIMATE")
            mod.ratio = ratio
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=mod.name)

    lo, hi = bounds()
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True, export_cameras=False, export_lights=False, export_apply=True)
    print(
        "W3D_JSON "
        + json.dumps(
            {
                "output": str(out),
                "meshes": len(meshes),
                "trianglesBefore": before,
                "trianglesAfter": tri_count(meshes),
                "sizeMeters": [round(hi.x - lo.x, 4), round(hi.z - lo.z, 4), round(hi.y - lo.y, 4)],
                "scaledBy": factor or 1,
                "decimateSkipped": skipped,
            }
        )
    )


main()
