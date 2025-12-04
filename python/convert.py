import bpy

input_file = "/data/output/model.ply"
output_file = "/data/output/model.obj"

bpy.ops.wm.read_factory_settings(use_empty=True)

# Import PLY
bpy.ops.import_mesh.ply(filepath=input_file)

obj = bpy.context.selected_objects[0]

if obj.data.uv_layers:
    print("✔ UV imported:", len(obj.data.uv_layers))
else:
    print("❌ No UV found")

# Export OBJ with materials + UVs
bpy.ops.export_scene.obj(
    filepath=output_file,
    use_uvs=True,
    use_materials=True
)

print("✔ Export complete:", output_file)
