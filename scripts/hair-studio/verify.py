"""Check the two static interchange files in a clean Blender process."""
import sys
from pathlib import Path
import bpy
folder = Path("output/hair-studio")
for suffix in ["glb", "abc"]:
    stem = sys.argv[sys.argv.index("--")+1] if "--" in sys.argv else "*-custom"
    source = next(folder.glob(stem + "." + suffix)).resolve()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if suffix == "glb":
        bpy.ops.import_scene.gltf(filepath=str(source))
    else:
        bpy.ops.wm.alembic_import(filepath=str(source), as_background_job=False)
    meshes = [o for o in bpy.context.scene.objects if o.type in {"MESH", "CURVES", "CURVE"}]
    print(suffix, [(o.name, o.type, tuple(round(v, 3) for v in o.dimensions)) for o in meshes])
    assert meshes and all(max(o.dimensions)>0 for o in meshes)
