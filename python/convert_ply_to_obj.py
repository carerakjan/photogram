import open3d as o3d
import sys
from pathlib import Path

if len(sys.argv) < 2:
    print("Usage: python convert_ply_to_obj.py input.ply")
    sys.exit(1)

input_path = Path(sys.argv[1])
output_obj = input_path.with_suffix(".obj")
output_mtl = input_path.with_suffix(".mtl")

print(f"Loading mesh: {input_path}")

mesh = o3d.io.read_triangle_mesh(str(input_path))

if mesh.is_empty():
    print("❌ Error: mesh is empty!")
    sys.exit(1)

if not mesh.has_triangles():
    print("❌ Error: mesh has no triangle faces!")
    sys.exit(1)

print("Mesh loaded successfully.")
print(f"Vertices: {len(mesh.vertices)}, Triangles: {len(mesh.triangles)}")

# Ensure normals for proper OBJ export
if not mesh.has_vertex_normals():
    print("Computing vertex normals...")
    mesh.compute_vertex_normals()

print("Saving OBJ...")
o3d.io.write_triangle_mesh(str(output_obj), mesh, write_triangle_uvs=True)

print("===========================================")
print(f"  ✅ OBJ saved: {output_obj.name}")
print("===========================================")
