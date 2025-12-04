import open3d as o3d
import numpy as np

def load_cloud(path="output/dense.ply"):
    return o3d.io.read_point_cloud(path)

def filter_statistical(pcd, nb_neighbors=20, std_ratio=2.0):
    cl, ind = pcd.remove_statistical_outlier(nb_neighbors=nb_neighbors,
                                             std_ratio=std_ratio)
    return pcd.select_by_index(ind)

def scale_cloud(pcd, real_distance, pt1, pt2):
    p1=np.array(pt1); p2=np.array(pt2)
    d=np.linalg.norm(p1-p2)
    scale=real_distance/d
    pcd_scaled=pcd.scale(scale, center=(0,0,0))
    return pcd_scaled, scale

def measure_distance(pt1, pt2):
    return float(np.linalg.norm(np.array(pt1)-np.array(pt2)))
