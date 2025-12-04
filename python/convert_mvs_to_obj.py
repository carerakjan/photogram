import bpy
import sys

input_mvs = sys.argv[-2]
output_obj = sys.argv[-1]

print("Loading:", input_mvs)
bpy.ops.import_scene.openmvs(filepath=input_mvs)

# Optional cleanup: triangulate, smooth shading
for obj in bpy.data.objects:
    if obj.type == 'MESH':
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.shade_smooth()

print("Exporting:", output_obj)
bpy.ops.export_scene.obj(filepath=output_obj, use_materials=True)

print("DONE.")
