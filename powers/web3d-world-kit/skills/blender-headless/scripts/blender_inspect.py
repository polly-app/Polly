"""Report what is inside a model file, headless and safe. Never runs scripts inside the file.

    blender -b --factory-startup --disable-autoexec --python blender_inspect.py -- model.glb
    blender -b --factory-startup --disable-autoexec --python blender_inspect.py -- scene.blend

Prints JSON: each mesh object's triangles, size, unapplied transforms, materials and modifiers;
the scene's unit scale; and warnings (centimetre scale, unapplied rotation or scale, many
materials, very heavy meshes). Opens .glb, .gltf, .fbx, .obj and .blend.
"""

import json
import sys
from pathlib import Path

import bpy


def load(path: Path) -> None:
    ext = path.suffix.lower()
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path))
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=str(path))
    else:
        raise SystemExit(f"Unsupported file type: {ext}")


def triangles(obj) -> int:
    mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    try:
        return sum(len(p.vertices) - 2 for p in mesh.polygons)
    finally:
        obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if not args:
        raise SystemExit("usage: blender -b --factory-startup --disable-autoexec --python blender_inspect.py -- <file>")
    path = Path(args[0]).resolve()
    load(path)
    rows, warnings = [], []
    total = 0
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        tris = triangles(obj)
        total += tris
        rot = [round(v, 4) for v in obj.rotation_euler]
        scale = [round(v, 4) for v in obj.scale]
        row = {
            "name": obj.name,
            "triangles": tris,
            "dimensions": [round(v, 4) for v in obj.dimensions],
            "location": [round(v, 4) for v in obj.location],
            "rotationUnapplied": any(abs(v) > 1e-4 for v in rot),
            "scaleUnapplied": any(abs(v - 1) > 1e-4 for v in scale),
            "materials": [s.material.name for s in obj.material_slots if s.material],
            "modifiers": [m.type for m in obj.modifiers],
            "uvLayers": [uv.name for uv in obj.data.uv_layers],
        }
        rows.append(row)
        if row["rotationUnapplied"] or row["scaleUnapplied"]:
            warnings.append(f"{obj.name}: unapplied rotation or scale. Apply transforms before export (an unapplied rotation once flipped a laptop screen).")
    materials = sorted({m for r in rows for m in r["materials"]})
    biggest = max((max(r["dimensions"]) for r in rows), default=0)
    if biggest > 50:
        warnings.append(f"Largest object is {biggest:.1f} units: probably centimetres. Scale from a known real size.")
    if len(materials) > 8:
        warnings.append(f"{len(materials)} materials: merge into a few named ones.")
    if total > 200_000:
        warnings.append(f"{total} triangles: an offline/archviz asset. Use it as a style reference, do not decimate it into a scene.")
    print(
        "W3D_JSON "
        + json.dumps(
            {
                "file": str(path),
                "unitScale": bpy.context.scene.unit_settings.scale_length,
                "meshObjects": len(rows),
                "triangles": total,
                "materials": materials,
                "objects": sorted(rows, key=lambda r: -r["triangles"])[:40],
                "warnings": warnings,
            }
        )
    )


main()
