import open3d as o3d
from pathlib import Path

mesh = None
pcd = None

if Path("output/boat_mesh.obj").exists():
    mesh = o3d.io.read_triangle_mesh("output/boat_mesh.obj")
elif Path("output/dense.ply").exists():
    pcd = o3d.io.read_point_cloud("output/dense.ply")

o3d.visualization.draw_geometries([mesh if mesh else pcd])

